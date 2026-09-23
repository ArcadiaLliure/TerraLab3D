"""Contractes immutables del proxy emissiu terrestre de la subfita 7.1-B.

Cap valor d'aquest mòdul és potència, flux fotomètric ni SQM calibrat.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


EMISSION_MODEL_VERSION = "viirs-relative-positive-area-v1"
EMISSION_UNIT = "relative_unknown_units*m2"


@dataclass(frozen=True, slots=True)
class GroundEmissionCell:
    """Cel·la global o tessel·la agregada amb les magnituds separades."""

    cell_id: str
    factor: int
    row: int
    col: int
    footprint_wgs84: tuple[float, float, float, float]  # oest, sud, est, nord
    centroid_lat_deg: float
    centroid_lon_deg: float
    valid: bool
    valid_cell_count: int
    full_area_m2: float
    valid_area_m2: float
    coverage: float
    raw_value: int | None
    value_decoded: float | None
    mean_value_decoded: float | None
    emission_proxy: float
    mean_emission_proxy: float | None
    minimum_decoded: float | None
    maximum_decoded: float | None
    negative_cell_count: int
    elevation_m: float | None
    vertical_datum: str | None
    terrain_status: str
    source_sha256: str
    decode_version: str
    emission_model_version: str
    dem_version: str
    unit_status: str = "relative_unknown_units"
    emission_unit: str = EMISSION_UNIT
    source_band: int = 1
    spectral_status: str = "VIIRS_DNB_response_for_derived_product_unverified"
    uncertainty_status: str = "source_and_angular_uncertainty_unquantified"

    def __post_init__(self) -> None:
        if self.factor < 1 or self.row < 0 or self.col < 0:
            raise ValueError("Identificador de cel·la emissiva invàlid")
        if self.valid_area_m2 < 0 or self.full_area_m2 < self.valid_area_m2:
            raise ValueError("Superfície vàlida fora de límits")
        if not 0 <= self.coverage <= 1:
            raise ValueError("Cobertura fora de [0, 1]")
        if self.emission_proxy < 0 or not math.isfinite(self.emission_proxy):
            raise ValueError("El proxy emissiu ha de ser finit i no negatiu")
        if self.valid != (self.valid_cell_count > 0):
            raise ValueError("Validesa i recompte no coincideixen")


@dataclass(frozen=True, slots=True)
class AngularEmissionHypothesis:
    """Forma angular exploratòria, normalitzada per hemisferi i al zenit."""

    model_version: str
    cosine_exponent: float
    source_band: str = "VIIRS_DNB_response_unverified"
    interpretation: str = "relative_angular_hypothesis"

    def __post_init__(self) -> None:
        if not math.isfinite(self.cosine_exponent) or self.cosine_exponent < 0:
            raise ValueError("L'exponent angular ha de ser finit i no negatiu")

    def relative_to_zenith(self, source_zenith_deg: float) -> float:
        if not math.isfinite(source_zenith_deg) or not 0 <= source_zenith_deg <= 90:
            raise ValueError("L'angle zenital de font ha d'estar entre 0 i 90 graus")
        return math.cos(math.radians(source_zenith_deg)) ** self.cosine_exponent

    def hemisphere_density_sr_inverse(self, source_zenith_deg: float) -> float:
        """Densitat dΩ normalitzada: integral hemisfèrica igual a 1."""
        return (self.cosine_exponent + 1) / (2 * math.pi) * self.relative_to_zenith(source_zenith_deg)


ANGULAR_HYPOTHESES = (
    AngularEmissionHypothesis("cosine-zenith-v1", 1.0),
    AngularEmissionHypothesis("broad-cosine-quarter-v1", 0.25),
)
