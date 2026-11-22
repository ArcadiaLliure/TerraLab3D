"""Índex espacial exploratori, en les unitats relatives de la font."""

from collections.abc import Iterable
from math import fsum, isfinite, log10

from .calculations import clamp_bortle

SUPPORT_M = 180_000.0
SCALE_M = 30_000.0
MODEL_VERSION = "viirs-spatial-relative-v1"
VISUAL_MODEL_VERSION = f"{MODEL_VERSION}/log-bortle-v1"

# Mateix TIFF, descodificador, radi i nivell per als dos emplaçaments.
# Valors de disseny visual, amb el context observacional de la XOCL a la subfita 7.4.
AMITGES_INDEX = 26_618_909_450.605663
BARCELONA_INDEX = 390_430_993_959.1157
AMITGES_BORTLE = 3.0
BARCELONA_BORTLE = 8.5


def bortle_from_viirs_index(index: float) -> float:
    """Interpolació logarítmica i saturació als extrems de l'escala visual."""
    if not isfinite(index) or index < 0:
        raise ValueError("Índex VIIRS invàlid")
    if index == 0:
        return 1.0
    fraction = (log10(index) - log10(AMITGES_INDEX)) / log10(BARCELONA_INDEX / AMITGES_INDEX)
    return clamp_bortle(AMITGES_BORTLE + fraction * (BARCELONA_BORTLE - AMITGES_BORTLE))


def spatial_emission_index(
    samples: Iterable[tuple[float, float, float, float]],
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
        if distance >= SUPPORT_M:
            continue
        weight = (1.0 - (distance / SUPPORT_M) ** 2) ** 2 / (1.0 + (distance / SCALE_M) ** 2)
        contributions.append(weight * emission)
        valid_areas.append(weight * valid_area)
        full_areas.append(weight * full_area)
    total_area = fsum(full_areas)
    return fsum(contributions), min(1.0, fsum(valid_areas) / total_area) if total_area else 0.0
