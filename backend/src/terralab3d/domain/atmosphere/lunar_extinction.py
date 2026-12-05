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
    if not math.isfinite(extinction_v) or extinction_v <= 0.0:
        return (0.0, 0.0, 0.0)
    depth_v = extinction_v * math.log(10.0) / 2.5
    molecular = min(_SEA_LEVEL_RAYLEIGH_DEPTH_V, depth_v)
    haze = min(10.0, max(1.0, turbidity)) if math.isfinite(turbidity) else _REFERENCE_TURBIDITY
    aerosol = (depth_v - molecular) * haze / _REFERENCE_TURBIDITY

    def depth_at(wavelength_nm: int) -> float:
        ratio = _REFERENCE_WAVELENGTH_NM / wavelength_nm
        return molecular * ratio**4 + aerosol * ratio**_AEROSOL_ANGSTROM_EXPONENT

    red, green, blue = _RGB_SAMPLE_WAVELENGTHS_NM
    return (depth_at(red), depth_at(green), depth_at(blue))
