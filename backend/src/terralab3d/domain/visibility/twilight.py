"""Cribratge conservador de contrast solar per a les recomanacions visuals."""

from __future__ import annotations

import math

from terralab3d.domain.atmosphere.calculations import effective_star_limit, twilight_suppression
from terralab3d.domain.eclipses.calculations import angular_separation_deg
from terralab3d.domain.eclipses.models import Vector3
from terralab3d.domain.solar_system.calculations import AU_KM, moon_apparent_magnitude, planet_apparent_magnitude

_ASTRONOMICAL_NIGHT_DEG = -18.0
_CIVIL_TWILIGHT_DEG = -6.0
_CLEAR_SKY_LIMIT_V = 6.0
_CIVIL_TWILIGHT_BODIES = frozenset(("moon", "venus", "jupiter"))
_PLANETS = dict(zip(("mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"),
                    (199, 299, 499, 599, 699, 799, 899, 999), strict=True))


def astronomical_night(sun_altitude_deg: float) -> bool:
    return math.isfinite(sun_altitude_deg) and sun_altitude_deg <= _ASTRONOMICAL_NIGHT_DEG


def apparent_body_magnitude_v(
    body_id: str, direction: Vector3, distance_km: float,
    sun_direction: Vector3, sun_distance_km: float,
) -> float | None:
    """Usa les magnituds del pas 8 amb els vectors de la mateixa efemèride."""
    if not (math.isfinite(distance_km) and math.isfinite(sun_distance_km)
            and distance_km > 0 and sun_distance_km > 0):
        return None
    to_sun = tuple(s * sun_distance_km - b * distance_km for s, b in zip(sun_direction, direction, strict=True))
    sun_distance = math.hypot(*to_sun)
    if not math.isfinite(sun_distance) or sun_distance < 1:
        return None
    phase = angular_separation_deg((-direction[0], -direction[1], -direction[2]),
                                   (to_sun[0], to_sun[1], to_sun[2]))
    if body_id == "moon":
        return moon_apparent_magnitude(distance_km / AU_KM, sun_distance / AU_KM, phase)
    naif = _PLANETS.get(body_id)
    return planet_apparent_magnitude(naif, sun_distance / AU_KM, distance_km / AU_KM, phase) if naif else None


def passes_solar_contrast(
    sun_altitude_deg: float, altitude_deg: float, magnitude_v: float | None,
    *, body_id: str | None = None, solar_elongation_deg: float | None = None,
) -> bool:
    """Estima si la llum solar deixa prou contrast; no prova detecció.

    En nit astronòmica la llum solar deixa de ser un criteri de descart:
    catàleg, instrument, contaminació lumínica i meteorologia són independents.
    """
    if not math.isfinite(sun_altitude_deg) or sun_altitude_deg >= 0:
        return False
    if astronomical_night(sun_altitude_deg):
        return True
    if magnitude_v is None or not all(map(math.isfinite, (magnitude_v, altitude_deg))):
        return False
    if sun_altitude_deg > _CIVIL_TWILIGHT_DEG:
        # A tocar de la posta només recomanem cossos excepcionalment brillants
        # i prou separats del Sol. No inferim contrast d'una magnitud integrada.
        if (body_id not in _CIVIL_TWILIGHT_BODIES or magnitude_v > -2
                or solar_elongation_deg is None or not math.isfinite(solar_elongation_deg)
                or solar_elongation_deg < 20):
            return False
    limit = effective_star_limit(_CLEAR_SKY_LIMIT_V, altitude_deg,
                                 twilight_suppression_mag=twilight_suppression(sun_altitude_deg))
    return magnitude_v <= limit
