"""Consulta de cel fix: preselecció espacial i franges confirmades pel pas 22."""

from __future__ import annotations

import math
import threading
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.astronomical_events import EventSearchCancelled
from terralab3d.domain.horizon.models import HorizonProfile
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.visibility.calculations import SIDEREAL_DAY_SECONDS
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import (
    ObjectVisibilityWindows, ObservableObject, TrajectoryVisibilityState,
)
from terralab3d.domain.visibility.sidereal_coverage import (
    AzimuthSector,
    sector_hour_angle_windows,
    swept_equatorial_bounds,
)

_FULL_SKY = (AzimuthSector(0, 360),)
_CROSSING_TOLERANCE_SECONDS = 0.02


@dataclass(frozen=True, slots=True)
class FixedSkyVisibilityRequest:
    observer: ScientificObserver
    observer_generation: int
    start_utc: datetime
    end_utc: datetime
    sectors: tuple[AzimuthSector, ...] = ()
    sample_count: int = 128
    use_terrain_horizon: bool = True

    def __post_init__(self) -> None:
        if self.start_utc.utcoffset() is None or self.end_utc.utcoffset() is None:
            raise ValueError("Visibility interval requires timezone-aware timestamps")
        if self.end_utc.astimezone(timezone.utc) <= self.start_utc.astimezone(timezone.utc):
            raise ValueError("Visibility interval must be positive")
        if not 2 <= self.sample_count <= 4096:
            raise ValueError("Visibility sample_count must be in 2..4096")
        observer = self.observer
        if not (-90 <= observer.latitude_deg <= 90 and math.isfinite(observer.longitude_deg)
                and math.isfinite(observer.elevation_m)):
            raise ValueError("Invalid physical observer")


@dataclass(frozen=True, slots=True)
class FixedSkyVisibilityResult:
    request: FixedSkyVisibilityRequest
    catalog_version: str
    catalog_count: int
    candidate_count: int
    trajectory_count: int
    objects: tuple[ObjectVisibilityWindows, ...]
    has_insufficient_data: bool


class _SiderealSweep:
    def __init__(self, request: FixedSkyVisibilityRequest, time: AstronomicalEngine) -> None:
        self.start = request.start_utc.astimezone(timezone.utc)
        self.end = request.end_utc.astimezone(timezone.utc)
        self._time = time
        self._longitude = request.observer.longitude_deg
        self.start_deg = self._time.local_sidereal_angle_deg(self.start, self._longitude)
        self.swept_deg = self.offset_at(self.end)

    def offset_at(self, instant: datetime) -> float:
        angle = self._time.local_sidereal_angle_deg(instant, self._longitude)
        offset = angle - self.start_deg
        approx = (instant - self.start).total_seconds() * 360 / SIDEREAL_DAY_SECONDS
        # La velocitat aproximada només desambigua els múltiples de 360°.
        return offset + 360 * round((approx - offset) / 360)

    def instant_at(self, offset: float) -> datetime:
        if offset <= 0.0:
            return self.start
        if offset >= self.swept_deg:
            return self.end
        left, right = self.start, self.end
        while (right - left).total_seconds() > _CROSSING_TOLERANCE_SECONDS:
            mid = left + (right - left) / 2
            if self.offset_at(mid) < offset:
                left = mid
            else:
                right = mid
        return left + timedelta(seconds=(right - left).total_seconds() / 2)


class FixedSkyVisibilityQuery:
    def __init__(
        self, sampler: ApparentTrajectorySampler, time: AstronomicalEngine | None = None,
    ) -> None:
        self._sampler = sampler
        self._time = time or AstronomicalEngine()

    def candidates_with_horizon(
        self, catalog: FixedCatalogIndex, request: FixedSkyVisibilityRequest,
    ) -> tuple[tuple[ObservableObject, ...], HorizonProfile | None, float]:
        """Preselecció conservadora i horitzó comú per a consumidors de catàleg."""
        sectors = request.sectors or _FULL_SKY
        sweep = _SiderealSweep(request, self._time)
        profile, floor = self._sampler.visibility_horizon_snapshot(request.observer, request.use_terrain_horizon)
        if sweep.swept_deg >= 360 and any(s.width_deg == 360 for s in sectors):
            return catalog.objects, profile, floor
        return catalog.candidates(swept_equatorial_bounds(
            request.observer.latitude_deg, sweep.start_deg, sweep.swept_deg, floor, sectors,
        )), profile, floor

    def query(
        self,
        catalog: FixedCatalogIndex,
        request: FixedSkyVisibilityRequest,
        *,
        exhaustive: bool = False,
        cancel: threading.Event | None = None,
    ) -> FixedSkyVisibilityResult:
        self._check_cancelled(cancel)
        sectors = request.sectors or _FULL_SKY
        sweep = _SiderealSweep(request, self._time)
        if exhaustive or (sweep.swept_deg >= 360 and any(s.width_deg == 360 for s in sectors)):
            candidates = catalog.objects
        else:
            floor = self._sampler.geometric_visibility_floor_deg(request.observer)
            candidates = catalog.candidates(swept_equatorial_bounds(
                request.observer.latitude_deg, sweep.start_deg, sweep.swept_deg,
                floor, sectors,
            ))

        # El sector és més barat de resoldre que totes les mostres amb terreny.
        # Manté l'ordre del lot i consulta el perfil només una vegada.
        targets: list[ObservableObject] = []
        sectors_by_target: list[tuple[tuple[datetime, datetime], ...]] = []
        for target in candidates:
            self._check_cancelled(cancel)
            ra, dec = target.right_ascension_deg, target.declination_deg
            assert ra is not None and dec is not None  # Validat per l'índex fix.
            hour_angle = sweep.start_deg - ra
            limits = tuple(
                (sweep.instant_at(start - hour_angle), sweep.instant_at(end - hour_angle))
                for start, end in sector_hour_angle_windows(
                    request.observer.latitude_deg, dec, hour_angle,
                    hour_angle + sweep.swept_deg, sectors,
                )
            )
            if limits:
                targets.append(target)
                sectors_by_target.append(limits)

        observations = self._sampler.sample_visibility_windows(
            targets, request.observer, request.observer_generation,
            sweep.start, sweep.end, request.sample_count,
            use_terrain_horizon=request.use_terrain_horizon, cancel=cancel,
        )

        confirmed: list[ObjectVisibilityWindows] = []
        has_insufficient_data = False
        for result, limits in zip(observations, sectors_by_target, strict=True):
            self._check_cancelled(cancel)
            windows = []
            for window in result.windows:
                for sector_start, sector_end in limits:
                    start = max(window.start_utc, sector_start)
                    end = min(window.end_utc, sector_end)
                    if start >= end:
                        continue
                    if window.state is TrajectoryVisibilityState.VISIBLE:
                        windows.append(replace(window, start_utc=start, end_utc=end))
                    elif window.state is TrajectoryVisibilityState.INSUFFICIENT_DATA:
                        has_insufficient_data = True
            if windows:
                confirmed.append(replace(result, windows=tuple(windows)))
        self._check_cancelled(cancel)
        return FixedSkyVisibilityResult(
            request, catalog.version, len(catalog.objects), len(candidates), len(targets),
            tuple(sorted(confirmed, key=lambda row: row.object_id)), has_insufficient_data,
        )

    @staticmethod
    def _check_cancelled(cancel: threading.Event | None) -> None:
        if cancel is not None and cancel.is_set():
            raise EventSearchCancelled()
