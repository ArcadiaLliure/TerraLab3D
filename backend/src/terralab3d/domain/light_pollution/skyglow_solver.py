"""Solver de dispersió atmosfèrica artificial single-scattering (7.1-C).

Integra la brillantor del cel artificial vista des d'un observador fix,
produïda per la dispersió de les fonts emissives VIIRS (camp B) a través
de l'atmosfera clara.

Model: Garstang/Cinzano simplificat amb dispersió simple (single scattering).
- Per a cada raig de visió (azimut, elevació), s'integra al llarg de la
  línia de visió fins a intersecció amb terreny o límit atmosfèric.
- Per a cada punt de dispersió p(s) al llarg del raig, es sumen les
  contribucions de totes les fonts emissives B.
- Cada contribució inclou: emissió angular, atenuació font→p, funció de
  fase (Rayleigh + Mie HG), atenuació p→observador, apantallament DEM.

Referència: Cinzano i Falchi (2012), Duriscoe i col. (2018).

Reparació v3 (7.1-C geomètrica):
- Geometria Earth-centered coherent: la curvatura terrestre surt de la
  geometria 3D, no d'una correcció manual earth_drop.
- Sistema: esfera de radi EARTH_RADIUS_M centrada a l'origen. L'observador
  es situa a (0, 0, R + z_obs) en coordenades locals. Les fonts i els punts
  de dispersió viuen en el mateix espai 3D.
- Datum vertical: altituds DEM (ortomètriques) tractades com a alturas sobre
  l'esfera de radi R. Error respecte WGS84: ≤ ±150 m, negligible per a
  dispersió atmosfèrica.
- Intersecció Terra sòlida: els segments font→p i p→obs es comproven contra
  l'esfera sòlida de radi R.
- Mostreig DEM adaptatiu: nombre de mostres proporcional a la distància
  horitzontal i la resolució DEM.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from typing import Callable, Protocol
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from terralab3d.domain.light_pollution.emission import (
    AngularEmissionHypothesis,
    GroundEmissionCell,
)
from terralab3d.domain.light_pollution.skyglow_models import (
    ClearAtmosphereProfile,
    DEFAULT_GRID,
    DirectionalSkyglowSnapshot,
    ObserverPhysicalPose,
    RayStatus,
    SkyglowGridSpec,
    SkyglowRayResult,
)

log = logging.getLogger("terralab3d.skyglow.solver")

SOLVER_VERSION = "single-scatter-v3-ecef"
EARTH_RADIUS_M = 6_371_000.0

# Resolució DEM de referència per determinar el mostreig adaptatiu (SRTM ~90 m)
DEM_RESOLUTION_M = 90.0

# Altura màxima de relleu terrestre per decidir quan un raig
# ja no pot ser ocult pel DEM (Everest + marge)
MAX_TERRAIN_HEIGHT_M = 9500.0


# ── Protocol per a consulta d'elevació del DEM ──────────────────────────

class DemElevationSampler(Protocol):
    """Interfície mínima per consultar l'elevació del terreny."""

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        """Retorna l'elevació en metres o None si no hi ha dades."""
        ...


class FlatDemSampler:
    """Sampler DEM pla per a proves: retorna sempre la mateixa elevació."""

    def __init__(self, elevation_m: float = 0.0) -> None:
        self._elevation = elevation_m

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        return self._elevation


# ── Funcions de fase ────────────────────────────────────────────────────

def rayleigh_phase(cos_theta: float) -> float:
    """Funció de fase de Rayleigh normalitzada (dispersió molecular).

    P_R(θ) = (3 / 16π) (1 + cos²θ)
    """
    return (3.0 / (16.0 * math.pi)) * (1.0 + cos_theta * cos_theta)


def henyey_greenstein_phase(cos_theta: float, g: float) -> float:
    """Funció de fase de Henyey-Greenstein normalitzada (aerosols).

    P_HG(θ) = (1 - g²) / (4π (1 + g² - 2g cosθ)^(3/2))
    """
    g2 = g * g
    denom = 1.0 + g2 - 2.0 * g * cos_theta
    if denom < 1e-12:
        return 1.0 / (4.0 * math.pi)
    return (1.0 - g2) / (4.0 * math.pi * denom ** 1.5)


# ── Geometria Earth-Centered ───────────────────────────────────────────

def _geo_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distància geodèsica aproximada (fórmula de Haversine)."""
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2))
         * math.sin(dlon / 2) ** 2)
    return 2.0 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def _enu_offset(obs_lat: float, obs_lon: float, src_lat: float, src_lon: float) -> tuple[float, float]:
    """Retorna (est, nord) en metres de la font respecte a l'observador.

    Projecció plana local adequada per a distàncies < 300 km.
    """
    dlat = math.radians(src_lat - obs_lat)
    dlon = math.radians(src_lon - obs_lon)
    cos_lat = math.cos(math.radians((obs_lat + src_lat) / 2.0))
    north = dlat * EARTH_RADIUS_M
    east = dlon * cos_lat * EARTH_RADIUS_M
    return east, north


def _geodetic_to_local_ecef(
    obs_lat_rad: float, obs_lon_rad: float,
    target_lat_deg: float, target_lon_deg: float,
    target_alt_m: float,
) -> tuple[float, float, float]:
    """Converteix coordenades geodètiques a ECEF local centrat a l'observador.

    El sistema local té:
    - X apuntant cap a l'est local de l'observador
    - Y apuntant cap al nord local de l'observador
    - Z apuntant cap amunt (radial a la posició de l'observador)

    El centre de la Terra en coords locals és a (0, 0, -(R + obs_alt)),
    però obs_alt no s'inclou aquí perquè la rotació no depèn de l'altitud.
    La translació es fa respecte la superfície.

    Retorna (x, y, z) en metres.
    """
    target_lat_rad = math.radians(target_lat_deg)
    target_lon_rad = math.radians(target_lon_deg)
    r = EARTH_RADIUS_M + target_alt_m

    # ECEF global del target
    cos_lat = math.cos(target_lat_rad)
    sin_lat = math.sin(target_lat_rad)
    cos_lon = math.cos(target_lon_rad)
    sin_lon = math.sin(target_lon_rad)
    gx = r * cos_lat * cos_lon
    gy = r * cos_lat * sin_lon
    gz = r * sin_lat

    # ECEF global de l'observador (a la superfície, R)
    cos_olat = math.cos(obs_lat_rad)
    sin_olat = math.sin(obs_lat_rad)
    cos_olon = math.cos(obs_lon_rad)
    sin_olon = math.sin(obs_lon_rad)

    ox = EARTH_RADIUS_M * cos_olat * cos_olon
    oy = EARTH_RADIUS_M * cos_olat * sin_olon
    oz = EARTH_RADIUS_M * sin_olat

    # Desplaçament en ECEF global
    dx = gx - ox
    dy = gy - oy
    dz = gz - oz

    # Rotació de ECEF global a ENU local de l'observador
    local_x = -sin_olon * dx + cos_olon * dy
    local_y = -sin_olat * cos_olon * dx - sin_olat * sin_olon * dy + cos_olat * dz
    local_z = cos_olat * cos_olon * dx + cos_olat * sin_olon * dy + sin_olat * dz

    return local_x, local_y, local_z


def _local_ecef_to_geodetic(
    obs_lat_rad: float, obs_lon_rad: float,
    obs_alt_m: float,
    local_x: float, local_y: float, local_z: float,
) -> tuple[float, float, float]:
    """Converteix coordenades ECEF locals a geodètiques (lat_deg, lon_deg, alt_m).

    Inversa de _geodetic_to_local_ecef.
    """
    cos_olat = math.cos(obs_lat_rad)
    sin_olat = math.sin(obs_lat_rad)
    cos_olon = math.cos(obs_lon_rad)
    sin_olon = math.sin(obs_lon_rad)

    # ECEF global de l'observador (a la superfície, R)
    ox = EARTH_RADIUS_M * cos_olat * cos_olon
    oy = EARTH_RADIUS_M * cos_olat * sin_olon
    oz = EARTH_RADIUS_M * sin_olat

    # Rotació inversa: ENU local → ECEF global
    gx = (-sin_olon * local_x - sin_olat * cos_olon * local_y + cos_olat * cos_olon * local_z) + ox
    gy = (cos_olon * local_x - sin_olat * sin_olon * local_y + cos_olat * sin_olon * local_z) + oy
    gz = (cos_olat * local_y + sin_olat * local_z) + oz

    # ECEF → geodètic
    r = math.sqrt(gx * gx + gy * gy + gz * gz)
    lat_rad = math.asin(max(-1.0, min(1.0, gz / max(r, 1.0))))
    lon_rad = math.atan2(gy, gx)

    alt = r - EARTH_RADIUS_M
    return math.degrees(lat_rad), math.degrees(lon_rad), alt


def _height_above_sphere_local(x: float, y: float, z: float, obs_alt_m: float) -> float:
    """Altura d'un punt en coordenades ECEF locals sobre l'esfera de radi R.

    En coords locals, l'observador és a (0, 0, 0) i el centre de la Terra
    és a (0, 0, -(R + obs_alt)) (perquè la translació es va fer respecte
    la superfície, no el centre).
    Llavors el radi global del punt és: |(x, y, z + R + obs_alt)|
    I l'altura sobre l'esfera és: radi - R
    """
    R_plus_alt = EARTH_RADIUS_M + obs_alt_m
    rr = x * x + y * y + (z + R_plus_alt) * (z + R_plus_alt)
    return math.sqrt(rr) - EARTH_RADIUS_M


def _segment_intersects_earth(
    p1x: float, p1y: float, p1z: float,
    p2x: float, p2y: float, p2z: float,
    obs_lat_rad: float, obs_lon_rad: float,
    obs_alt_m: float,
) -> bool:
    """Comprova si el segment entre dos punts ECEF locals intersecta
    l'esfera sòlida de la Terra (radi EARTH_RADIUS_M).

    En coords locals, el centre de la Terra és a C = (0, 0, -(R + obs_alt)).
    Un punt (x, y, z) té radi global: sqrt(x² + y² + (z + R + obs_alt)²).
    Intersecta si min_t |P(t) - C|² < R² per t ∈ [0, 1].
    """
    R = EARTH_RADIUS_M
    R_plus_alt = R + obs_alt_m
    R_sq = R * R

    # Punts relatius al centre de la Terra
    qx1 = p1x
    qy1 = p1y
    qz1 = p1z + R_plus_alt
    qx2 = p2x
    qy2 = p2y
    qz2 = p2z + R_plus_alt

    # Comprovació ràpida: ambdós extrems estan a l'exterior?
    f0 = qx1 * qx1 + qy1 * qy1 + qz1 * qz1
    f1 = qx2 * qx2 + qy2 * qy2 + qz2 * qz2

    if f0 < R_sq or f1 < R_sq:
        return True

    # Parametric: P(t) = q1 + t*(q2-q1), |P(t)|² = At² + Bt + C
    dx = qx2 - qx1
    dy = qy2 - qy1
    dz = qz2 - qz1

    A_coeff = dx * dx + dy * dy + dz * dz
    if A_coeff < 1e-20:
        return False

    B_coeff = 2.0 * (qx1 * dx + qy1 * dy + qz1 * dz)
    C_coeff = f0

    t_min = -B_coeff / (2.0 * A_coeff)
    if t_min < 0.0 or t_min > 1.0:
        return False

    f_min = C_coeff - B_coeff * B_coeff / (4.0 * A_coeff)
    return f_min < R_sq


def _latlon_from_enu(obs_lat: float, obs_lon: float, east_m: float, north_m: float) -> tuple[float, float]:
    """Converteix coordenades ENU (metres) a lat/lon geogràfiques.

    Projecció inversa plana local. Mantenida per compatibilitat.
    """
    cos_lat = math.cos(math.radians(obs_lat))
    dlat = north_m / EARTH_RADIUS_M
    dlon = east_m / (cos_lat * EARTH_RADIUS_M) if cos_lat > 1e-10 else 0.0
    return obs_lat + math.degrees(dlat), obs_lon + math.degrees(dlon)


# ── Atenuació integrada ────────────────────────────────────────────────

def _optical_depth_segment(
    z_start: float, z_end: float,
    dist_m: float,
    beta_ext: float,
    H_scale: float,
) -> float:
    """Profunditat òptica per a un segment vertical amb densitat exponencial.

    Integra β(h) ds ≈ β₀ · exp(-z_mid/H) · dist.
    """
    z_mid = max(0.0, (z_start + z_end) / 2.0)
    density = math.exp(-z_mid / H_scale)
    return beta_ext * density * dist_m


def _total_optical_depth(
    z_start: float, z_end: float, dist_m: float,
    atm: ClearAtmosphereProfile,
) -> float:
    """Profunditat òptica total (molecular + aerosol) per un segment."""
    tau_mol = _optical_depth_segment(z_start, z_end, dist_m, atm.beta_mol_ext, atm.H_mol_m)
    tau_aer = _optical_depth_segment(z_start, z_end, dist_m, atm.beta_aer_ext, atm.H_aer_m)
    return tau_mol + tau_aer


def _transmittance(
    z_start: float, z_end: float, dist_m: float,
    atm: ClearAtmosphereProfile,
) -> float:
    """Transmitància (0..1) per un segment."""
    tau = _total_optical_depth(z_start, z_end, dist_m, atm)
    return math.exp(-min(tau, 40.0))


# ── Solver principal ────────────────────────────────────────────────────

class SkyglowSolverConfig:
    """Configuració del solver de dispersió."""

    def __init__(
        self,
        *,
        source_radius_m: float = 200_000.0,
        source_factor: int = 128,
        source_max_cells: int = 5_000,
        ray_steps: int = 40,
        ray_max_length_m: float = 50_000.0,
        angular_hypothesis_index: int = 0,
        dem_sample_resolution_m: float = DEM_RESOLUTION_M,
        max_dem_samples_per_segment: int = 50,
    ) -> None:
        self.source_radius_m = source_radius_m
        self.source_factor = source_factor
        self.source_max_cells = source_max_cells
        self.ray_steps = ray_steps
        self.ray_max_length_m = ray_max_length_m
        self.angular_hypothesis_index = angular_hypothesis_index
        self.dem_sample_resolution_m = dem_sample_resolution_m
        self.max_dem_samples_per_segment = max_dem_samples_per_segment


@dataclass(frozen=True, slots=True)
class PrecomputedSource:
    """Font emissiva precomputada amb posició ECEF local respecte a l'observador.

    Reparació v3 (7.1-C geomètrica):
    - src_x, src_y, src_z: posició ECEF local de la font (metres),
      on l'observador és a l'origen i Z apunta cap amunt (radial).
    - cell_half_diag_m: meitat de la diagonal de la cel·la emissora.
    """
    lat: float
    lon: float
    src_alt: float
    emission: float
    src_x: float
    src_y: float
    src_z: float
    cell_half_diag_m: float
    mol_factor: float
    aer_factor: float


def _adaptive_dem_samples(horiz_dist_m: float, config: SkyglowSolverConfig) -> int:
    """Determina el nombre de mostres DEM per a un segment."""
    if horiz_dist_m < 100.0:
        return 2
    n = int(horiz_dist_m / config.dem_sample_resolution_m)
    return max(3, min(n, config.max_dem_samples_per_segment))


def _check_dem_along_segment(
    p1x: float, p1y: float, p1z: float,
    p2x: float, p2y: float, p2z: float,
    obs_lat_rad: float, obs_lon_rad: float, obs_alt_m: float,
    dem_sampler: DemElevationSampler,
    n_samples: int,
) -> bool:
    """Comprova si un segment travessa terreny DEM.

    Retorna True si el segment està ocult (travessa terreny).
    """
    for i in range(1, n_samples):
        frac = i / n_samples
        cx = p1x + (p2x - p1x) * frac
        cy = p1y + (p2y - p1y) * frac
        cz = p1z + (p2z - p1z) * frac

        height = _height_above_sphere_local(cx, cy, cz, obs_alt_m)

        if height > MAX_TERRAIN_HEIGHT_M:
            continue

        c_lat, c_lon, _ = _local_ecef_to_geodetic(
            obs_lat_rad, obs_lon_rad, obs_alt_m, cx, cy, cz,
        )

        dem_elev = dem_sampler.sample_elevation(c_lat, c_lon)
        if dem_elev is not None and height < dem_elev:
            return True

    return False


def _solve_single_ray_fast(
    observer: ObserverPhysicalPose,
    azimuth_rad: float,
    elevation_rad: float,
    sources: list[PrecomputedSource],
    atm: ClearAtmosphereProfile,
    angular_hypothesis: AngularEmissionHypothesis,
    config: SkyglowSolverConfig,
    dem_sampler: DemElevationSampler | None = None,
    obs_lat_rad: float = 0.0,
    obs_lon_rad: float = 0.0,
) -> SkyglowRayResult:
    az_deg = math.degrees(azimuth_rad)
    el_deg = math.degrees(elevation_rad)

    if not sources:
        return SkyglowRayResult(
            azimuth_deg=az_deg, elevation_deg=el_deg,
            radiance_relative=0.0, status=RayStatus.NO_SOURCES,
            terrain_occluded=False, path_length_m=0.0,
        )

    cos_el = math.cos(elevation_rad)
    sin_el = math.sin(elevation_rad)
    cos_az = math.cos(azimuth_rad)
    sin_az = math.sin(azimuth_rad)

    # Direcció de mirada en ENU local (unitari)
    view_x = sin_az * cos_el
    view_y = cos_az * cos_el
    view_z = sin_el

    ray_max = config.ray_max_length_m
    if sin_el > 0.01:
        ray_to_top = (atm.atm_height_m - observer.z_abs_m) / sin_el
        ray_max = min(ray_max, max(100.0, ray_to_top))

    # ── Ocultació del raig de visió ──
    terrain_hit_s = ray_max
    terrain_occluded = False

    # Intersecció analítica amb l'esfera de la Terra
    if elevation_rad < math.radians(80.0):
        R = EARTH_RADIUS_M
        R_plus_alt = R + observer.z_abs_m
        # P(s) = s * view, centre Terra a (0, 0, -(R+z_obs))
        # |s*v - C|² = R² → s² + 2s*vz*R_plus_alt + z_obs*(2R+z_obs) = 0
        B_sphere = 2.0 * view_z * R_plus_alt
        C_sphere = observer.z_abs_m * (2.0 * R + observer.z_abs_m)

        discriminant = B_sphere * B_sphere - 4.0 * C_sphere
        if discriminant >= 0:
            sqrt_disc = math.sqrt(discriminant)
            s1 = (-B_sphere - sqrt_disc) / 2.0
            s2 = (-B_sphere + sqrt_disc) / 2.0
            s_hit = s1 if s1 > 1.0 else (s2 if s2 > 1.0 else -1.0)
            if 0 < s_hit < terrain_hit_s:
                terrain_hit_s = s_hit
                terrain_occluded = True

    # DEM: mostreig adaptatiu
    if dem_sampler is not None:
        check_length = terrain_hit_s
        if sin_el > 0.01:
            s_to_max_terrain = (MAX_TERRAIN_HEIGHT_M - observer.z_abs_m) / sin_el
            if s_to_max_terrain > 0:
                check_length = min(check_length, max(s_to_max_terrain * 1.2, 5000.0))
            else:
                check_length = min(check_length, 5000.0)

        horiz_check_length = check_length * max(abs(cos_el), 0.1)
        n_dem_checks = _adaptive_dem_samples(horiz_check_length, config)

        for i_check in range(1, n_dem_checks + 1):
            s_check = check_length * i_check / n_dem_checks
            px = s_check * view_x
            py = s_check * view_y
            pz = s_check * view_z

            height = _height_above_sphere_local(px, py, pz, observer.z_abs_m)

            if height > MAX_TERRAIN_HEIGHT_M:
                break

            if height < -500:
                if s_check < terrain_hit_s:
                    terrain_hit_s = s_check
                    terrain_occluded = True
                break

            p_lat, p_lon, _ = _local_ecef_to_geodetic(
                obs_lat_rad, obs_lon_rad, observer.z_abs_m,
                px, py, pz,
            )
            dem_elev = dem_sampler.sample_elevation(p_lat, p_lon)
            if dem_elev is not None and height < dem_elev:
                if s_check < terrain_hit_s:
                    terrain_hit_s = s_check
                    terrain_occluded = True
                break

    actual_ray_length = terrain_hit_s if terrain_occluded else ray_max

    if actual_ray_length < 10.0:
        return SkyglowRayResult(
            azimuth_deg=az_deg, elevation_deg=el_deg,
            radiance_relative=0.0, status=RayStatus.TERRAIN_OCCLUDED,
            terrain_occluded=True, path_length_m=actual_ray_length,
        )

    n_steps = config.ray_steps
    ds = actual_ray_length / n_steps
    total_radiance = 0.0

    out_x = -view_x
    out_y = -view_y
    out_z = -view_z

    for i_step in range(n_steps):
        s = (i_step + 0.5) * ds
        p_x = s * view_x
        p_y = s * view_y
        p_z_local = s * view_z

        p_height = _height_above_sphere_local(p_x, p_y, p_z_local, observer.z_abs_m)

        if p_height < 0 or p_height > atm.atm_height_m:
            continue

        mol_dens = atm.mol_density(p_height)
        aer_dens = atm.aer_density(p_height)
        beta_sca_mol = atm.beta_mol_sca * mol_dens
        beta_sca_aer = atm.beta_aer_sca * aer_dens

        t_p_obs = _transmittance(
            min(p_height, observer.z_abs_m),
            max(p_height, observer.z_abs_m),
            s,
            atm,
        )

        if t_p_obs < 1e-8:
            continue

        for src in sources:
            delta_x = p_x - src.src_x
            delta_y = p_y - src.src_y
            delta_z = p_z_local - src.src_z

            dist_src_p_sq = delta_x * delta_x + delta_y * delta_y + delta_z * delta_z

            min_dist_sq = src.cell_half_diag_m * src.cell_half_diag_m
            effective_dist_sq = max(min_dist_sq, dist_src_p_sq)
            dist_src_p = math.sqrt(dist_src_p_sq)
            if dist_src_p < 1.0:
                dist_src_p = 1.0

            # Intersecció Terra sòlida: font → p
            if _segment_intersects_earth(
                src.src_x, src.src_y, src.src_z,
                p_x, p_y, p_z_local,
                obs_lat_rad, obs_lon_rad, observer.z_abs_m,
            ):
                continue

            # Apantallament DEM adaptatiu (font → p)
            source_occluded = False
            if dem_sampler is not None and dist_src_p > 100.0:
                horiz_dist_src_p = math.sqrt(delta_x * delta_x + delta_y * delta_y)
                n_dem = _adaptive_dem_samples(horiz_dist_src_p, config)
                source_occluded = _check_dem_along_segment(
                    src.src_x, src.src_y, src.src_z,
                    p_x, p_y, p_z_local,
                    obs_lat_rad, obs_lon_rad, observer.z_abs_m,
                    dem_sampler, n_dem,
                )

            if source_occluded:
                continue

            # Angle d'emissió zenital (font → p)
            # Vertical local a la font (direcció radial des del centre de la Terra)
            src_global_x = src.src_x
            src_global_y = src.src_y
            src_global_z = src.src_z + EARTH_RADIUS_M + observer.z_abs_m
            src_r = math.sqrt(
                src_global_x * src_global_x
                + src_global_y * src_global_y
                + src_global_z * src_global_z
            )
            if src_r < 1.0:
                src_r = 1.0
            up_src_x = src_global_x / src_r
            up_src_y = src_global_y / src_r
            up_src_z = src_global_z / src_r

            inv_dist = 1.0 / max(1.0, dist_src_p)
            inc_x = delta_x * inv_dist
            inc_y = delta_y * inv_dist
            inc_z = delta_z * inv_dist

            cos_zenith_src = inc_x * up_src_x + inc_y * up_src_y + inc_z * up_src_z
            if cos_zenith_src < 0.008726:
                continue

            zenith_src_deg = math.degrees(math.acos(max(-1.0, min(1.0, cos_zenith_src))))
            angular_weight = angular_hypothesis.hemisphere_density_sr_inverse(zenith_src_deg)

            # Transmissió font → p
            src_height = src.src_alt
            trans_z_start = min(src_height, p_height)
            trans_z_end = max(src_height, p_height)
            t_src_p = _transmittance(trans_z_start, trans_z_end, dist_src_p, atm)

            if t_src_p < 1e-8:
                continue

            # Angle de dispersió
            cos_scatter = inc_x * out_x + inc_y * out_y + inc_z * out_z
            cos_scatter = max(-1.0, min(1.0, cos_scatter))

            phase_mol = rayleigh_phase(cos_scatter)
            phase_aer = henyey_greenstein_phase(cos_scatter, atm.g_aer)

            scatter_coeff = beta_sca_mol * phase_mol + beta_sca_aer * phase_aer

            inv_sq_dist = 1.0 / effective_dist_sq

            contribution = (
                src.emission
                * angular_weight
                * inv_sq_dist
                * t_src_p
                * scatter_coeff
                * t_p_obs
                * ds
            )
            total_radiance += contribution

    status = RayStatus.TERRAIN_OCCLUDED if terrain_occluded else RayStatus.OK
    return SkyglowRayResult(
        azimuth_deg=az_deg,
        elevation_deg=el_deg,
        radiance_relative=max(0.0, total_radiance),
        status=status,
        terrain_occluded=terrain_occluded,
        path_length_m=actual_ray_length,
    )


def _precompute_sources(
    observer: ObserverPhysicalPose,
    sources: list[tuple[float, float, float, float, float]],
    atm: ClearAtmosphereProfile,
) -> list[PrecomputedSource]:
    """Converteix fonts (lat, lon, z, emission, half_diag) a PrecomputedSource amb coordenades ECEF locals."""
    obs_lat_rad = math.radians(observer.latitude_deg)
    obs_lon_rad = math.radians(observer.longitude_deg)

    precomputed = []
    for src_lat, src_lon, src_z, src_emission, half_diag in sources:
        if src_emission <= 0:
            continue
        src_x, src_y, src_z_local = _geodetic_to_local_ecef(
            obs_lat_rad, obs_lon_rad,
            src_lat, src_lon, src_z,
        )
        mol_factor = math.exp(-src_z / (2.0 * atm.H_mol_m))
        aer_factor = math.exp(-src_z / (2.0 * atm.H_aer_m))
        precomputed.append(PrecomputedSource(
            lat=src_lat, lon=src_lon, src_alt=src_z, emission=src_emission,
            src_x=src_x, src_y=src_y, src_z=src_z_local,
            cell_half_diag_m=max(50.0, half_diag),
            mol_factor=mol_factor, aer_factor=aer_factor,
        ))
    return precomputed


def solve_single_ray(
    observer: ObserverPhysicalPose,
    azimuth_rad: float,
    elevation_rad: float,
    sources: list[tuple[float, float, float, float, float]],
    atm: ClearAtmosphereProfile,
    angular_hypothesis: AngularEmissionHypothesis,
    config: SkyglowSolverConfig,
    dem_sampler: DemElevationSampler | None = None,
) -> SkyglowRayResult:
    """Wrapper compatible for tests. Uses _solve_single_ray_fast internally."""
    obs_lat_rad = math.radians(observer.latitude_deg)
    obs_lon_rad = math.radians(observer.longitude_deg)
    precomputed = _precompute_sources(observer, sources, atm)
    return _solve_single_ray_fast(
        observer, azimuth_rad, elevation_rad, precomputed,
        atm, angular_hypothesis, config, dem_sampler,
        obs_lat_rad, obs_lon_rad,
    )


def solve_skyglow_snapshot(
    observer: ObserverPhysicalPose,
    sources: list[tuple[float, float, float, float, float]],
    atm: ClearAtmosphereProfile,
    angular_hypothesis: AngularEmissionHypothesis,
    *,
    grid: SkyglowGridSpec = DEFAULT_GRID,
    config: SkyglowSolverConfig | None = None,
    dem_sampler: DemElevationSampler | None = None,
    emission_source_sha256: str = "",
    emission_model_version: str = "",
    generation: int = 0,
    cancel_event: threading.Event | None = None,
    progress_callback: Callable[[int, int], None] | None = None,
) -> DirectionalSkyglowSnapshot:
    cfg = config or SkyglowSolverConfig()
    n_az = grid.n_azimuth
    n_el = grid.n_elevation
    total_rays = n_az * n_el

    radiance_buf = np.zeros((n_el, n_az), dtype=np.float32)
    terrain_mask = np.zeros((n_el, n_az), dtype=np.uint8)

    total_emission_proxy = sum(s[3] for s in sources if s[3] > 0)

    obs_lat_rad = math.radians(observer.latitude_deg)
    obs_lon_rad = math.radians(observer.longitude_deg)
    precomputed = _precompute_sources(observer, sources, atm)

    ok_count = 0

    for i_az in range(n_az):
        if cancel_event is not None and cancel_event.is_set():
            log.info("Solver de skyglow cancel·lat a azimut %d/%d", i_az, n_az)
            break

        az_deg = grid.azimuth_at(i_az)
        az_rad = math.radians(az_deg)

        for i_el in range(n_el):
            time.sleep(0)

            el_deg = grid.elevation_at(i_el)
            el_rad = math.radians(el_deg)

            result = _solve_single_ray_fast(
                observer=observer,
                azimuth_rad=az_rad,
                elevation_rad=el_rad,
                sources=precomputed,
                atm=atm,
                angular_hypothesis=angular_hypothesis,
                config=cfg,
                dem_sampler=dem_sampler,
                obs_lat_rad=obs_lat_rad,
                obs_lon_rad=obs_lon_rad,
            )

            radiance_buf[i_el, i_az] = result.radiance_relative
            if result.terrain_occluded:
                terrain_mask[i_el, i_az] = 1
            if result.status == RayStatus.OK:
                ok_count += 1

        if progress_callback is not None:
            progress_callback(i_az + 1, n_az)

    coverage = ok_count / total_rays if total_rays > 0 else 0.0
    peak = float(np.max(radiance_buf)) if radiance_buf.size > 0 else 0.0

    return DirectionalSkyglowSnapshot(
        observer=observer,
        atmosphere_version=atm.version,
        emission_source_sha256=emission_source_sha256,
        emission_model_version=emission_model_version,
        grid=grid,
        radiance_buffer=radiance_buf,
        terrain_mask=terrain_mask,
        coverage=coverage,
        solver_version=SOLVER_VERSION,
        source_radius_m=cfg.source_radius_m,
        source_count=len(sources),
        total_emission_proxy=total_emission_proxy,
        peak_radiance=peak,
        generation=generation,
        unit="relative_uncalibrated",
        angular_status="angular_experimental",
    )
