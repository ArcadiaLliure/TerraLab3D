"""Consultes geogràfiques del camp emissiu VIIRS, independents del render."""

from __future__ import annotations

import json
import math
from dataclasses import replace
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Geod
from rasterio.windows import Window

from terralab3d.application.ports.terrain import ElevationPort
from terralab3d.domain.elevation.models import ElevationBatchRequest
from terralab3d.domain.light_pollution.emission import (
    ANGULAR_HYPOTHESES, AngularEmissionHypothesis, GroundEmissionCell,
)
from terralab3d.domain.observer.models import GeoLocation
from terralab3d.infrastructure.adapters.light_pollution.viirs import (
    VIIRS_FILENAME, VIIRS_RESOURCE_ID, ViirsRasterPort, _cell_area_m2, _sha256,
)
from terralab3d.infrastructure.app_paths import resolve_derived_resource_dir, resolve_resource_install_dir


def _normalise_longitude(longitude: float) -> float:
    return (longitude + 180.0) % 360.0 - 180.0


class RasterGroundEmissionField:
    """Port compartit per cel·la, finestra i radi sobre índexs en mmap."""

    @staticmethod
    def configured_source_path() -> Path:
        return resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME

    @classmethod
    def from_configured_library(
        cls, *, elevation_port: ElevationPort | None = None,
        vertical_datum: str | None = None,
    ) -> RasterGroundEmissionField:
        root = resolve_derived_resource_dir(VIIRS_RESOURCE_ID)
        return cls(
            cls.configured_source_path(),
            root / "manifest.json", root / "ground-emission" / "manifest.json",
            elevation_port=elevation_port, vertical_datum=vertical_datum,
        )

    def __init__(
        self,
        source_path: Path,
        source_manifest_path: Path,
        emission_manifest_path: Path,
        *,
        elevation_port: ElevationPort | None = None,
        vertical_datum: str | None = None,
        geod: Geod | None = None,
    ) -> None:
        self.source_path = Path(source_path)
        self.source_manifest_path = Path(source_manifest_path)
        self.emission_manifest_path = Path(emission_manifest_path)
        self._a = json.loads(self.source_manifest_path.read_text(encoding="utf-8"))
        self._b = json.loads(self.emission_manifest_path.read_text(encoding="utf-8"))
        self._source = ViirsRasterPort(self.source_path).inspect()
        if self._a["sourceSha256"] != self._source.source_sha256 or self._b["sourceSha256"] != self._source.source_sha256:
            raise ValueError("El camp emissiu no correspon a la font VIIRS")
        if self._b["sourceManifestSha256"] != _sha256(self.source_manifest_path):
            raise ValueError("El camp emissiu no correspon al manifest de 7.1-A")
        if self._b["decodeVersion"] != self._a["decoderVersion"]:
            raise ValueError("La versió de descodificació no coincideix")
        if self._b["unitStatus"] != "relative_unknown_units":
            raise ValueError("La unitat del camp no està acreditada com a índex relatiu")
        self._geod = geod or Geod(ellps="WGS84")
        self._elevation_port = elevation_port
        self._vertical_datum = vertical_datum
        self._dem_version = elevation_port.metadata().fingerprint if elevation_port is not None else "none"
        self._levels: dict[int, dict[str, np.ndarray]] = {}
        a_levels = {int(level["factor"]): level for level in self._a["levels"]}
        b_root = self.emission_manifest_path.parent.resolve(strict=True)
        a_root = self.source_manifest_path.parent.resolve(strict=True)
        for level in self._b["levels"]:
            factor = int(level["factor"])
            source_level = a_levels.get(factor)
            if source_level is None:
                raise ValueError("Falta el nivell de superfície corresponent de 7.1-A")
            arrays: dict[str, np.ndarray] = {}
            for key in ("emissionProxyPath", "negativeCellCountPath", "minimumDecodedPath", "maximumDecodedPath"):
                path = (b_root / level[key]).resolve(strict=True)
                if not path.is_relative_to(b_root) or _sha256(path) != level["assetSha256"][key]:
                    raise ValueError("Actiu emissiu invàlid")
                arrays[key] = np.load(path, mmap_mode="r", allow_pickle=False)
            for key in ("emissionAreaSumPath", "validAreaPath", "fullAreaPath", "validCellCountPath"):
                path = (a_root / source_level[key]).resolve(strict=True)
                if not path.is_relative_to(a_root) or _sha256(path) != source_level["assetSha256"][key]:
                    raise ValueError("Actiu de superfície invàlid")
                arrays[key] = np.load(path, mmap_mode="r", allow_pickle=False)
            if len({array.shape for array in arrays.values()}) != 1:
                raise ValueError("Les dimensions dels nivells emissius no coincideixen")
            self._levels[factor] = arrays
        with rasterio.open(self.source_path) as dataset:
            self._transform = dataset.transform
            self._bounds = dataset.bounds
        self._factor1_cache_window: tuple[int, int, int, int] | None = None
        self._factor1_cache_data: np.ndarray | None = None
        self._factor1_cache_mask: np.ndarray | None = None

    @property
    def source_sha256(self) -> str:
        return self._source.source_sha256

    @property
    def emission_model_version(self) -> str:
        return str(self._b["emissionModelVersion"])

    @property
    def dem_version(self) -> str:
        return self._dem_version

    def angular_hypotheses(self) -> tuple[AngularEmissionHypothesis, ...]:
        return ANGULAR_HYPOTHESES

    def covers_latitude_radius(self, latitude_deg: float, longitude_deg: float, radius_m: float) -> bool:
        """Comprova els extrems nord i sud d'un disc amb una font global en longitud."""
        if self._bounds.right - self._bounds.left < 360.0 - 1e-8:
            return False
        _, north, _ = self._geod.fwd(longitude_deg, latitude_deg, 0.0, radius_m)
        _, south, _ = self._geod.fwd(longitude_deg, latitude_deg, 180.0, radius_m)
        return self._bounds.bottom <= south <= north <= self._bounds.top

    def point(self, latitude_deg: float, longitude_deg: float, *, factor: int = 1) -> GroundEmissionCell | None:
        GeoLocation(latitude_deg, longitude_deg)
        source_lon = longitude_deg
        while source_lon < self._bounds.left:
            source_lon += 360.0
        while source_lon >= self._bounds.right and source_lon - 360.0 >= self._bounds.left:
            source_lon -= 360.0
        col = math.floor((source_lon - self._bounds.left) / self._transform.a)
        row = math.floor((self._bounds.top - latitude_deg) / -self._transform.e)
        if not (0 <= row < self._source.height and 0 <= col < self._source.width):
            return None
        if factor != 1 and factor not in self._levels:
            raise ValueError("Nivell emissiu no disponible")
        cell = self._cell(row // factor, col // factor, factor)
        return self._with_terrain((cell,))[0]

    def window(
        self, west_deg: float, south_deg: float, east_deg: float, north_deg: float,
        *, factor: int = 32, max_cells: int = 10_000,
    ) -> tuple[GroundEmissionCell, ...]:
        for value in (west_deg, east_deg):
            if not math.isfinite(value) or not -180 <= value <= 180:
                raise ValueError("Longitud fora de WGS84")
        if not all(math.isfinite(value) for value in (south_deg, north_deg)) or not -90 <= south_deg < north_deg <= 90:
            raise ValueError("Interval de latitud invàlid")
        if west_deg == east_deg or factor not in (*self._levels, 1) or max_cells < 1:
            raise ValueError("Finestra o nivell emissiu invàlid")
        segments = ((west_deg, east_deg),) if west_deg < east_deg else ((west_deg, 180.0), (-180.0, east_deg))
        selected: set[tuple[int, int]] = set()
        for west, east in segments:
            for shift in (-360.0, 0.0, 360.0):
                clipped_west = max(west + shift, self._bounds.left)
                clipped_east = min(east + shift, self._bounds.right)
                clipped_south = max(south_deg, self._bounds.bottom)
                clipped_north = min(north_deg, self._bounds.top)
                if clipped_west >= clipped_east or clipped_south >= clipped_north:
                    continue
                col0 = max(0, math.floor((clipped_west - self._bounds.left) / self._transform.a / factor))
                col1 = min(math.ceil(self._source.width / factor) - 1, math.ceil((clipped_east - self._bounds.left) / self._transform.a / factor) - 1)
                row0 = max(0, math.floor((self._bounds.top - clipped_north) / -self._transform.e / factor))
                row1 = min(math.ceil(self._source.height / factor) - 1, math.ceil((self._bounds.top - clipped_south) / -self._transform.e / factor) - 1)
                candidates = {(row, col) for row in range(row0, row1 + 1) for col in range(col0, col1 + 1)}
                if len(selected | candidates) > max_cells:
                    raise ValueError(f"La finestra emissiva supera el límit de cel·les: {len(selected | candidates)} > {max_cells}")
                selected.update(candidates)
        cells = tuple(self._cell(row, col, factor) for row, col in sorted(selected))
        return self._with_terrain(cells)

    def radius(
        self, latitude_deg: float, longitude_deg: float, radius_m: float,
        *, factor: int = 128, max_cells: int = 20_000,
    ) -> tuple[GroundEmissionCell, ...]:
        GeoLocation(latitude_deg, longitude_deg)
        if not math.isfinite(radius_m) or radius_m <= 0:
            raise ValueError("Radi emissiu invàlid")
        boundary = [self._geod.fwd(longitude_deg, latitude_deg, azimuth, radius_m)
                    for azimuth in range(0, 360, 5)]
        lat_s = min(point[1] for point in boundary)
        lat_n = max(point[1] for point in boundary)
        _, _, north_pole_distance = self._geod.inv(longitude_deg, latitude_deg, longitude_deg, 90)
        _, _, south_pole_distance = self._geod.inv(longitude_deg, latitude_deg, longitude_deg, -90)
        if radius_m >= min(north_pole_distance, south_pole_distance):
            lon_w, lon_e = -180.0, 180.0
            if radius_m >= north_pole_distance:
                lat_n = 90.0
            if radius_m >= south_pole_distance:
                lat_s = -90.0
        else:
            angles = sorted((point[0] + 360.0) % 360.0 for point in boundary)
            gaps = [angles[index + 1] - angles[index] for index in range(len(angles) - 1)]
            gaps.append(angles[0] + 360.0 - angles[-1])
            gap_index = int(np.argmax(gaps))
            lon_w = _normalise_longitude(angles[(gap_index + 1) % len(angles)])
            lon_e = _normalise_longitude(angles[gap_index])
        candidates = self.window(lon_w, lat_s, lon_e, lat_n, factor=factor, max_cells=max_cells)
        accepted: list[GroundEmissionCell] = []
        for cell in candidates:
            _, _, distance = self._geod.inv(longitude_deg, latitude_deg, cell.centroid_lon_deg, cell.centroid_lat_deg)
            west, south, east, north = cell.footprint_wgs84
            half_diagonal = max(self._geod.inv(lon, lat, cell.centroid_lon_deg, cell.centroid_lat_deg)[2]
                                for lon in (west, east) for lat in (south, north))
            if distance <= radius_m + half_diagonal:
                accepted.append(cell)
        return tuple(accepted)

    def radius_adaptive(
        self, latitude_deg: float, longitude_deg: float, radius_m: float,
        *,
        inner_radius_m: float = 15_000.0,
        inner_factor: int = 32,
        mid_radius_m: float = 80_000.0,
        mid_factor: int = 128,
        outer_factor: int = 512,
        max_cells: int = 5_000,
    ) -> tuple[GroundEmissionCell, ...]:
        """Obté cel·les emissives al voltant d'un punt amb resolució espacial adaptativa.
        
        Més a prop de l'observador (radi interior) s'usa un factor de resolució més alt
        (cel·les més petites). Més lluny, cel·les més grans.
        Això permet respectar la geometria local per a fonts properes sense explotar el
        nombre de fonts llunyanes.
        """
        accepted: list[GroundEmissionCell] = []
        
        # 1. Obtenir anell exterior (Outer)
        if radius_m > mid_radius_m:
            outer_cells = self.radius(
                latitude_deg, longitude_deg, radius_m,
                factor=outer_factor, max_cells=max_cells
            )
            for cell in outer_cells:
                _, _, distance = self._geod.inv(longitude_deg, latitude_deg, cell.centroid_lon_deg, cell.centroid_lat_deg)
                # Si el centre de la cel·la gran exterior entra a la zona mitjana,
                # assumim que la zona mitjana ja el cobrirà (per evitar doble comptatge).
                if distance > mid_radius_m:
                    accepted.append(cell)
                    
        # 2. Obtenir anell mitjà (Mid)
        if radius_m > inner_radius_m:
            actual_mid = min(radius_m, mid_radius_m)
            mid_cells = self.radius(
                latitude_deg, longitude_deg, actual_mid,
                factor=mid_factor, max_cells=max_cells
            )
            for cell in mid_cells:
                _, _, distance = self._geod.inv(longitude_deg, latitude_deg, cell.centroid_lon_deg, cell.centroid_lat_deg)
                # Ometre si el centre entra a la zona interior
                if distance > inner_radius_m:
                    accepted.append(cell)
                    
        # 3. Obtenir anell interior (Inner)
        actual_inner = min(radius_m, inner_radius_m)
        inner_cells = self.radius(
            latitude_deg, longitude_deg, actual_inner,
            factor=inner_factor, max_cells=max_cells
        )
        accepted.extend(inner_cells)
        
        return tuple(accepted)

    def _cell(self, row: int, col: int, factor: int) -> GroundEmissionCell:
        row0, col0 = row * factor, col * factor
        row1, col1 = min(row0 + factor, self._source.height), min(col0 + factor, self._source.width)
        west, north = self._transform * (col0, row0)
        east, south = self._transform * (col1, row1)
        footprint = (_normalise_longitude(west), float(south), _normalise_longitude(east), float(north))
        centre_lon = _normalise_longitude((west + east) / 2)
        centre_lat = (north + south) / 2
        raw: int | None = None
        value: float | None = None
        if factor == 1:
            if self._factor1_cache_window is not None:
                r0, c0, r1, c1 = self._factor1_cache_window
                if not (r0 <= row < r1 and c0 <= col < c1):
                    self._factor1_cache_window = None
            if self._factor1_cache_window is None:
                r0 = (row // 1024) * 1024
                c0 = (col // 1024) * 1024
                r1 = min(r0 + 1024, self._source.height)
                c1 = min(c0 + 1024, self._source.width)
                self._factor1_cache_window = (r0, c0, r1, c1)
                with rasterio.open(self.source_path) as dataset:
                    block = dataset.read(1, window=Window(c0, r0, c1 - c0, r1 - r0), masked=True)
                self._factor1_cache_mask = np.ma.getmaskarray(block)
                self._factor1_cache_data = block.data

            dr, dc = row - self._factor1_cache_window[0], col - self._factor1_cache_window[1]
            valid = not bool(self._factor1_cache_mask[dr, dc])
            raw = int(self._factor1_cache_data[dr, dc]) if valid else None
            area = _cell_area_m2(self._transform, row0, col0, self._geod)
            value = raw * self._source.scale + self._source.offset if raw is not None else None
            proxy = max(value, 0.0) * area if value is not None else 0.0
            count = int(valid)
            valid_area = area if valid else 0.0
            full_area = area
            negative = int(value is not None and value < 0)
            minimum = maximum = value
            signed_mean = value
        else:
            arrays = self._levels[factor]
            count = int(arrays["validCellCountPath"][row, col])
            full_area = float(arrays["fullAreaPath"][row, col])
            valid_area = float(arrays["validAreaPath"][row, col])
            proxy = float(arrays["emissionProxyPath"][row, col])
            negative = int(arrays["negativeCellCountPath"][row, col])
            minimum = float(arrays["minimumDecodedPath"][row, col]) if count else None
            maximum = float(arrays["maximumDecodedPath"][row, col]) if count else None
            signed_mean = float(arrays["emissionAreaSumPath"][row, col]) / valid_area if valid_area else None
            valid = count > 0
        return GroundEmissionCell(
            cell_id=f"{self.source_sha256[:16]}:{factor}:{row}:{col}",
            factor=factor, row=row, col=col, footprint_wgs84=footprint,
            centroid_lat_deg=centre_lat, centroid_lon_deg=centre_lon,
            valid=valid, valid_cell_count=count, full_area_m2=full_area, valid_area_m2=valid_area,
            coverage=min(1.0, valid_area / full_area) if full_area else 0.0,
            raw_value=raw, value_decoded=value, mean_value_decoded=signed_mean,
            emission_proxy=proxy, mean_emission_proxy=proxy / valid_area if valid_area else None,
            minimum_decoded=minimum, maximum_decoded=maximum, negative_cell_count=negative,
            elevation_m=None, vertical_datum=None, terrain_status="terrain_unknown",
            source_sha256=self.source_sha256, decode_version=self._a["decoderVersion"],
            emission_model_version=self.emission_model_version, dem_version=self.dem_version,
        )

    def _with_terrain(self, cells: tuple[GroundEmissionCell, ...]) -> tuple[GroundEmissionCell, ...]:
        if not cells or self._elevation_port is None:
            return cells
        latitude = np.asarray([cell.centroid_lat_deg for cell in cells], dtype=np.float64)
        longitude = np.asarray([cell.centroid_lon_deg for cell in cells], dtype=np.float64)
        batch = self._elevation_port.sample_points(ElevationBatchRequest(latitude, longitude))
        result = []
        for index, cell in enumerate(cells):
            if bool(batch.valid_mask[index]):
                result.append(replace(
                    cell, elevation_m=float(batch.values_m[index]),
                    vertical_datum=self._vertical_datum,
                    terrain_status="terrain_real" if self._vertical_datum else "terrain_datum_unknown",
                ))
            else:
                result.append(replace(cell, terrain_status="terrain_nodata"))
        return tuple(result)
