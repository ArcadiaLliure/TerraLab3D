"""Generador procedimental determinista de llums nocturns terrestres a partir del camp B.

Aquest mòdul pertany al domini pur: no depèn de Three.js ni de l'estat de càmera.
Tots els càlculs són deterministes, conserven el proxy emissiu i respecten la validesa de dades.
"""

from __future__ import annotations

import hashlib
import math
import struct
from dataclasses import dataclass

from terralab3d.domain.light_pollution.emission import GroundEmissionCell


@dataclass(frozen=True, slots=True)
class ProceduralLightPoint:
    """Punt de llum o agrupació procedimental ancorada a coordenades geogràfiques."""

    point_id: str
    latitude_deg: float
    longitude_deg: float
    elevation_m: float | None
    weight: float
    size_m: float
    cluster_index: int


@dataclass(frozen=True, slots=True)
class GroundLightCellDescriptor:
    """Descriptor visual d'una cel·la emissiva amb conservació de pes."""

    cell_id: str
    factor: int
    footprint_wgs84: tuple[float, float, float, float]
    points: tuple[ProceduralLightPoint, ...]
    residual_weight: float
    total_proxy: float
    terrain_status: str
    elevation_m: float | None
    source_sha256: str
    procedural_version: str

    def __post_init__(self) -> None:
        if self.total_proxy < 0 or not math.isfinite(self.total_proxy):
            raise ValueError("El proxy total ha de ser finit i no negatiu")
        if self.residual_weight < 0 or not math.isfinite(self.residual_weight):
            raise ValueError("El pes residual ha de ser finit i no negatiu")
        sum_points = sum(p.weight for p in self.points)
        if not math.isclose(sum_points + self.residual_weight, self.total_proxy, rel_tol=1e-7, abs_tol=1e-9):
            raise ValueError(
                f"Conservació de pes fallida: sum(w_i)={sum_points} + residual={self.residual_weight} "
                f"!= total_proxy={self.total_proxy}"
            )


@dataclass(frozen=True, slots=True)
class ProceduralLightOptions:
    """Paràmetres per a la generació visual de llums procedimentals."""

    procedural_version: str = "v1"
    max_points: int = 20
    residual_fraction: float = 0.05
    forced_point_count: int | None = None
    min_proxy_threshold: float = 1e-6
    base_point_size_m: float = 12.0


def _deterministic_uniform_pair(source_sha256: str, cell_id: str, version: str, index: int) -> tuple[float, float]:
    """Genera un parell (u, v) en [0, 1) determinista mitjançant hash criptogràfic."""
    key = f"{source_sha256}:{cell_id}:{version}:{index}".encode("utf-8")
    digest = hashlib.blake2b(key, digest_size=8).digest()
    u_int, v_int = struct.unpack("<II", digest)
    u = (u_int & 0xFFFFFF) / float(0x1000000)
    v = (v_int & 0xFFFFFF) / float(0x1000000)
    return u, v


def generate_procedural_lights(
    cell: GroundEmissionCell,
    options: ProceduralLightOptions | None = None,
) -> GroundLightCellDescriptor:
    """Genera els punts i el residu per a una cel·la del camp emissiu B.

    Garanteix:
      1. Determinisme basat en la cel·la i la font, mai en píxels de pantalla ni càmera.
      2. Suma exacta: sum(points.weight) + residual_weight == cell.emission_proxy.
      3. Cel·les no vàlides o sense emissió positiva retornen 0 punts i 0 residu.
      4. Conservació de l'estat del terreny (DEM conegut vs terrain_unknown).
    """
    opts = options or ProceduralLightOptions()

    # Cel·les invàlides, nodata o sense proxy positiu
    if not cell.valid or cell.emission_proxy <= opts.min_proxy_threshold:
        return GroundLightCellDescriptor(
            cell_id=cell.cell_id,
            factor=cell.factor,
            footprint_wgs84=cell.footprint_wgs84,
            points=(),
            residual_weight=0.0,
            total_proxy=0.0,
            terrain_status=cell.terrain_status,
            elevation_m=cell.elevation_m,
            source_sha256=cell.source_sha256,
            procedural_version=opts.procedural_version,
        )

    total_proxy = cell.emission_proxy
    west, south, east, north = cell.footprint_wgs84

    # Determinar nombre de punts segons radiància real del píxel VIIRS (o proxy)
    if opts.forced_point_count is not None:
        point_count = max(0, opts.forced_point_count)
    else:
        # Radiància del píxel en nW/(cm2 sr)
        effective_radiance = (
            cell.value_decoded
            if cell.value_decoded is not None and cell.value_decoded > 0
            else (total_proxy / max(1.0, cell.valid_area_m2)) * 1e5
        )
        if effective_radiance <= 14.0:
            raw_count = 1
        elif effective_radiance <= 28.0:
            raw_count = 2
        elif effective_radiance <= 65.0:
            raw_count = 4
        elif effective_radiance <= 160.0:
            raw_count = 7
        elif effective_radiance <= 380.0:
            raw_count = 12
        elif effective_radiance <= 800.0:
            raw_count = 16
        else:
            raw_count = 20
        point_count = min(max(1, raw_count), opts.max_points)

    if point_count == 0:
        return GroundLightCellDescriptor(
            cell_id=cell.cell_id,
            factor=cell.factor,
            footprint_wgs84=cell.footprint_wgs84,
            points=(),
            residual_weight=total_proxy,
            total_proxy=total_proxy,
            terrain_status=cell.terrain_status,
            elevation_m=cell.elevation_m,
            source_sha256=cell.source_sha256,
            procedural_version=opts.procedural_version,
        )

    # Distribució del pes entre punts i pes residual
    residual_weight = total_proxy * max(0.0, min(1.0, opts.residual_fraction))
    points_weight_pool = total_proxy - residual_weight

    # Coordenades base deterministes per al punt principal (ancoratge del píxel)
    ru0, rv0 = _deterministic_uniform_pair(cell.source_sha256, cell.cell_id, opts.procedural_version, 0)
    u0 = 0.5 + 0.3 * (ru0 - 0.5)
    v0 = 0.5 + 0.3 * (rv0 - 0.5)

    # Càlcul de pesos relatius jeràrquics (llums petites i grans)
    # Punt 0 és la font principal/ancoratge urbà (més pes i mida)
    # Punts 1..N-1 són fanals i llums secundàries
    rel_weights: list[float] = []
    for i in range(point_count):
        rui, _ = _deterministic_uniform_pair(cell.source_sha256, cell.cell_id, opts.procedural_version, i)
        if i == 0:
            rel_w = 3.0 * (1.0 + 0.3 * rui) if point_count > 1 else 1.0
        else:
            rel_w = 1.0 + 0.8 * (rui - 0.5)
        rel_weights.append(rel_w)

    sum_rel = sum(rel_weights) if rel_weights else 1.0

    points: list[ProceduralLightPoint] = []
    for i in range(point_count):
        rui, rvi = _deterministic_uniform_pair(cell.source_sha256, cell.cell_id, opts.procedural_version, i)
        if i == 0:
            u, v = u0, v0
            if point_count > 1:
                size_m = min(45.0, opts.base_point_size_m * (1.6 + 0.5 * rui))
            else:
                size_m = max(5.0, min(14.0, opts.base_point_size_m * (0.6 + 0.4 * rui)))
        else:
            # Distribució orgànica contínua en espiral Vogel amb pertorbació (evita quadrícula rígida)
            theta = i * 2.399963 + (rui - 0.5) * 0.8
            r = 0.44 * math.sqrt(i / point_count) * (0.8 + 0.4 * rvi)
            u = max(0.02, min(0.98, u0 + r * math.cos(theta)))
            v = max(0.02, min(0.98, v0 + r * math.sin(theta)))
            size_m = max(4.0, min(14.0, opts.base_point_size_m * (0.45 + 0.45 * rui)))

        # Acotem dins del footprint geogràfic WGS84
        lat = south + v * (north - south)
        lon = west + u * (east - west)

        pt_weight = (points_weight_pool * rel_weights[i]) / sum_rel

        point_id = f"{cell.cell_id}:{opts.procedural_version}:{i}"
        points.append(
            ProceduralLightPoint(
                point_id=point_id,
                latitude_deg=lat,
                longitude_deg=lon,
                elevation_m=cell.elevation_m,
                weight=pt_weight,
                size_m=size_m,
                cluster_index=i,
            )
        )

    # Ajust de precisió numèrica al residual_weight perquè sum(w) + residual == total_proxy exacte
    actual_points_sum = sum(p.weight for p in points)
    residual_weight = total_proxy - actual_points_sum

    return GroundLightCellDescriptor(
        cell_id=cell.cell_id,
        factor=cell.factor,
        footprint_wgs84=cell.footprint_wgs84,
        points=tuple(points),
        residual_weight=residual_weight,
        total_proxy=total_proxy,
        terrain_status=cell.terrain_status,
        elevation_m=cell.elevation_m,
        source_sha256=cell.source_sha256,
        procedural_version=opts.procedural_version,
    )
