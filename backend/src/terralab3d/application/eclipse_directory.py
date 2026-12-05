"""Llistat mundial d'eclipsis NASA, amb circumstàncies locals del pas 9."""

from __future__ import annotations

import math
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import cache
from typing import Literal

from terralab3d.application._nasa_eclipse_catalog import LUNAR_RECORDS, SOLAR_RECORDS
from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.astronomical_events import AstronomicalEventSearcher
from terralab3d.application.ports.astronomical_events import AstronomicalEventEphemerisPort
from terralab3d.domain.eclipses.calculations import disc_overlap, lunar_eclipse_state, solar_eclipse_state
from terralab3d.domain.eclipses.temporal import EventSearchCancelled, _check_cancel, _coarse_times
from terralab3d.domain.eclipses.visibility import solar_overlap_points
from terralab3d.domain.horizon.calculations import geometric_horizon_elevation_deg
from terralab3d.domain.solar_system.models import ScientificObserver


SOLAR_SOURCE = "https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html"
LUNAR_SOURCE = "https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html"
CATALOG_VERSION = "NASA-GSFC-2001-2100"
_CATALOG_START = datetime(2001, 1, 1, tzinfo=timezone.utc)
_CATALOG_END = datetime(2101, 1, 1, tzinfo=timezone.utc)
_SEARCH_MARGIN = timedelta(hours=5)
_VISIBILITY_STEP_SECONDS = 30.0
_CLASS = {"A": "annular", "H": "hybrid", "N": "penumbral", "P": "partial", "T": "total"}


@dataclass(frozen=True, slots=True)
class EclipseCatalogEntry:
    number: str
    kind: Literal["solar", "lunar"]
    maximum_ut1: datetime
    classification: str
    magnitude: float

    def to_row(self) -> dict:
        # El catàleg publica TD i ΔT; TD−ΔT és UT1. Aquest instant
        # s'envia com una aproximació UTC, no com una mesura exacta.
        at = self.maximum_ut1.isoformat()
        return {
            "id": f"nasa:{self.kind}:{self.number}",
            "kind": f"eclipse-{self.kind}",
            "utc": at,
            "globalUtc": at,
            "globalTimeScale": "UT1-approx-UTC",
            "classification": self.classification,
            "actors": ("sun", "moon"),
            "value": self.magnitude,
            "unit": None,
            "magnitudeScope": "global",
            "resolutionSeconds": 60,
            "source": SOLAR_SOURCE if self.kind == "solar" else LUNAR_SOURCE,
        }


@cache
def eclipse_catalog() -> tuple[EclipseCatalogEntry, ...]:
    entries = []
    kinds: tuple[tuple[Literal["solar", "lunar"], str], ...] = (
        ("solar", SOLAR_RECORDS),
        ("lunar", LUNAR_RECORDS),
    )
    for kind, raw in kinds:
        for line in raw.splitlines():
            number, td, delta_t, label, magnitude = line.split()
            maximum = datetime.fromisoformat(td).replace(tzinfo=timezone.utc) - timedelta(seconds=int(delta_t))
            entries.append(EclipseCatalogEntry(number, kind, maximum, _CLASS[label], float(magnitude)))
    return tuple(sorted(entries, key=lambda event: event.maximum_ut1))


def list_eclipses(
    searcher: AstronomicalEventSearcher | None,
    provider: AstronomicalEventEphemerisPort | None,
    data: Mapping[str, object],
    start: datetime,
    end: datetime,
    observer: ScientificObserver,
    generation: int,
    cancel: threading.Event,
    horizon_at: VisibilityHorizon | Callable[[float], float] | None = None,
) -> list[dict]:
    """Filtra per màxim mundial; només refina la pàgina si no es filtra per visibilitat."""
    _check_cancel(cancel)
    kind = data.get("kind", "all")
    if kind not in ("all", "solar", "lunar"):
        raise ValueError("Tipus d'eclipsi no admès.")
    classification = data.get("classification", "all")
    if classification not in ("all", *_CLASS.values()):
        raise ValueError("Classificació d'eclipsi no admesa.")
    if not _CATALOG_START <= start < end <= _CATALOG_END:
        raise ValueError("El catàleg mundial cobreix els anys 2001–2100.")
    only_visible = data.get("visibleOnly") is True
    include_terrain_hidden = data.get("includeTerrainHiddenTotal") is True
    if only_visible and (searcher is None or provider is None):
        raise RuntimeError("Calen nuclis SPICE per aplicar el filtre de visibilitat local.")

    catalog_start = start - _SEARCH_MARGIN if only_visible else start
    catalog_end = end + _SEARCH_MARGIN if only_visible else end
    entries = [
        item for item in eclipse_catalog()
        if catalog_start <= item.maximum_ut1 < catalog_end and kind in ("all", item.kind)
        and (only_visible or classification in ("all", item.classification))
    ]
    rows = [item.to_row() for item in entries]
    if searcher is None or provider is None:
        return rows

    offset = data.get("offset", 0)
    limit = data.get("limit", 8)
    if type(offset) is not int or type(limit) is not int or offset < 0 or limit < 1:
        raise ValueError("Pàgina d'eclipsis no vàlida.")
    local_rows = []
    for index, (entry, row) in enumerate(zip(entries, rows, strict=True)):
        _check_cancel(cancel)
        if only_visible and len(local_rows) >= offset + limit + 1:
            # Una fila extra és suficient per indicar que hi ha una pàgina següent.
            break
        if not only_visible and not offset <= index < offset + limit:
            continue
        try:
            row.update(_local_details(
                searcher, provider, entry, observer, generation, cancel, horizon_at,
                (start, end) if only_visible else None,
            ))
        except EventSearchCancelled:
            raise
        except RuntimeError as error:
            if only_visible:
                raise RuntimeError("No s'ha pogut verificar la visibilitat local amb els nuclis SPICE.") from error
            # Una falta de cobertura local no elimina un eclipsi del catàleg mundial.
            row["visibilityBasis"] = "unavailable"
        shown_locally = row.get("visible") is True or (
            include_terrain_hidden and row.get("localVisibility") == "terrain-occluded-total"
        )
        if shown_locally and classification in ("all", row.get("localClassification")):
            local_rows.append(row)
    return local_rows if only_visible else rows


def _local_details(
    searcher: AstronomicalEventSearcher,
    provider: AstronomicalEventEphemerisPort,
    entry: EclipseCatalogEntry,
    observer: ScientificObserver,
    generation: int,
    cancel: threading.Event,
    horizon_at: VisibilityHorizon | Callable[[float], float] | None,
    interval: tuple[datetime, datetime] | None,
) -> dict:
    search = searcher.search_solar if entry.kind == "solar" else searcher.search_lunar
    event = search(
        "eclipse-directory", observer, generation, entry.maximum_ut1 - _SEARCH_MARGIN,
        entry.maximum_ut1 + _SEARCH_MARGIN, coarse_step_seconds=300, cancel=cancel,
    )
    topocentric = event.greatest_utc
    if not event.event_exists or topocentric is None:
        return {"visible": False, "localVisibility": "not-local"}
    dates = {c.name: c.instant_utc.timestamp() for c in event.contacts}
    greatest = topocentric.timestamp()
    low, high = (("C1", "C4") if entry.kind == "solar" else ("P1", "P4"))
    if low not in dates or high not in dates:
        return {"localClassification": event.classification, "visibilityBasis": "unavailable",
                "localVisibility": "unavailable"}
    start, end = dates[low], dates[high]
    if interval is not None:
        start = max(start, interval[0].timestamp())
        end = min(end, interval[1].timestamp() - 0.000001)
    if start >= end:
        return {"visible": False, "localVisibility": "outside-range"}
    horizon = horizon_at
    if horizon is None:
        horizon = VisibilityHorizon(None, geometric_horizon_elevation_deg(observer.elevation_m))
    solar = entry.kind == "solar"
    missing_sector = False
    totality_blocked_by_terrain = False
    totality_unverified = False
    inner_begin, inner_end = ("C2", "C3") if entry.kind == "solar" else ("U2", "U3")

    @cache
    def visibility_at(timestamp: float) -> str | None:
        nonlocal missing_sector, totality_blocked_by_terrain, totality_unverified
        _check_cancel(cancel)
        at = datetime.fromtimestamp(timestamp, timezone.utc)
        target = "sun" if solar else "moon"
        sample = provider.event_ephemeris(
            at, observer, ("sun", "moon") if solar else ("moon",), include_body_orientation=False,
        )
        body, moon = sample.body(target), sample.body("moon")
        if body is None or moon is None:
            raise RuntimeError(f"No hi ha efemèride disponible per a l'eclipsi en l'instant {at}.")
        if solar:
            points = solar_overlap_points(body, moon)
        else:
            east, _, north = moon.direction_enu
            points = ((math.degrees(math.atan2(east, north)) % 360, moon.altitude_deg + moon.angular_radius_deg),)
        during_totality = (
            event.classification == "total" and start <= timestamp <= end
            and dates.get(inner_begin, math.inf) < timestamp < dates.get(inner_end, -math.inf)
        )
        best = None
        for azimuth, altitude in points:
            if isinstance(horizon, VisibilityHorizon):
                reading = horizon.read(azimuth)
                if altitude >= horizon.geometric_elevation_deg:
                    if during_totality and reading.terrain_covered and altitude < reading.elevation_deg:
                        totality_blocked_by_terrain = True
                    if horizon.require_terrain and not reading.terrain_covered:
                        missing_sector = True
                        totality_unverified |= during_totality
                basis = horizon.simultaneous_basis(((azimuth, altitude),))
            else:
                basis = "terrain-sampled" if altitude > horizon(azimuth) else None
            if basis == "terrain-sampled":
                return basis
            best = basis or best
        return best

    cuts = sorted({start, end, *(t for t in dates.values() if start < t < end)})
    samples = sorted({
        *cuts, *([greatest] if start < greatest < end else []),
        *(t for first, last in zip(cuts, cuts[1:])
          for t in (*_coarse_times(first, last, _VISIBILITY_STEP_SECONDS), (first + last) / 2)),
    })
    spans = _visible_spans(samples, visibility_at, event.temporal_tolerance_seconds)

    def contact_visible(name: str, t: float) -> bool:
        # L'arrel refinada pot quedar unes dècimes fora del solapament exacte.
        # Mostregem just a dins del contacte extern per trobar el punt afectat.
        if entry.kind == "solar" and name in (low, high):
            inset = 2 * event.temporal_tolerance_seconds
            t += min(inset, (dates[high] - dates[low]) / 2) * (1 if name == low else -1)
        return visibility_at(t) is not None

    details: dict = {
        "localUtc": topocentric.isoformat(),
        "localClassification": event.classification,
        "resolutionSeconds": event.temporal_tolerance_seconds,
        "contacts": [{"name": c.name, "utc": c.instant_utc.isoformat(),
                      "visible": contact_visible(c.name, c.instant_utc.timestamp())} for c in event.contacts],
    }
    details.update(_maximum_details(
        provider, observer, topocentric, solar, event.classification,
        dates[high] - dates[low],
        dates[inner_end] - dates[inner_begin]
        if event.classification == "total" and inner_begin in dates and inner_end in dates else None,
        cancel,
    ))

    def phase_spans(first: str, last: str) -> list[tuple[float, float]]:
        if first not in dates or last not in dates:
            return []
        return [
            (max(lo, dates[first]), min(hi, dates[last])) for lo, hi in spans
            if max(lo, dates[first]) < min(hi, dates[last])
        ]

    if entry.kind == "solar":
        strongest = phase_spans("C2", "C3")
        visible_class = event.classification if strongest else "partial"
    else:
        strongest = phase_spans("U2", "U3")
        visible_class = "total"
        if not strongest:
            strongest = phase_spans("U1", "U4")
            visible_class = "partial" if strongest else "penumbral"
    totality_hidden = (
        event.classification == "total" and (not spans or visible_class != "total")
        and totality_blocked_by_terrain and not totality_unverified
    )
    if not spans:
        if missing_sector:
            return {**details, "visibilityBasis": "unavailable", "localVisibility": "unavailable"}
        if totality_hidden:
            return {**details, "visible": False, "localVisibility": "terrain-occluded-total",
                    "visibilityBasis": "terrain-sampled", "localEndsUtc": _iso(dates[inner_end])}
        return {**details, "visible": False, "localVisibility": "below-horizon"}
    navigation = min(
        (max(lo, min(greatest, hi)) for lo, hi in strongest or spans),
        key=lambda t: abs(t - greatest),
    )
    return {
        **details,
        "visible": True,
        "localVisibility": "visible",
        "visibilityBasis": visibility_at(navigation),
        "utc": _iso(navigation),
        "navigationUtc": _iso(navigation),
        "visibleClassification": visible_class,
        "totalityTerrainOccluded": totality_hidden,
        "visibleSpans": [{"startUtc": _iso(lo), "endUtc": _iso(hi)} for lo, hi in spans],
    }


def _maximum_details(
    provider: AstronomicalEventEphemerisPort,
    observer: ScientificObserver,
    instant: datetime,
    solar: bool,
    classification: str,
    duration_seconds: float,
    totality_seconds: float | None,
    cancel: threading.Event,
) -> dict:
    """Dades geomètriques al màxim local, independents del relleu i de la consulta."""
    _check_cancel(cancel)
    result: dict = {"eclipseDurationSeconds": round(duration_seconds)}
    if totality_seconds is not None:
        result["eclipseTotalitySeconds"] = round(totality_seconds)
    sample = provider.event_ephemeris(
        instant, observer, ("sun", "moon") if solar else ("moon",),
        include_body_orientation=False, include_lunar_shadow_geometry=not solar,
    )
    moon = sample.body("moon")
    if moon is None:
        return result
    if solar:
        sun = sample.body("sun")
        if sun is None:
            return result
        state = solar_eclipse_state(sun, moon, quality=sample.quality)
        result["eclipseAppearance"] = {
            "occluderRadiusRatio": state.moon_to_sun_radius_ratio,
            "centerOffsetRatio": state.center_separation_deg / state.sun_angular_radius_deg,
            "positionAngleDeg": state.moon_position_angle_deg,
            "sunAltitudeDeg": sun.altitude_deg,
        }
        fraction = state.obscuration
    else:
        lunar = lunar_eclipse_state(sample)
        penumbral = classification == "penumbral"
        radius = lunar.penumbra_radius_km if penumbral else lunar.umbra_radius_km
        if radius <= 0 or lunar.moon_radius_km <= 0:
            return result
        result["eclipseAppearance"] = {
            "occluderRadiusRatio": radius / lunar.moon_radius_km,
            "centerOffsetRatio": lunar.shadow_offset_moon_radii,
            "positionAngleDeg": lunar.shadow_offset_position_angle_deg,
        }
        fraction = disc_overlap(lunar.shadow_axis_offset_km, radius, lunar.moon_radius_km).background_area_fraction
    result["eclipseObscuration"] = 1.0 if classification == "total" else fraction
    return result


def _visible_spans(
    samples: list[float], visibility_at: Callable[[float], str | None], tolerance: float,
) -> list[tuple[float, float]]:
    """Refina els canvis mostrejats i conserva l'extrem del costat visible."""
    spans = []
    previous_visible = visibility_at(samples[0]) is not None
    opened = samples[0] if previous_visible else None
    for previous, following in zip(samples, samples[1:]):
        visible = visibility_at(following) is not None
        if visible != previous_visible:
            lo, hi = previous, following
            while hi - lo > tolerance:
                mid = (lo + hi) / 2
                if (visibility_at(mid) is not None) == previous_visible:
                    lo = mid
                else:
                    hi = mid
            if visible:
                opened = hi
            elif opened is not None:
                if lo > opened:
                    spans.append((opened, lo))
                opened = None
        previous_visible = visible
    if opened is not None and samples[-1] > opened:
        spans.append((opened, samples[-1]))
    return spans


def _iso(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat()
