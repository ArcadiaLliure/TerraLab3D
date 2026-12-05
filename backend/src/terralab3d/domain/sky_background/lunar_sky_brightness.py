"""Aportació dispersada de la Lluna en banda V, en nanolamberts.

Model empíric de Krisciunas–Schaefer (1991), amb el terme Mie continu.
No inclou meteorologia, llum directa, fons artificial ni sensibilitat visual.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.atmosphere.models import AtmosphereState

MODEL = "krisciunas-schaefer-v1"
SCATTERING_SCALE = 1e6
REFERENCE_SKY_NL = 34.08 * math.exp(20.7233 - 0.92104 * 21.5)
VISUAL_EXTINCTION = AtmosphereState().extinction_coefficient


def airmass(up: float) -> float:
    return 1.0 / math.sqrt(0.04 + 0.96 * min(1.0, max(0.0, up)) ** 2)


def angular_scattering(separation_deg: float) -> float:
    angle = math.radians(separation_deg)
    return 10**5.36 * (1.06 + math.cos(angle) ** 2) + 10 ** (6.15 - separation_deg / 40.0)


def sightline_scattering(up: float, extinction: float) -> float:
    return 1.0 - 10 ** (-0.4 * extinction * airmass(up))


@dataclass(frozen=True, slots=True)
class LunarSkyBrightness:
    direction_enu: tuple[float, float, float]
    extinction: float
    scale_nl: float

    def brightness_nl(self, direction_enu: tuple[float, float, float]) -> float:
        if direction_enu[1] < 0:
            return 0.0
        dot = sum(a * b for a, b in zip(self.direction_enu, direction_enu, strict=True))
        angle = math.degrees(math.acos(max(-1.0, min(1.0, dot))))
        return (self.scale_nl * angular_scattering(angle) / SCATTERING_SCALE
                * sightline_scattering(direction_enu[1], self.extinction))

    def to_dict(self) -> dict[str, object]:
        return {
            "model": MODEL,
            "directionENU": self.direction_enu,
            "extinction": self.extinction,
            "scaleNanoLamberts": self.scale_nl,
            "zenithNanoLamberts": self.brightness_nl((0.0, 1.0, 0.0)),
        }


def estimate_lunar_sky(
    direction_enu: tuple[float, float, float],
    apparent_magnitude_v: float | None,
    extinction: float,
    eclipse_transmission: float,
    *,
    source_optical_depth_v: float,
) -> LunarSkyBrightness | None:
    """Escala a partir del flux lunar aparent i de l'extinció comuna del disc.

    La massa d'aire KS queda al terme de dispersió de la direcció del cel,
    no al camí de la Lluna. La magnitud ja incorpora fase i distància.
    """
    if (apparent_magnitude_v is None or not math.isfinite(apparent_magnitude_v)
            or not -20.0 <= apparent_magnitude_v <= 30.0
            or not math.isfinite(extinction) or not 0.0 < extinction <= 2.0
            or not math.isfinite(source_optical_depth_v) or source_optical_depth_v < 0.0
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
    relative_flux = 10 ** (-0.4 * (apparent_magnitude_v + 16.57))
    altitude_deg = math.degrees(math.asin(min(1.0, direction[1])))
    incoming_transmission = math.exp(-source_optical_depth_v * airmass_from_altitude_deg(altitude_deg))
    scale = SCATTERING_SCALE * relative_flux * incoming_transmission
    scale *= min(1.0, eclipse_transmission) * horizon_weight
    return LunarSkyBrightness(direction, extinction, scale)
