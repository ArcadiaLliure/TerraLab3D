"""Estimador zenital de qualitat del cel (Pas 7.1-D).

Implementa la conversió de radiància artificial a magnituds per arcsec^2 (SQM)
i classe Bortle equivalent, combinant el camp artificial amb un fons natural.
"""

from __future__ import annotations

import math

from terralab3d.domain.light_pollution.skyglow_models import (
    DirectionalSkyglowSnapshot,
    ZenithSkyQualityEstimate,
)


def estimate_zenith_sqm(
    snapshot: DirectionalSkyglowSnapshot,
    calibration_factor: float = 1.0,
    uncalibrated: bool = True,
) -> ZenithSkyQualityEstimate:
    """Calcula la brillantor zenital i la classe Bortle equivalent.

    Extreu la radiància artificial de la porció zenital del snapshot,
    aplica el factor de calibratge (per defecte 1 fins que es validin dades),
    i la suma al fons natural per obtenir l'SQM.
    """
    # 1. Extreure radiància zenital del snapshot.
    # El zenit (elevació +90) correspon a l'últim índex de n_elevation.
    # Fem la mitjana de tots els azimuts a l'última elevació.
    if snapshot.radiance_buffer.shape[0] == 0:
        zenith_relative_radiance = 0.0
    else:
        # L'índex -1 de la primera dimensió és l'elevació més alta.
        zenith_relative_radiance = float(snapshot.radiance_buffer[-1, :].mean())

    # 2. Aplicar calibratge (relatiu a mcd/m2).
    # Actualment sense calibrar, usem un factor provisional.
    artificial_mcd_m2 = zenith_relative_radiance * calibration_factor

    # Fons natural sense Lluna (~21.6 mag/arcsec2).
    natural_mcd_m2 = 0.174
    total_mcd_m2 = artificial_mcd_m2 + natural_mcd_m2

    # 3. Conversió a magnituds per arcsec^2 (SQM).
    # Fórmula: SQM = 21.6 - 2.5 * log10(L_total / L_natural)
    # on L_natural = 0.174 mcd/m2 dóna SQM = 21.6.
    sqm = 21.6 - 2.5 * math.log10(total_mcd_m2 / natural_mcd_m2)

    # 4. Estimació classe Bortle.
    bortle = sqm_to_bortle(sqm)

    return ZenithSkyQualityEstimate(
        observer=snapshot.observer,
        total_zenith_radiance_mcd_m2=total_mcd_m2,
        sqm_zenith_mag_arcsec2=sqm,
        bortle_equivalent=bortle,
        uncalibrated=uncalibrated,
        band="V_band",
        natural_background_mcd_m2=natural_mcd_m2,
    )


def sqm_to_bortle(sqm: float) -> int:
    """Converteix magnituds SQM a classe Bortle (1-9) mitjançant llindars clàssics."""
    if sqm >= 21.99:
        return 1
    if sqm >= 21.89:
        return 2
    if sqm >= 21.69:
        return 3
    if sqm >= 20.49:
        return 4
    if sqm >= 19.50:
        return 5
    if sqm >= 18.94:
        return 6
    if sqm >= 18.38:
        return 7
    if sqm >= 17.80:
        return 8
    return 9
