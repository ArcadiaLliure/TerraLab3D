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
from terralab3d.application.astronomical_events import AstronomicalEventSearcher
from terralab3d.application.ports.astronomical_events import AstronomicalEventEphemerisPort
from terralab3d.domain.eclipses.temporal import EventSearchCancelled, _check_cancel, _coarse_times
from terralab3d.domain.solar_system.models import ScientificObserver


SOLAR_SOURCE = "https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html"
LUNAR_SOURCE = "https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html"
CATALOG_VERSION = "NASA-GSFC-2001-2100"
_CATALOG_START = datetime(2001, 1, 1, tzinfo=timezone.utc)
_CATALOG_END = datetime(2101, 1, 1, tzinfo=timezone.utc)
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
    horizon_at: Callable[[float], float] | None = None,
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
    if only_visible and (searcher is None or provider is None):
        raise RuntimeError("Calen nuclis SPICE per aplicar el filtre de visibilitat local.")

    entries = [
        item for item in eclipse_catalog()
        if start <= item.maximum_ut1 < end and kind in ("all", item.kind)
        and classification in ("all", item.classification)
    ]
    rows = [item.to_row() for item in entries]
    if searcher is None or provider is None:
        return rows

    offset = data.get("offset", 0)
    limit = data.get("limit", 8)
    if type(offset) is not int or type(limit) is not int or offset < 0 or limit < 1:
        raise ValueError("Pàgina d'eclipsis no vàlida.")
    visible_rows = []
    for index, (entry, row) in enumerate(zip(entries, rows, strict=True)):
        _check_cancel(cancel)
        if only_visible and len(visible_rows) >= offset + limit + 1:
            # Una fila extra és suficient per indicar que hi ha una pàgina següent.
            break
        if not only_visible and not offset <= index < offset + limit:
            continue
        try:
            row.update(_local_details(searcher, provider, entry, observer, generation, cancel, horizon_at))
        except EventSearchCancelled:
            raise
        except RuntimeError as error:
            if only_visible:
                raise RuntimeError("No s'ha pogut verificar la visibilitat local amb els nuclis SPICE.") from error
            # Una falta de cobertura local no elimina un eclipsi del catàleg mundial.
            row["visibilityBasis"] = "unavailable"
        if row.get("visible") is True:
            visible_rows.append(row)
    return visible_rows if only_visible else rows


def _local_details(
    searcher: AstronomicalEventSearcher,
    provider: AstronomicalEventEphemerisPort,
    entry: EclipseCatalogEntry,
    observer: ScientificObserver,
    generation: int,
    cancel: threading.Event,
    horizon_at: Callable[[float], float] | None,
) -> dict:
    search = searcher.search_solar if entry.kind == "solar" else searcher.search_lunar
    margin = timedelta(hours=5)
    event = search(
        "eclipse-directory", observer, generation, entry.maximum_ut1 - margin,
        entry.maximum_ut1 + margin, coarse_step_seconds=300, cancel=cancel,
    )
    visible = event.event_exists and event.locally_visible
    details = {
        "visible": visible,
        "visibilityBasis": "terrain-sampled" if horizon_at is not None else "geometric",
    }
    topocentric = event.greatest_utc
    if not event.event_exists or topocentric is None:
        return details
    if visible and horizon_at is not None:
        dates = [c.instant_utc for c in event.contacts]
        steps = _coarse_times(dates[0].timestamp(), dates[-1].timestamp(), 300) if len(dates) >= 2 else []
        samples = [topocentric, *dates, *(datetime.fromtimestamp(t, timezone.utc) for t in steps)]
        target = "sun" if entry.kind == "solar" else "moon"
        visible = False
        for at in samples:
            _check_cancel(cancel)
            sample = provider.event_ephemeris(at, observer, (target,), include_body_orientation=False)
            body = sample.body(target)
            if body is None:
                raise RuntimeError(f"No hi ha efemèride disponible per a {target} en l'instant {at}.")
            east, _, north = body.direction_enu
            if body.altitude_deg + body.angular_radius_deg >= horizon_at(math.degrees(math.atan2(east, north)) % 360):
                visible = True
                break
        details["visible"] = visible
    if event.locally_visible:
        at = topocentric.isoformat()
        details.update({
            "utc": at,
            "localUtc": at,
            "localClassification": event.classification,
            "resolutionSeconds": event.temporal_tolerance_seconds,
            "contacts": [{"name": c.name, "utc": c.instant_utc.isoformat()} for c in event.contacts],
        })
    return details
