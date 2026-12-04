"""Consultes d'efemèrides acotades: geometria i temps, no presentació."""
from __future__ import annotations

import math
import threading
from collections import OrderedDict
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Protocol

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.application.astronomical_events import AstronomicalEventSearcher
from terralab3d.application.ports.astronomical_events import AstronomicalEventEphemerisPort
from terralab3d.domain.eclipses.calculations import angular_separation_deg
from terralab3d.domain.eclipses.models import ApparentEventBody, Vector3
from terralab3d.domain.eclipses.temporal import (
    _check_cancel, _coarse_times, angular_crossings, sampled_extrema,
)
from terralab3d.domain.solar_system.models import ScientificObserver

from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject

BODIES = ("sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto")
INNER = ("mercury", "venus")
OUTER = BODIES[4:]
TOLERANCE_SECONDS = 1.0
PAIR_TYPES = {"minimum", "conjunction", "occultation"}


class EventEphemeris(AstronomicalEventEphemerisPort, Protocol):
    def geocentric_event_vectors(self, utc: datetime, body_ids: tuple[str, ...]) -> dict[str, Vector3]: ...


def utc(timestamp: float) -> datetime:
    return datetime.fromtimestamp(timestamp, timezone.utc)


def longitude(vector: Vector3) -> float:
    return math.degrees(math.atan2(vector[1], vector[0]))


def instant(value: object) -> datetime:
    d = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if d.utcoffset() is None:
        raise ValueError("Cal indicar hores amb zona horària.")
    return d.astimezone(timezone.utc)


def row(kind: str, t: float, bodies: tuple[str, ...], value: float | None = None, unit: str | None = None) -> dict:
    return {
        "kind": kind, "utc": utc(t).isoformat(), "actors": bodies,
        "value": value, "unit": unit, "resolutionSeconds": TOLERANCE_SECONDS,
    }


def event_contact(body: ApparentEventBody) -> tuple[float, float]:
    east, _, north = body.direction_enu
    return math.degrees(math.atan2(east, north)) % 360, body.altitude_deg + body.angular_radius_deg


class EphemerisEvents:
    def __init__(self, provider: EventEphemeris) -> None:
        self.provider = provider
        self.positions = ObservablePositionService(provider)
        self.eclipse_search = AstronomicalEventSearcher(provider)
        self._body_cache: OrderedDict[tuple[str, datetime, datetime, str], list[dict]] = OrderedDict()
        self._cache_lock = threading.Lock()
        self.body_cache_hits = 0

    def query(
        self, data: dict, observer: ScientificObserver, generation: int, cancel: threading.Event,
        horizon_at: Callable[[float], float] | None = None,
        *, visibility: VisibilityHorizon | None = None,
    ) -> dict:
        start, end = instant(data["startUtc"]), instant(data["endUtc"])
        mode = data["mode"]
        if mode not in ("pair", "body", "eclipse", "preview"):
            raise ValueError("Tipus de consulta no admès.")
        limit = {"pair": 93, "body": 366, "eclipse": 366, "preview": 1}[mode]
        if not timedelta(0) < end - start <= timedelta(days=limit):
            raise ValueError(f"L'interval ha de ser positiu i de com a màxim {limit} dies.")
        offset = data.get("offset", 0)
        if type(offset) is not int or not 0 <= offset <= 1000:
            raise ValueError("Pàgina no vàlida.")
        version = self.provider.kernel_generation
        _check_cancel(cancel)
        if mode == "preview":
            frames = self.preview(data, start, end, observer, cancel)
            _check_cancel(cancel)
            if self.provider.kernel_generation != version:
                raise RuntimeError("Els nuclis han canviat durant la consulta.")
            return {"rows": [], "frames": frames, "kernelGeneration": version}
        if mode == "pair":
            events = self.pair(data, start, end, observer, cancel, visibility)
            reference = "topocentric"
        elif mode == "body":
            body = data.get("body")
            if body not in (*INNER, *OUTER, "moon"):
                raise ValueError("Aquest cos no té fites pròpies implementades.")
            events = self.cached_body(body, start, end, version, cancel)
            reference = "geocentric-ecliptic-j2000"
        else:
            events = self.eclipses(data, start, end, observer, generation, cancel, horizon_at)
            reference = "eclipse-step-9"
        _check_cancel(cancel)
        if self.provider.kernel_generation != version:
            raise RuntimeError("Els nuclis han canviat durant la consulta.")
        events.sort(key=lambda event: (event["utc"], event["kind"], event["actors"]))
        page = events[offset : offset + 8]
        return {
            "rows": page, "nextOffset": offset + 8 if offset + 8 < len(events) else None,
            "kernelGeneration": version, "reference": reference,
        }

    def cached_body(self, body, start, end, version, cancel):
        key = (body, start, end, version)
        with self._cache_lock:
            existing = self._body_cache.get(key)
            if existing is not None:
                self._body_cache.move_to_end(key)
                self.body_cache_hits += 1
                return list(existing)
        result = self.body(body, start, end, cancel)
        _check_cancel(cancel)
        if self.provider.kernel_generation == version:
            with self._cache_lock:
                self._body_cache[key] = list(result)
                self._body_cache.move_to_end(key)
                if len(self._body_cache) > 24:
                    self._body_cache.popitem(last=False)
        return result

    def pair(self, data, start, end, observer, cancel, visibility: VisibilityHorizon | None = None):
        body_a, body_b = data.get("bodyA"), data.get("bodyB")
        fixed = data.get("fixed")
        if body_a not in BODIES or (fixed is None and (body_b not in BODIES or body_a == body_b)):
            raise ValueError("Escull dos actors diferents i almenys un cos dinàmic.")
        bodies = (body_a, body_b) if fixed is None else (body_a,)
        static = None
        fixed_observable = None
        if fixed is not None:
            ra, dec = float(fixed["raDeg"]), float(fixed["decDeg"])
            ref = fixed["id"]
            if not (0 <= ra < 360 and -90 <= dec <= 90 and isinstance(ref, str) and 1 <= len(ref) <= 100):
                raise ValueError("Coordenades o identificador de l'actor fix no vàlids.")
            r, d = math.radians(ra), math.radians(dec)
            static = (math.cos(d) * math.cos(r), math.cos(d) * math.sin(r), math.sin(d))
            fixed_observable = ObservableObject(
                ref, ObservableFamily.COORDINATE, ref, right_ascension_deg=ra, declination_deg=dec,
            )
        actors = (body_a, body_b if static is None else ref)
        type_filter = data.get("kind", "all")
        if type_filter not in (*PAIR_TYPES, "all"):
            raise ValueError("Tipus d'efemèride no admès.")
        threshold = float(data.get("thresholdDeg", 3.0))
        if not 0 < threshold <= 30:
            raise ValueError("El llindar ha d'estar entre 0° i 30°.")

        @lru_cache(maxsize=4096)
        def angles(t):
            _check_cancel(cancel)
            sample = self.provider.event_ephemeris(utc(t), observer, bodies, include_body_orientation=False)
            first, last = sample.bodies[0], sample.bodies[-1]
            other = last.direction_icrf if static is None else static
            radius = first.angular_radius_deg + (last.angular_radius_deg if static is None else 0)
            return angular_separation_deg(first.direction_icrf, other), radius, first, last

        # Halo de mostreig: conserva mínims a les vores sense inventar mínims
        # als extrems de la finestra. Si falta cobertura, es retorna un error.
        step = 3600.0 if "moon" in bodies else 10800.0
        lo, hi = start.timestamp(), end.timestamp()
        times = _coarse_times(lo - step, hi + step, step)
        result = []
        for t in sampled_extrema(lambda t: angles(t)[0], times, TOLERANCE_SECONDS, cancel):
            if not lo <= t < hi:
                continue
            separation, radius, first, last = angles(t)
            kind = "occultation" if separation <= radius else "conjunction" if separation <= threshold else "minimum"
            if type_filter == "minimum" or type_filter in ("all", kind):
                event = row("minimum" if type_filter == "minimum" else kind, t, actors, separation, "deg")
                if visibility is not None:
                    if fixed_observable is None:
                        other = event_contact(last)
                    else:
                        apparent = self.positions.position_at(fixed_observable, utc(t), observer)
                        other = (apparent.azimuth_deg, apparent.altitude_deg)
                    basis = visibility.simultaneous_basis((event_contact(first), other))
                    if basis is None:
                        continue
                    event.update(visible=True, visibilityBasis=basis)
                result.append(event)
        return result

    def body(self, body, start, end, cancel):
        before, after = start.timestamp(), end.timestamp()
        step = 6 * 3600.0
        times = _coarse_times(before - step, after + step, step)

        @lru_cache(maxsize=4096)
        def vectors(t):
            _check_cancel(cancel)
            v = self.provider.geocentric_event_vectors(utc(t), (body, "sun"))
            return v[body], v["sun"]

        def difference(t):
            a, b = vectors(t)
            return (longitude(a) - longitude(b)) % 360

        def elongation(t):
            return angular_separation_deg(*vectors(t))

        result = []
        if body in INNER:
            for t in sampled_extrema(lambda t: -elongation(t), times, TOLERANCE_SECONDS, cancel):
                kind = "elongation-east" if difference(t) < 180 else "elongation-west"
                result.append(row(kind, t, (body, "sun"), elongation(t), "deg"))
        else:
            targets = ((180, "opposition"),) if body != "moon" else (
                (0, "new-moon"), (90, "first-quarter"), (180, "full-moon"), (270, "last-quarter"),
            )
            for target, kind in targets:
                for t in angular_crossings(difference, times, target, TOLERANCE_SECONDS, cancel):
                    # El valor d'aquestes fites és la diferència de longitud
                    # eclíptica, no la separació esfèrica Sol–cos.
                    result.append(row(kind, t, (body,), target, "deg"))
        if body == "moon":
            def distance(t):
                return math.hypot(*vectors(t)[0])

            for sign, kind in ((1, "perigee"), (-1, "apogee")):
                for t in sampled_extrema(lambda t: sign * distance(t), times, TOLERANCE_SECONDS, cancel):
                    result.append(row(kind, t, (body,), distance(t), "km"))
        return [event for event in result if start <= instant(event["utc"]) < end]

    def eclipses(self, data, start, end, observer, generation, cancel, horizon_at):
        selected = data.get("kind", "all")
        if selected not in ("all", "solar", "lunar"):
            raise ValueError("Tipus d'eclipsi no admès.")
        phases = self.body("moon", start - timedelta(days=1), end + timedelta(days=1), cancel)
        result = []
        for phase in phases:
            kind = {"new-moon": "solar", "full-moon": "lunar"}.get(phase["kind"])
            if not kind or selected not in ("all", kind):
                continue
            date = instant(phase["utc"])
            search = self.eclipse_search.search_solar if kind == "solar" else self.eclipse_search.search_lunar
            event = search(
                "eclipse-list", observer, generation, date - timedelta(hours=12),
                date + timedelta(hours=12), coarse_step_seconds=300, cancel=cancel,
            )
            t = event.greatest_utc
            if not event.event_exists or not start <= t < end:
                continue
            visible = event.locally_visible
            if visible and horizon_at is not None:
                # Geometria del pas 9; el DEM només comprova el limbe superior.
                visible = False
                body_id = "sun" if kind == "solar" else "moon"
                contact_dates = [contact.instant_utc for contact in event.contacts]
                times = (
                    _coarse_times(contact_dates[0].timestamp(), contact_dates[-1].timestamp(), 300)
                    if len(contact_dates) >= 2 else []
                )
                for at in [t, *contact_dates, *(utc(value) for value in times)]:
                    _check_cancel(cancel)
                    ephemeris = self.provider.event_ephemeris(at, observer, (body_id,), include_body_orientation=False)
                    body = ephemeris.bodies[0]
                    east, _, north = body.direction_enu
                    az = math.degrees(math.atan2(east, north)) % 360
                    if body.altitude_deg + body.angular_radius_deg >= horizon_at(az):
                        visible = True
                        break
            if data.get("visibleOnly") is True and not visible:
                continue
            result.append({
                **row("eclipse-" + kind, t.timestamp(), ("sun", "moon"), event.maximum_magnitude),
                "classification": event.classification, "visible": visible,
                "visibilityBasis": "terrain-sampled" if horizon_at else "geometric",
                "contacts": [{"name": c.name, "utc": c.instant_utc.isoformat()} for c in event.contacts],
            })
        return result

    def preview(self, data, start, end, observer, cancel):
        actors = data.get("actors")
        if not isinstance(actors, list) or not 1 <= len(actors) <= 2 or any(a not in BODIES for a in actors):
            raise ValueError("Actors no admesos per a la previsualització.")
        count = 9 if data.get("animated") is True else 1
        frames = []
        for index in range(count):
            _check_cancel(cancel)
            instant_utc = start + (end - start) * (index / (count - 1) if count > 1 else 0.5)
            sample = self.provider.event_ephemeris(instant_utc, observer, tuple(actors), include_body_orientation=False)
            frames.append([
                {"id": body.body_id, "direction": body.direction_icrf, "radiusDeg": body.angular_radius_deg,
                 "distanceKm": body.distance_km}
                for body in sample.bodies
            ])
        return frames
