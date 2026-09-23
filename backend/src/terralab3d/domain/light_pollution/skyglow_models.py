"""Contractes immutables per al solver de dispersió atmosfèrica artificial (7.1-C).

Cap valor d'aquest mòdul depèn del renderer, de la càmera ni de l'estat de navegació.
L'observador és un punt geodèsic físic amb cota absoluta; la seva traducció des de
la posició de navegació ENU local és responsabilitat del coordinador d'aplicació.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

import numpy as np
from numpy.typing import NDArray


# ── Observador ──────────────────────────────────────────────────────────

class VerticalDatum(StrEnum):
    """Datum vertical de la cota absoluta de l'observador."""
    EGM96 = "EGM96"
    WGS84_ELLIPSOIDAL = "WGS84_ellipsoidal"
    UNKNOWN = "unknown"


@dataclass(frozen=True, slots=True)
class ObserverPhysicalPose:
    """Posició geodèsica absoluta de l'observador per al solver de dispersió.

    Nota: ``positionUpM`` ENU és local i relatiu a la superfície; no és cota
    absoluta. La traducció ``terrain_elevation_m + height_offset_m → z_abs_m``
    la fa el coordinador d'aplicació, no el domini.
    """
    latitude_deg: float
    longitude_deg: float
    z_abs_m: float
    vertical_datum: VerticalDatum = VerticalDatum.UNKNOWN
    source: str = "navigation"

    def __post_init__(self) -> None:
        if not math.isfinite(self.latitude_deg) or not (-90 <= self.latitude_deg <= 90):
            raise ValueError(f"Latitud fora de rang: {self.latitude_deg}")
        if not math.isfinite(self.longitude_deg) or not (-180 <= self.longitude_deg <= 180):
            raise ValueError(f"Longitud fora de rang: {self.longitude_deg}")
        if not math.isfinite(self.z_abs_m) or self.z_abs_m < -500:
            raise ValueError(f"Cota absoluta invàlida: {self.z_abs_m}")


# ── Atmosfera clara de referència ───────────────────────────────────────

CLEAR_ATMOSPHERE_V1 = "clear-atmosphere-v1"

@dataclass(frozen=True, slots=True)
class ClearAtmosphereProfile:
    """Perfil atmosfèric versionat per al solver de dispersió.

    Valors per defecte: atmosfera clara de referència estàndard, banda
    efectiva VIIRS DNB (~500-900 nm, ponderada). No pretén calibratge absolut;
    la sortida del solver és ``relative_uncalibrated``.

    Paràmetres:
        version: Identificador del perfil per a traçabilitat.
        H_mol_m: Alçada d'escala molecular (Rayleigh), metres.
        H_aer_m: Alçada d'escala d'aerosols (Mie), metres.
        beta_mol_sca: Coeficient de dispersió molecular a nivell del mar, 1/m.
        beta_aer_sca: Coeficient de dispersió d'aerosols a nivell del mar, 1/m.
        beta_mol_ext: Coeficient d'extinció molecular total (≈ beta_mol_sca), 1/m.
        beta_aer_ext: Coeficient d'extinció d'aerosols total, 1/m.
        g_aer: Paràmetre d'asimetria Henyey-Greenstein per als aerosols.
        ground_albedo: Albedo efectiu del sòl (reflexió de llum cap amunt).
        atm_height_m: Alçada efectiva de l'atmosfera per a la integració.
    """
    version: str = CLEAR_ATMOSPHERE_V1
    H_mol_m: float = 8000.0
    H_aer_m: float = 1500.0
    beta_mol_sca: float = 1.39e-5     # ~Rayleigh a 550 nm, 1/m
    beta_aer_sca: float = 2.0e-5      # Aerosol clar, 1/m
    beta_mol_ext: float = 1.39e-5
    beta_aer_ext: float = 2.5e-5      # Extinció > dispersió (absorció)
    g_aer: float = 0.70               # Forward scattering urbà
    ground_albedo: float = 0.15
    atm_height_m: float = 50_000.0    # Límit pràctic d'integració

    def __post_init__(self) -> None:
        for name, value in (
            ("H_mol_m", self.H_mol_m), ("H_aer_m", self.H_aer_m),
            ("beta_mol_sca", self.beta_mol_sca), ("beta_aer_sca", self.beta_aer_sca),
            ("beta_mol_ext", self.beta_mol_ext), ("beta_aer_ext", self.beta_aer_ext),
            ("atm_height_m", self.atm_height_m),
        ):
            if not math.isfinite(value) or value <= 0:
                raise ValueError(f"{name} ha de ser finit i positiu: {value}")
        if not math.isfinite(self.g_aer) or not (-1 <= self.g_aer <= 1):
            raise ValueError(f"g_aer fora de rang [-1, 1]: {self.g_aer}")
        if not math.isfinite(self.ground_albedo) or not (0 <= self.ground_albedo <= 1):
            raise ValueError(f"Albedo fora de [0, 1]: {self.ground_albedo}")

    def mol_density(self, height_m: float) -> float:
        """Densitat molecular relativa a nivell del mar."""
        return math.exp(-max(0.0, height_m) / self.H_mol_m)

    def aer_density(self, height_m: float) -> float:
        """Densitat d'aerosols relativa a nivell del mar."""
        return math.exp(-max(0.0, height_m) / self.H_aer_m)


# ── Resultat per raig ───────────────────────────────────────────────────

class RayStatus(StrEnum):
    """Estat d'un raig del solver de dispersió."""
    OK = "ok"
    TERRAIN_OCCLUDED = "terrain_occluded"
    OUTSIDE_MODEL_DOMAIN = "outside_model_domain"
    NO_SOURCES = "no_sources"
    ERROR = "error"


@dataclass(frozen=True, slots=True)
class SkyglowRayResult:
    """Resultat d'un raig individual del solver."""
    azimuth_deg: float
    elevation_deg: float
    radiance_relative: float
    status: RayStatus
    terrain_occluded: bool
    path_length_m: float

    def __post_init__(self) -> None:
        if not math.isfinite(self.radiance_relative) or self.radiance_relative < 0:
            raise ValueError(f"Radiància relativa invàlida: {self.radiance_relative}")


# ── Snapshot direccional ────────────────────────────────────────────────

@dataclass(frozen=True, slots=True)
class SkyglowGridSpec:
    """Especificació de la graella angular del buffer de skyglow."""
    n_azimuth: int
    n_elevation: int
    azimuth_start_deg: float
    azimuth_step_deg: float
    elevation_start_deg: float
    elevation_step_deg: float
    azimuth_convention: str = "north_zero_clockwise"
    angle_convention: str = "altitude_deg"

    def __post_init__(self) -> None:
        if self.n_azimuth < 4 or self.n_elevation < 4:
            raise ValueError("Resolució angular insuficient")
        if not math.isfinite(self.azimuth_step_deg) or self.azimuth_step_deg <= 0:
            raise ValueError(f"Pas azimutal invàlid: {self.azimuth_step_deg}")
        if not math.isfinite(self.elevation_step_deg) or self.elevation_step_deg <= 0:
            raise ValueError(f"Pas d'elevació invàlid: {self.elevation_step_deg}")

    @property
    def azimuth_end_deg(self) -> float:
        return self.azimuth_start_deg + self.n_azimuth * self.azimuth_step_deg

    @property
    def elevation_end_deg(self) -> float:
        return self.elevation_start_deg + self.n_elevation * self.elevation_step_deg

    def azimuth_at(self, index: int) -> float:
        return self.azimuth_start_deg + index * self.azimuth_step_deg

    def elevation_at(self, index: int) -> float:
        return self.elevation_start_deg + index * self.elevation_step_deg


# Resolució per defecte: 360×48 (1° azimut × 2° elevació, rang [-5°, +90°])
DEFAULT_GRID = SkyglowGridSpec(
    n_azimuth=360,
    n_elevation=48,
    azimuth_start_deg=0.0,
    azimuth_step_deg=1.0,
    elevation_start_deg=-5.0,
    elevation_step_deg=2.0,
)


@dataclass(frozen=True, slots=True)
class DirectionalSkyglowSnapshot:
    """Camp angular complet de brillantor artificial del cel.

    El buffer ``radiance_buffer`` conté la radiància relativa no calibrada
    per a cada cel·la angular. La màscara ``terrain_mask`` indica quines
    direccions estan ocultades per terreny sòlid (on el cel no s'ha de
    renderitzar).
    """
    observer: ObserverPhysicalPose
    atmosphere_version: str
    emission_source_sha256: str
    emission_model_version: str
    grid: SkyglowGridSpec
    radiance_buffer: NDArray[np.float32]
    terrain_mask: NDArray[np.uint8]
    coverage: float
    solver_version: str
    source_radius_m: float
    source_count: int
    total_emission_proxy: float
    peak_radiance: float
    generation: int = 0
    error_estimate: float | None = None
    unit: str = "relative_uncalibrated"
    angular_status: str = "angular_experimental"

    def __post_init__(self) -> None:
        expected_shape = (self.grid.n_elevation, self.grid.n_azimuth)
        if self.radiance_buffer.shape != expected_shape:
            raise ValueError(
                f"Buffer shape {self.radiance_buffer.shape} != expected {expected_shape}"
            )

        if self.terrain_mask.shape != expected_shape:
            raise ValueError(
                f"Terrain mask shape {self.terrain_mask.shape} != expected {expected_shape}"
            )
        if not 0 <= self.coverage <= 1:
            raise ValueError(f"Cobertura fora de [0, 1]: {self.coverage}")


# ── Estimació Zenital ───────────────────────────────────────────────────

@dataclass(frozen=True, slots=True)
class ZenithSkyQualityEstimate:
    """Estimació mundial de brillantor zenital i classe Bortle equivalent (Pas 7.1-D)."""
    observer: ObserverPhysicalPose
    total_zenith_radiance_mcd_m2: float
    sqm_zenith_mag_arcsec2: float
    bortle_equivalent: int
    uncalibrated: bool = True
    band: str = "V_band"
    natural_background_mcd_m2: float = 0.174

