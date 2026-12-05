"""Franges orientatives de catàleg amb el mateix horitzó que la trajectòria detallada."""

from __future__ import annotations

import math
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from threading import Event

import numpy as np
from numpy.typing import NDArray

from terralab3d.domain.eclipses.temporal import _check_cancel
from terralab3d.domain.horizon.models import HorizonProfile, HorizonQuality
from terralab3d.domain.visibility.models import HorizonProvenance, ObservableObject
from terralab3d.domain.visibility.sidereal_coverage import AzimuthSector

_BATCH_SIZE = 256


@dataclass(frozen=True, slots=True)
class TonightWindow:
    start: datetime
    end: datetime
    peak: datetime
    peak_altitude_deg: float
    horizon: HorizonProvenance


def sample_tonight_windows(
    targets: Sequence[ObservableObject],
    times: Sequence[datetime],
    sidereal_deg: Sequence[float],
    latitude_deg: float,
    profile: HorizonProfile | None,
    floor_deg: float,
    sectors: tuple[AzimuthSector, ...],
    minimum: timedelta,
    cancel: Event,
) -> Iterator[tuple[ObservableObject, list[TonightWindow]]]:
    """Resol intervals de mostres i n'interpola les vores. No crea trajectòries."""
    lat = math.radians(latitude_deg)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    grid = np.radians(sidereal_deg)[None, :]
    offsets = np.array([(instant - times[0]).total_seconds() for instant in times])
    minimum_seconds = minimum.total_seconds()

    for begin in range(0, len(targets), _BATCH_SIZE):
        _check_cancel(cancel)
        batch = targets[begin:begin + _BATCH_SIZE]
        ra = np.radians([target.right_ascension_deg for target in batch])[:, None]
        dec = np.radians([target.declination_deg for target in batch])[:, None]
        hour = grid - ra
        cos_hour, cos_dec, sin_dec = np.cos(hour), np.cos(dec), np.sin(dec)
        east = -np.sin(hour) * cos_dec
        north = sin_dec * cos_lat - cos_dec * cos_hour * sin_lat
        up = sin_dec * sin_lat + cos_dec * cos_hour * cos_lat
        altitude = np.degrees(np.arcsin(np.clip(up, -1.0, 1.0)))
        azimuth = np.degrees(np.arctan2(east, north)) % 360.0
        elevation, terrain = _horizon(azimuth, profile, floor_deg)
        margin = altitude - elevation
        if sectors:
            sector_margins = [
                sector.width_deg * .5
                - np.abs((azimuth - sector.start_deg - sector.width_deg * .5 + 180.0) % 360.0 - 180.0)
                for sector in sectors
            ]
            margin = np.minimum(margin, np.maximum.reduce(sector_margins))
        for index, target in enumerate(batch):
            _check_cancel(cancel)
            visible = margin[index] >= 0.0
            edges = np.flatnonzero(np.diff(visible, prepend=False, append=False))
            windows = []
            for left, end in zip(edges[::2], edges[1::2], strict=True):
                right = end - 1
                start_seconds = _interpolated_edge(offsets, margin[index], left - 1, left)
                end_seconds = _interpolated_edge(offsets, margin[index], right, right + 1)
                if end_seconds - start_seconds < minimum_seconds:
                    continue
                peak_index = left + int(np.argmax(altitude[index, left:end]))
                windows.append(TonightWindow(
                    times[0] + timedelta(seconds=start_seconds),
                    times[0] + timedelta(seconds=end_seconds),
                    times[peak_index],
                    float(altitude[index, peak_index]),
                    HorizonProvenance.FALLBACK_ASTRONOMICAL if not np.all(terrain[index, left:end])
                    else HorizonProvenance.REAL,
                ))
            if windows:
                yield target, windows


def _horizon(
    azimuth: NDArray[np.float64], profile: HorizonProfile | None, floor_deg: float,
) -> tuple[NDArray[np.float64] | float, NDArray[np.bool_]]:
    if profile is None or profile.quality in (
        HorizonQuality.FLAT_FALLBACK, HorizonQuality.UNAVAILABLE, HorizonQuality.ERROR,
    ) or not profile.sample_count:
        return floor_deg, np.zeros(azimuth.shape, dtype=np.bool_)
    position = (azimuth - profile.azimuth_start_deg) % 360.0 / profile.angular_step_deg
    left_floor = np.floor(position)
    left = left_floor.astype(np.intp) % profile.sample_count
    right = (left + 1) % profile.sample_count
    a = profile.horizon_elevation_deg[left]
    b = profile.horizon_elevation_deg[right]
    elevation = a + (b - a) * (position - left_floor)
    terrain = (profile.valid_mask[left] != 0) & (profile.valid_mask[right] != 0) & (elevation > floor_deg)
    return np.where(terrain, elevation, floor_deg), terrain


def _interpolated_edge(
    offsets: NDArray[np.float64], margin: NDArray[np.float64], left: int, right: int,
) -> float:
    if left < 0:
        return float(offsets[0])
    if right >= len(offsets):
        return float(offsets[-1])
    fraction = abs(margin[left]) / (abs(margin[left]) + abs(margin[right]))
    return float(offsets[left] + fraction * (offsets[right] - offsets[left]))
