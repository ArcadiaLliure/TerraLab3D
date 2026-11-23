"""Índex espacial exploratori, en les unitats relatives de la font."""

from collections.abc import Iterable
from math import fsum, isfinite, log, log1p

SUPPORT_M = 32_000.0
SCALE_M = 750.0
SAMPLING_FACTOR = 1
VISUAL_MODEL_VERSION = "viirs-zenith-power-v2"
CALIBRATION_ID = "xocl-2024-median-moonless-v1"
NATURAL_SQM = 22.0
INDEX_UNIT = 1e10
POWER_AMPLITUDE = 96.53931729293137
POWER_EXPONENT = 0.8790533722566546
_INDEX_RANGE = (7_851_849.619587049, 6_519_177_879.97797)
# Envolupant convexa de les estacions ajustades, en ordre antihorari (lon, lat).
_STATION_HULL = (
    (3.16623, 42.32312), (0.98448, 42.59679), (0.72969, 42.05169),
    (0.61573, 41.61578), (0.49248, 40.82085), (2.11800, 41.38472),
)


def artificial_to_natural_ratio(index: float) -> float:
    """Quocient de luminàncies equivalents en la banda del calibratge XOCL."""
    if not isfinite(index) or index < 0:
        raise ValueError("Índex VIIRS invàlid")
    return POWER_AMPLITUDE * (index / INDEX_UNIT) ** POWER_EXPONENT


def zenith_sqm_from_ratio(ratio: float) -> float:
    # L_total = L_natural * (1 + L_artificial / L_natural).
    return NATURAL_SQM - 2.5 * log1p(ratio) / log(10)


def has_xocl_support(lat: float, lon: float, index: float) -> bool:
    """Interpolació dins l'envolupant geogràfica i el rang d'índex observat."""
    # L'ordre de les operacions del mostreig pot moure el límit uns quants ULP.
    if not _INDEX_RANGE[0] * (1 - 1e-12) <= index <= _INDEX_RANGE[1] * (1 + 1e-12):
        return False
    return all(
        (x1 - x0) * (lat - y0) - (y1 - y0) * (lon - x0) >= -1e-10
        for (x0, y0), (x1, y1) in zip(_STATION_HULL, _STATION_HULL[1:] + _STATION_HULL[:1], strict=True)
    )


def spatial_emission_index(
    samples: Iterable[tuple[float, float, float, float]],
    *, support_m: float = SUPPORT_M, scale_m: float = SCALE_M,
) -> tuple[float, float]:
    """Distància, proxy×m², àrea vàlida i àrea total de cada cel·la.

    El nucli adimensional cau suaument a zero al radi de suport.
    La cobertura ponderada només descriu les cel·les mostrejades.
    No es renormalitza el proxy quan hi ha zones sense dades.
    """
    contributions = []
    valid_areas = []
    full_areas = []
    for distance, emission, valid_area, full_area in samples:
        if distance >= support_m:
            continue
        weight = (1.0 - (distance / support_m) ** 2) ** 2 / (1.0 + (distance / scale_m) ** 2)
        contributions.append(weight * emission)
        valid_areas.append(weight * valid_area)
        full_areas.append(weight * full_area)
    total_area = fsum(full_areas)
    return fsum(contributions), min(1.0, fsum(valid_areas) / total_area) if total_area else 0.0
