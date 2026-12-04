"""Primera vertical de recomanacions NGC/IC per la nit simulada."""

from __future__ import annotations

import math
import threading
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING

from terralab3d.application.astronomical_events import EventSearchCancelled
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery, FixedSkyVisibilityRequest
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.sidereal_coverage import AzimuthSector
if TYPE_CHECKING:
    from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcSearchItem

SECTORS: dict[str, AzimuthSector] = {
    key: AzimuthSector((index * 45 - 22.5) % 360, (index * 45 + 22.5) % 360)
    for index, key in enumerate(("N", "NE", "E", "SE", "S", "SO", "O", "NO"))
}
_SUN_LIMIT_DEG = -18.0
_MAX_MAGNITUDE_V = 10.5
_NIGHT_STEP = timedelta(minutes=10)
_MIN_WINDOW = timedelta(minutes=10)
_TOP_COUNT = 5


def _utc(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def astronomical_night(
    engine: AstronomicalEngine, instant: datetime, observer: ScientificObserver,
) -> tuple[datetime, datetime] | None:
    """Troba la nit actual o la següent, amb el model solar aproximat existent."""
    utc = instant.astimezone(timezone.utc)
    solar_offset = timedelta(hours=observer.longitude_deg / 15)
    noon = (utc + solar_offset).replace(hour=12, minute=0, second=0, microsecond=0) - solar_offset
    if noon > utc:
        noon -= timedelta(days=1)

    def is_dark(at: datetime) -> bool:
        hour = (at - at.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds() / 3600
        return engine.fast_sun_altitude_for_day(
            at, observer.latitude_deg, observer.longitude_deg, hour,
        ) <= _SUN_LIMIT_DEG

    def crossing(left: datetime, right: datetime, before: bool) -> datetime:
        while right - left > timedelta(seconds=1):
            middle = left + (right - left) / 2
            if is_dark(middle) == before:
                left = middle
            else:
                right = middle
        return right

    for day in range(2):
        left = noon + timedelta(days=day)
        finish = left + timedelta(days=1)
        was_dark = is_dark(left)
        start = left if was_dark else None
        while left < finish:
            right = min(left + _NIGHT_STEP, finish)
            dark = is_dark(right)
            if dark != was_dark:
                boundary = crossing(left, right, was_dark)
                if dark:
                    start = boundary
                elif start is not None and boundary > utc:
                    return start, boundary
                else:
                    start = None
            left, was_dark = right, dark
        if start is not None and finish > utc:
            return start, finish
    return None


class TonightRecommendations:
    def __init__(
        self,
        catalog_snapshot: Callable[[], tuple[FixedCatalogIndex, tuple[NgcSearchItem, ...]]],
        visibility: FixedSkyVisibilityQuery,
        time: AstronomicalEngine,
    ) -> None:
        self._catalog_snapshot = catalog_snapshot
        self._visibility = visibility
        self._time = time
        self._positions = ObservablePositionService(None, time)
        self._lock = threading.Lock()
        self._cached: tuple[FixedCatalogIndex, dict[str, NgcSearchItem]] | None = None

    def _candidates(self) -> tuple[FixedCatalogIndex, dict[str, NgcSearchItem]]:
        full, rows = self._catalog_snapshot()
        with self._lock:
            if self._cached is None or self._cached[0].version != full.version:
                details = {
                    row.name: row for row in rows
                    if row.messier_nr or (row.kind.value != "other" and row.v_magnitude is not None
                                          and math.isfinite(row.v_magnitude)
                                          and row.v_magnitude <= _MAX_MAGNITUDE_V)
                }
                subset = FixedCatalogIndex(
                    (target for target in full.objects if target.object_id in details),
                    version=full.version,
                )
                self._cached = subset, details
            return self._cached

    def recommend(
        self,
        observer: ScientificObserver,
        observer_generation: int,
        simulated_at: datetime,
        sector: str,
        *,
        use_terrain: bool,
        cancel: threading.Event,
    ) -> dict:
        if sector != "all" and sector not in SECTORS:
            raise ValueError("Sector d'azimut no admès")
        night = astronomical_night(self._time, simulated_at, observer)
        context = {
            "latitudeDeg": observer.latitude_deg, "longitudeDeg": observer.longitude_deg,
            "elevationM": observer.elevation_m, "referenceUtc": _utc(simulated_at),
        }
        if night is None:
            return {"status": "no_night", "observer": context, "objects": []}
        catalog, details = self._candidates()
        start, end = night
        request = FixedSkyVisibilityRequest(
            observer, observer_generation, start, end,
            () if sector == "all" else (SECTORS[sector],),
            sample_count=32, use_terrain_horizon=use_terrain,
        )
        result = self._visibility.query(catalog, request, cancel=cancel)
        targets = {target.object_id: target for target in catalog.objects}
        ranked = []
        for row in result.objects:
            if cancel.is_set():
                raise EventSearchCancelled()
            # Les franges són del motor compartit; aquí es tria quina recomanar.
            windows = [window for window in row.windows if window.end_utc - window.start_utc >= _MIN_WINDOW]
            if not windows:
                continue
            target, metadata = targets[row.object_id], details[row.object_id]
            magnitude = metadata.v_magnitude
            if magnitude is not None and not math.isfinite(magnitude):
                magnitude = None
            for window in windows:
                length = window.end_utc - window.start_utc
                probes = [window.start_utc + length * (index / 8) for index in range(9)]
                peak = max(
                    (self._positions.position_at(target, at, observer) for at in probes),
                    key=lambda position: position.altitude_deg,
                )
                useful_minutes = length.total_seconds() / 60
                height = max(0.0, min(1.0, peak.altitude_deg / 90))
                duration = min(1.0, useful_minutes / 120)
                brightness = 0.0 if magnitude is None else max(0.0, min(1.0, (12 - magnitude) / 10))
                score = round(100 * (0.50 * height + 0.30 * duration + 0.20 * brightness))
                ranked.append((
                    -score, -useful_minutes, row.object_id, window.start_utc, {
                        "id": row.object_id,
                        "name": target.display_name if not metadata.messier_nr else f"M{metadata.messier_nr} · {target.display_name}",
                        "kind": metadata.kind.value, "magnitudeV": magnitude,
                        "majorAxisArcmin": metadata.major_axis_arcmin,
                        "startUtc": _utc(window.start_utc), "endUtc": _utc(window.end_utc),
                        "peakUtc": _utc(peak.instant_utc), "peakAltitudeDeg": round(peak.altitude_deg, 1),
                        "score": score, "raDeg": target.right_ascension_deg, "decDeg": target.declination_deg,
                        "horizon": window.horizon_provenance.value,
                    },
                ))
        objects = {}
        for *_, card in sorted(ranked, key=lambda row: row[:-1]):
            objects.setdefault(card["id"], card)
            if len(objects) == _TOP_COUNT:
                break
        return {
            "status": "ok", "observer": context, "nightStartUtc": _utc(start),
            "nightEndUtc": _utc(end), "objects": list(objects.values()),
            "hasInsufficientData": result.has_insufficient_data,
        }
