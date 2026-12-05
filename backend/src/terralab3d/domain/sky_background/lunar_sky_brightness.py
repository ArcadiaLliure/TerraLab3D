"""Aportació dispersada de la Lluna en banda V, en nanolamberts.

Model empíric de Krisciunas–Schaefer (1991), amb una aurèola Mie contínua i acotada.
No inclou meteorologia, llum directa, fons artificial ni sensibilitat visual.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.atmosphere.models import AtmosphereState

MODEL = "krisciunas-schaefer-v3"
FORWARD_CORE_DEG = 6
FORWARD_OUTER_DEG = 10
FORWARD_REFERENCE_ALTITUDE_DEG = 30
SCATTERING_SCALE = 1e6
REFERENCE_SKY_NL = 34.08 * math.exp(20.7233 - 0.92104 * 21.5)
VISUAL_EXTINCTION = AtmosphereState().extinction_coefficient


def airmass(up: float) -> float:
    return 1.0 / math.sqrt(0.04 + 0.96 * min(1.0, max(0.0, up)) ** 2)


def broad_angular_scattering(separation_deg: float) -> float:
    angle = math.radians(separation_deg)
    return 10**5.36 * (1.06 + math.cos(angle) ** 2) + 10 ** (6.15 - separation_deg / 40.0)


def forward_weight(separation_deg: float) -> float:
    t = min(1.0, max(0.0, (FORWARD_OUTER_DEG - separation_deg)
                         / (FORWARD_OUTER_DEG - FORWARD_CORE_DEG)))
    return t * t * (3.0 - 2.0 * t)


def forward_transmission(up: float, extinction: float) -> float:
    """Correcció diferencial per als raigs propers a la direcció lunar.

    Prop de l'eix els trams d'entrada i sortida comparteixen gairebé la mateixa
    columna atmosfèrica (Winkler 2022, §2.2). KS comprimeix la massa d'aire a un
    màxim de 5. Apliquem només la columna addicional de Kasten–Young respecte de
    KS, referida als 30° del cas de referència de la taula 2 de KS91. Això
    conserva la normalització del perfil alt. No és una integració radiativa.
    """
    altitude = math.degrees(math.asin(min(1.0, max(0.0, up))))
    reference_up = math.sin(math.radians(FORWARD_REFERENCE_ALTITUDE_DEG))
    reference = airmass_from_altitude_deg(FORWARD_REFERENCE_ALTITUDE_DEG) - airmass(reference_up)
    extra = max(0.0, airmass_from_altitude_deg(altitude) - airmass(up) - reference)
    return 10 ** (-0.4 * extinction * extra)


def angular_scattering(separation_deg: float) -> float:
    broad = broad_angular_scattering(separation_deg)
    if separation_deg >= FORWARD_OUTER_DEG:
        return broad
    # KS91 (19): el perfil exterior no és vàlid dins de 10°. Regularitzem
    # el terme invers quadràtic a 2°: és una aproximació, no una mesura del limbe.
    near_mie = 6.2e7 / (separation_deg**2 + 2.0**2)
    broad_mie = 10 ** (6.15 - separation_deg / 40.0)
    return broad + forward_weight(separation_deg) * (near_mie - broad_mie)


def sightline_scattering(up: float, extinction: float) -> float:
    return 1.0 - 10 ** (-0.4 * extinction * airmass(up))


@dataclass(frozen=True, slots=True)
class LunarSkyBrightness:
    direction_enu: tuple[float, float, float]
    extinction: float
    scale_nl: float
    forward_transmission: float

    def brightness_nl(self, direction_enu: tuple[float, float, float]) -> float:
        if direction_enu[1] < 0:
            return 0.0
        dot = sum(a * b for a, b in zip(self.direction_enu, direction_enu, strict=True))
        angle = math.degrees(math.acos(max(-1.0, min(1.0, dot))))
        broad = broad_angular_scattering(angle)
        scattering = broad + self.forward_transmission * (angular_scattering(angle) - broad)
        return (self.scale_nl * scattering / SCATTERING_SCALE
                * sightline_scattering(direction_enu[1], self.extinction))

    def to_dict(self) -> dict[str, object]:
        zenith_separation = math.degrees(math.acos(min(1.0, self.direction_enu[1])))
        adaptation = (self.scale_nl * broad_angular_scattering(zenith_separation) / SCATTERING_SCALE
                      * sightline_scattering(1.0, self.extinction))
        return {
            "model": MODEL,
            "directionENU": self.direction_enu,
            "extinction": self.extinction,
            "scaleNanoLamberts": self.scale_nl,
            "forwardTransmission": self.forward_transmission,
            "zenithNanoLamberts": self.brightness_nl((0.0, 1.0, 0.0)),
            # L'aurèola estreta no representa el camp global d'adaptació visual.
            "adaptationZenithNanoLamberts": adaptation,
        }


def estimate_lunar_sky(
    direction_enu: tuple[float, float, float],
    apparent_magnitude_v: float | None,
    extinction: float,
    eclipse_transmission: float,
) -> LunarSkyBrightness | None:
    """Usa la massa d'aire de dispersió KS als dos trams del model empíric.

    No equival a l'extinció del disc fins a l'observador: la dispersió es
    produeix a diverses altituds (KS91, secció 3). La magnitud aparent
    ja incorpora fase i distància.
    """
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
    relative_flux = 10 ** (-0.4 * (apparent_magnitude_v + 16.57))
    incoming_transmission = 10 ** (-0.4 * extinction * airmass(direction[1]))
    scale = SCATTERING_SCALE * relative_flux * incoming_transmission
    scale *= min(1.0, eclipse_transmission) * horizon_weight
    return LunarSkyBrightness(direction, extinction, scale, forward_transmission(direction[1], extinction))
