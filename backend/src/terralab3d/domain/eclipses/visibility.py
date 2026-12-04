"""Direccions ENU de la porció del disc solar que tapa la Lluna."""

from __future__ import annotations

import math

from terralab3d.domain.eclipses.models import ApparentEventBody

_Direction = tuple[float, float, float]


def _dot(a: _Direction, b: _Direction) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


def _normalize(v: _Direction) -> _Direction:
    east, up, north = v
    norm = math.hypot(*v)
    return east / norm, up / norm, north / norm


def _top(direction: _Direction, radius_rad: float) -> _Direction:
    east, up, north = direction
    horizontal = math.hypot(east, north)
    if horizontal <= 1e-12:
        return (0.0, 1.0, 0.0) if up > 0 else (math.sin(radius_rad), -math.cos(radius_rad), 0.0)
    if math.atan2(up, horizontal) + radius_rad >= math.pi / 2:
        return 0.0, 1.0, 0.0
    side = math.cos(radius_rad) - up * math.sin(radius_rad) / horizontal
    return east * side, up * math.cos(radius_rad) + horizontal * math.sin(radius_rad), north * side


def _horizontal(direction: _Direction) -> tuple[float, float]:
    east, up, north = direction
    return math.degrees(math.atan2(east, north)) % 360, math.degrees(math.atan2(up, math.hypot(east, north)))


def solar_overlap_points(sun: ApparentEventBody, moon: ApparentEventBody) -> tuple[tuple[float, float], ...]:
    """Mostreja punts dins de tots dos discos, en (azimut°, altura°).

    Inclou la part més alta de la intersecció esfèrica, els dos encreuaments
    dels limbes i els centres quan hi pertanyen. L'azimut es conserva perquè
    el relleu pot variar dins del mateix disc.
    """
    s, m = _normalize(sun.direction_enu), _normalize(moon.direction_enu)
    rs, rm = math.radians(sun.angular_radius_deg), math.radians(moon.angular_radius_deg)
    cs, cm = math.cos(rs), math.cos(rm)
    d = _dot(s, m)
    diff = tuple(a - b for a, b in zip(s, m, strict=True))
    if math.hypot(*diff) > 2 * math.sin((rs + rm) / 2):
        return ()
    points = [p for p in (s, m, _top(s, rs), _top(m, rm)) if _dot(p, s) >= cs - 1e-14 and _dot(p, m) >= cm - 1e-14]
    cross = (s[1]*m[2]-s[2]*m[1], s[2]*m[0]-s[0]*m[2], s[0]*m[1]-s[1]*m[0])
    sine = math.hypot(*cross)
    if sine > 1e-10:
        normal = _normalize(cross)
        tangent = (normal[1]*s[2]-normal[2]*s[1], normal[2]*s[0]-normal[0]*s[2], normal[0]*s[1]-normal[1]*s[0])
        x = (cm - d * cs) / sine
        y2 = math.sin(rs)**2 - x*x
        if y2 >= -1e-14:
            y = math.sqrt(max(y2, 0))
            for side in (-y, y):
                east, up, north = (a*cs + b*x + c*side for a,b,c in zip(s, tangent, normal, strict=True))
                points.append(_normalize((east, up, north)))
    return tuple(map(_horizontal, points))
