"""Integració espectral de la irradiància solar amb respostes de fotons."""

import numpy as np


def solar_equivalent_flam(waves, throughput, sun_waves, flam):
    """Irradiància solar CALSPEC a 1 UA, ponderada per la resposta a fotons."""
    if (len(waves) < 2 or len(sun_waves) < 2 or not (np.all(np.diff(waves) > 0) and np.all(np.diff(sun_waves) > 0))
            or not np.all(np.isfinite(throughput) & (throughput >= 0))
            or not np.all(np.isfinite(flam) & (flam > 0))
            or not (waves[0] >= sun_waves[0] and waves[-1] <= sun_waves[-1])):
        raise ValueError("El filtre i l'espectre solar no són compatibles")
    weight = waves * throughput
    integral = np.trapezoid(weight, x=waves)
    if not np.isfinite(integral) or integral <= 0:
        raise ValueError("La transmissió de la banda és nul·la")
    return float(np.trapezoid(np.interp(waves, sun_waves, flam) * weight, x=waves) / integral)
