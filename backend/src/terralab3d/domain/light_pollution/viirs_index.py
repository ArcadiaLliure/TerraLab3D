"""Índex espacial exploratori, en les unitats relatives de la font."""

from collections.abc import Iterable
from math import fsum

SUPPORT_M = 180_000.0
SCALE_M = 30_000.0
MODEL_VERSION = "viirs-spatial-relative-v1"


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
