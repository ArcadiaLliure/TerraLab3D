"""Llum lunar dispersada una vegada, amb dues components angulars normalitzades."""
from __future__ import annotations

import math
from dataclasses import dataclass

from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.atmosphere.lunar_extinction import lunar_optical_components_rgb
from terralab3d.domain.atmosphere.models import AtmosphereState

MODEL = "lunar-single-scatter-v1"
REFERENCE_SKY_MAG_V = 21.5
REFERENCE_SKY_NL = 34.08 * math.exp(20.7233 - 0.92104 * REFERENCE_SKY_MAG_V)
ARCSEC2_PER_STERADIAN = (180 * 3600 / math.pi) ** 2
AEROSOL_ASYMMETRY = 0.55
AEROSOL_SINGLE_SCATTER_ALBEDO = 0.9
# Només per a l'adaptació visual: vel difús equivalent, sense pic prop de la Lluna.
ISOTROPIC_PHASE = 1 / (4 * math.pi)

RGB = tuple[float, float, float]


def airmass(up: float) -> float:
    return airmass_from_altitude_deg(math.degrees(math.asin(min(1.0, max(0.0, up)))))


def phase_functions(cosine: float) -> tuple[float, float]:
    g = AEROSOL_ASYMMETRY
    rayleigh = 0.75 * (1 + cosine**2) * ISOTROPIC_PHASE
    mie = (1 - g*g) * ISOTROPIC_PHASE / (1 + g*g - 2*g*cosine)**1.5
    return rayleigh, mie


def path_transmission(depth: float, moon_airmass: float, view_airmass: float) -> float:
    """Integral dels dos trams de Beer–Lambert en una columna homogènia.

    Límit regular quan les dues masses d'aire coincideixen. Aproximació de
    Winkler (§2.2); Kasten–Young manté finites les columnes a l'horitzó.
    """
    delta = depth * abs(view_airmass - moon_airmass)
    mean = -math.expm1(-delta) / delta if delta >= 1e-4 else 1 - delta / 2 + delta**2 / 6
    return view_airmass * math.exp(-depth * min(moon_airmass, view_airmass)) * mean


@dataclass(frozen=True, slots=True)
class LunarSkyBrightness:
    direction_enu: RGB
    incident_ratio: float
    moon_airmass: float
    molecular_depth_rgb: RGB
    aerosol_depth_rgb: RGB

    def _channel(self, index: int, view_airmass: float, r: float, m: float) -> float:
        molecular = self.molecular_depth_rgb[index]
        aerosol = self.aerosol_depth_rgb[index]
        return self.incident_ratio * (
            molecular * r + aerosol * AEROSOL_SINGLE_SCATTER_ALBEDO * m
        ) * path_transmission(molecular + aerosol, self.moon_airmass, view_airmass)

    def brightness_nl(self, direction_enu: RGB) -> float:
        if direction_enu[1] < 0:
            return 0.0
        cosine = min(1.0, max(-1.0, sum(a*b for a, b in zip(self.direction_enu, direction_enu, strict=True))))
        return self._channel(1, airmass(direction_enu[1]), *phase_functions(cosine)) * REFERENCE_SKY_NL

    def to_dict(self) -> dict[str, object]:
        zenith = (0.0, 1.0, 0.0)
        adaptation = self._channel(1, 1.0, ISOTROPIC_PHASE, ISOTROPIC_PHASE)
        return {
            "model": MODEL,
            "directionENU": self.direction_enu,
            "incidentRatio": self.incident_ratio,
            "moonAirmass": self.moon_airmass,
            "molecularDepthRGB": self.molecular_depth_rgb,
            "aerosolDepthRGB": self.aerosol_depth_rgb,
            "zenithNanoLamberts": self.brightness_nl(zenith),
            "adaptationZenithNanoLamberts": adaptation * REFERENCE_SKY_NL,
        }


def estimate_lunar_sky(
    direction_enu: RGB, apparent_magnitude_v: float | None,
    extinction: float, eclipse_transmission: float,
    turbidity: float = AtmosphereState().turbidity,
) -> LunarSkyBrightness | None:
    if (apparent_magnitude_v is None or not math.isfinite(apparent_magnitude_v)
            or not -20.0 <= apparent_magnitude_v <= 30.0
            or not math.isfinite(extinction) or not 0.0 < extinction <= 2.0
            or not math.isfinite(eclipse_transmission) or eclipse_transmission <= 0.0
            or not all(math.isfinite(value) for value in direction_enu)
            or direction_enu[1] <= 0.0):
        return None
    length = math.hypot(*direction_enu)
    if not 0.99 <= length <= 1.01:
        return None
    direction = (direction_enu[0]/length, direction_enu[1]/length, direction_enu[2]/length)
    fade = min(1.0, direction[1] / math.sin(math.radians(2.0)))
    horizon_weight = fade * fade * (3.0 - 2.0 * fade)
    # Magnitud integrada de la Lluna / radiància de referència per estereoradiant.
    # Fase i distància ja són a la magnitud; l'espectre incident és una aproximació neutra.
    incident = 10 ** (-0.4 * (apparent_magnitude_v - REFERENCE_SKY_MAG_V)) / ARCSEC2_PER_STERADIAN
    molecular, aerosol = lunar_optical_components_rgb(extinction, turbidity)
    return LunarSkyBrightness(
        direction, incident * min(1.0, eclipse_transmission) * horizon_weight,
        airmass(direction[1]), molecular, aerosol,
    )
