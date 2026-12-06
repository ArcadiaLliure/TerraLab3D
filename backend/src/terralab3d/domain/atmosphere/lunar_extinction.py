"""Profunditat òptica zenital del disc i de la llum lunar incident."""

import math

_REFERENCE_WAVELENGTH_NM = 550
_RGB_SAMPLE_WAVELENGTHS_NM = (650, _REFERENCE_WAVELENGTH_NM, 460)
_SEA_LEVEL_RAYLEIGH_DEPTH_V = 0.097
_REFERENCE_TURBIDITY = 2.5
_AEROSOL_ANGSTROM_EXPONENT = 1.3


def lunar_optical_depth_rgb(
    extinction_v: float, turbidity: float,
) -> tuple[float, float, float]:
    """Extinció en mag/massa d'aire → profunditat òptica adimensional.

    Mostreig espectral aproximat. El canal verd representa la banda V.
    La terbolesa visual modula els aerosols, mai a partir del Bortle.
    """
    molecular, aerosol = lunar_optical_components_rgb(extinction_v, turbidity)
    return (molecular[0] + aerosol[0], molecular[1] + aerosol[1], molecular[2] + aerosol[2])


def lunar_optical_components_rgb(
    extinction_v: float, turbidity: float,
) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    if not math.isfinite(extinction_v) or extinction_v <= 0.0:
        zero = (0.0, 0.0, 0.0)
        return zero, zero
    depth_v = extinction_v * math.log(10.0) / 2.5
    molecular = min(_SEA_LEVEL_RAYLEIGH_DEPTH_V, depth_v)
    haze = min(10.0, max(1.0, turbidity)) if math.isfinite(turbidity) else _REFERENCE_TURBIDITY
    aerosol = (depth_v - molecular) * haze / _REFERENCE_TURBIDITY
    r, g, b = (_REFERENCE_WAVELENGTH_NM / wavelength for wavelength in _RGB_SAMPLE_WAVELENGTHS_NM)
    return (
        (molecular * r**4, molecular * g**4, molecular * b**4),
        (aerosol * r**_AEROSOL_ANGSTROM_EXPONENT, aerosol * g**_AEROSOL_ANGSTROM_EXPONENT,
         aerosol * b**_AEROSOL_ANGSTROM_EXPONENT),
    )
