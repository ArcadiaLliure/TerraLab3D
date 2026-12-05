"""Cobertura del cel fix per a sectors locals i intervals siderals."""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass

import numpy as np

from terralab3d.domain.stars.calculations import equatorial_to_enu_matrix

_ROTATION_MARGIN_DEG = 1e-5
_TILE_DEG = 15.0


@dataclass(frozen=True, slots=True)
class AzimuthSector:
    """Interval en graus, en sentit horari des del nord; 0–360 és cel complet."""

    start_deg: float
    end_deg: float

    def __post_init__(self) -> None:
        if not (0 <= self.start_deg < 360 and 0 <= self.end_deg <= 360):
            raise ValueError("Azimuth sector bounds must be in [0, 360]")
        if self.start_deg == self.end_deg:
            raise ValueError("Azimuth sector must have positive width")

    @property
    def width_deg(self) -> float:
        width = self.end_deg - self.start_deg
        return width if width > 0 else width + 360

    def contains(self, azimuth_deg: float) -> bool:
        return (azimuth_deg - self.start_deg) % 360 < self.width_deg


@dataclass(frozen=True, slots=True)
class EquatorialBounds:
    dec_min_deg: float
    dec_max_deg: float
    ra_start_deg: float
    ra_end_deg: float


def _tiles(start: float, end: float) -> Iterator[tuple[float, float]]:
    count = max(1, math.ceil((end - start) / _TILE_DEG))
    width = (end - start) / count
    for i in range(count):
        yield start + (i + 0.5) * width, width / 2


def swept_equatorial_bounds(
    latitude_deg: float,
    start_lst_deg: float,
    swept_lst_deg: float,
    altitude_floor_deg: float,
    sectors: tuple[AzimuthSector, ...],
) -> Iterator[EquatorialBounds]:
    """Envolupa tota l'escombrada, inclosos pols, extrems i la costura d'RA."""
    inverse = equatorial_to_enu_matrix(
        math.radians(latitude_deg), math.radians(start_lst_deg),
    ).T
    for sector in sectors:
        for azimuth, az_half in _tiles(sector.start_deg, sector.start_deg + sector.width_deg):
            az = math.radians(azimuth)
            for altitude, alt_half in _tiles(altitude_floor_deg, 90.0):
                alt = math.radians(altitude)
                vector = inverse @ np.array((
                    math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt),
                ))
                dec = math.degrees(math.asin(max(-1.0, min(1.0, float(vector[2])))))
                ra = math.degrees(math.atan2(float(vector[1]), float(vector[0]))) % 360
                # Suma dels trams de paral·lel i meridià: cota superior de
                # la distància geodèsica des del centre a qualsevol punt.
                radius = alt_half + az_half * math.cos(alt) + _ROTATION_MARGIN_DEG
                lower, upper = max(-90.0, dec - radius), min(90.0, dec + radius)
                if lower <= -90 or upper >= 90 or swept_lst_deg >= 360:
                    yield EquatorialBounds(lower, upper, 0.0, 360.0)
                    continue
                half_ra = math.degrees(math.asin(min(
                    1.0, math.sin(math.radians(radius)) / math.cos(math.radians(dec)),
                ))) + _ROTATION_MARGIN_DEG
                yield EquatorialBounds(lower, upper, ra - half_ra, ra + half_ra + swept_lst_deg)


def _azimuth(latitude: float, declination: float, hour_angle: float) -> float:
    east = -math.cos(declination) * math.sin(hour_angle)
    north = math.cos(latitude) * math.sin(declination) - (
        math.sin(latitude) * math.cos(declination) * math.cos(hour_angle)
    )
    return math.degrees(math.atan2(east, north)) % 360


def sector_hour_angle_windows(
    latitude_deg: float,
    declination_deg: float,
    start_hour_angle_deg: float,
    end_hour_angle_deg: float,
    sectors: tuple[AzimuthSector, ...],
) -> Iterator[tuple[float, float]]:
    """Troba creuaments de plans d'azimut sense mostrejar el temps."""
    if any(sector.width_deg == 360 for sector in sectors):
        yield start_hour_angle_deg, end_hour_angle_deg
        return

    latitude = math.radians(latitude_deg)
    declination = math.radians(declination_deg)
    cuts = {start_hour_angle_deg, end_hour_angle_deg}
    # El zenit i el nadir també són discontinuïtats d’azimut.
    cuts.update(180.0 * turn for turn in range(
        math.ceil(start_hour_angle_deg / 180), math.floor(end_hour_angle_deg / 180) + 1,
    ))
    for sector in sectors:
        for boundary in (sector.start_deg, sector.end_deg):
            az = math.radians(boundary)
            # E·cos(A) − N·sin(A) = a·sin(H) + b·cos(H) − k.
            a = -math.cos(declination) * math.cos(az)
            b = math.sin(latitude) * math.cos(declination) * math.sin(az)
            k = math.cos(latitude) * math.sin(declination) * math.sin(az)
            amplitude = math.hypot(a, b)
            if amplitude <= 1e-15 or abs(k) > amplitude * (1 + 1e-14):
                continue
            phase = math.atan2(b, a)
            root = math.asin(max(-1.0, min(1.0, k / amplitude)))
            for solution in (root, math.pi - root):
                angle = math.degrees(solution - phase)
                first = math.ceil((start_hour_angle_deg - angle) / 360)
                last = math.floor((end_hour_angle_deg - angle) / 360)
                cuts.update(angle + 360 * turn for turn in range(first, last + 1))

    pending: tuple[float, float] | None = None
    ordered = sorted(cuts)
    for left, right in zip(ordered, ordered[1:]):
        if right - left <= 1e-10:
            continue
        azimuth = _azimuth(latitude, declination, math.radians((left + right) / 2))
        if not any(sector.contains(azimuth) for sector in sectors):
            if pending is not None:
                yield pending
                pending = None
        else:
            pending = (left if pending is None else pending[0], right)
    if pending is not None:
        yield pending
