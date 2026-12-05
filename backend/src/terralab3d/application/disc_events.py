"""Trànsits solars i ocultacions lunars amb geometria local i horitzó compartit."""
from __future__ import annotations

import math
import threading
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.automatic_ephemerides import _cone_bounds, _direction, _fold, _peak
from terralab3d.application.ephemeris_events import INNER, OUTER, EventEphemeris, instant, row, utc
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.domain.eclipses.calculations import angular_separation_deg
from terralab3d.domain.eclipses.models import ApparentEventBody, Vector3
from terralab3d.domain.eclipses.temporal import _check_cancel, _coarse_times, _refine_minimum, _refine_root
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject
from terralab3d.domain.visibility.twilight import (
    apparent_body_magnitude_v, astronomical_night, passes_solar_contrast,
)

SOLAR_TRANSIT = "solar-transit"
LUNAR_OCCULTATION = "lunar-occultation"
_SOLAR_DAYS = 7305
_LUNAR_DAYS = 731
_NAMES = dict(zip(("sun", "moon", *INNER, *OUTER),
                  ("Sol", "Lluna", "Mercuri", "Venus", "Mart", "Júpiter", "Saturn", "Urà", "Neptú", "Plutó"),
                  strict=True))
_DAY = 86400
_WINDOW = 14 * _DAY
_TOLERANCE = 0.5


@dataclass(frozen=True, slots=True)
class _Disc:
    equatorial: Vector3
    horizontal: Vector3
    radius: float
    distance: float


@dataclass(frozen=True, slots=True)
class _Pair:
    foreground: str
    background: str
    label: str
    star: ObservableObject | None = None

    @property
    def kind(self) -> str:
        return SOLAR_TRANSIT if self.background == "sun" else LUNAR_OCCULTATION


@dataclass(frozen=True, slots=True)
class _Overlap:
    pair: _Pair
    peak: float
    separation: float
    contacts: tuple[tuple[str, float, bool], ...]


def _disc(body: ApparentEventBody) -> _Disc:
    return _Disc(body.direction_icrf, body.direction_enu, body.angular_radius_deg, body.distance_km)


def _horizontal(direction: Vector3) -> tuple[float, float]:
    east, up, north = direction
    return math.degrees(math.atan2(east, north)) % 360, math.degrees(math.atan2(up, math.hypot(east, north)))


def _towards(origin: Vector3, destination: Vector3, degrees: float) -> Vector3:
    dot = sum(a * b for a, b in zip(origin, destination, strict=True))
    axis = tuple(b - dot * a for a, b in zip(origin, destination, strict=True))
    length = math.hypot(*axis)
    if length <= 1e-14:
        return origin
    angle = math.radians(degrees)
    x, y, z = (math.cos(angle) * a + math.sin(angle) * b / length
               for a, b in zip(origin, axis, strict=True))
    return x, y, z


def _overlap(
    pair: _Pair, pose: Callable[[float], tuple[_Disc, _Disc]], low: float, high: float,
    cancel: threading.Event,
) -> _Overlap | None:
    def gap(t: float, internal: bool = False) -> float:
        fore, back = pose(t)
        if fore.distance >= back.distance:
            return 180.0
        radius = abs(fore.radius - back.radius) if internal else fore.radius + back.radius
        return angular_separation_deg(fore.equatorial, back.equatorial) - radius

    peak = _refine_minimum(gap, low, high, _TOLERANCE, cancel)
    if gap(peak) >= 0:
        return None

    def roots(left: float, right: float, internal: bool = False) -> tuple[float, float] | None:
        def equation(t: float) -> float:
            return gap(t, internal)

        if equation(left) <= 0 or equation(right) <= 0:
            return None
        return (_refine_root(equation, left, peak, _TOLERANCE, 1e-10, cancel),
                _refine_root(equation, peak, right, _TOLERANCE, 1e-10, cancel))

    external = roots(low, high)
    if external is None:
        return None
    fore, back = pose(peak)
    point = back.radius == 0
    contacts = [("Desaparició" if point else "Entrada exterior", external[0], False)]
    if not point and gap(peak, True) < 0:
        inner = roots(*external, internal=True)
        if inner is not None:
            contacts.extend((("Entrada interior", inner[0], True), ("Sortida interior", inner[1], True)))
    contacts.append(("Reaparició" if point else "Sortida exterior", external[1], False))
    return _Overlap(pair, peak, angular_separation_deg(fore.equatorial, back.equatorial), tuple(contacts))


class DiscEvents:
    def __init__(self, provider: EventEphemeris, load_stars: Callable[[], list[dict]]) -> None:
        self.provider = provider
        self.positions = ObservablePositionService(provider)
        self.load_stars = load_stars
        self._lock = threading.Lock()
        self._chunks: OrderedDict[tuple, tuple[tuple[_Overlap, ...], frozenset[str], bool]] = OrderedDict()

    def _stars(self) -> FixedCatalogIndex | None:
        rows = self.load_stars()
        if not rows:
            return None
        stars = tuple(ObservableObject(f"star:{s['key']}", ObservableFamily.STAR, s["main_id"],
                      right_ascension_deg=s["ra"], declination_deg=s["dec"], visual_magnitude_v=s["v"])
                      for s in rows if s["v"] <= 6.5)
        return FixedCatalogIndex(stars, version=str(hash(stars)))

    def _load(self, t: float, observer: ScientificObserver, ids: tuple[str, ...]) -> dict[str, _Disc]:
        state = self.provider.event_ephemeris(utc(t), observer, ids, include_body_orientation=False)
        return {body.body_id: _disc(body) for body in state.bodies}

    def _poses(self, pair: _Pair, observer: ScientificObserver) -> Callable[[float], tuple[_Disc, _Disc]]:
        ids = (pair.foreground, pair.background) if pair.star is None else (pair.foreground,)
        direction = _direction(pair.star) if pair.star is not None else None

        @lru_cache(maxsize=256)
        def poses(t: float) -> tuple[_Disc, _Disc]:
            snapshot = self.provider.event_ephemeris(utc(t), observer, ids, include_body_orientation=False)
            bodies = {body.body_id: _disc(body) for body in snapshot.bodies}
            if set(ids) - bodies.keys():
                raise RuntimeError("Falta cobertura per calcular el contacte.")
            if pair.star is None:
                return bodies[pair.foreground], bodies[pair.background]
            assert direction is not None
            if snapshot.icrf_to_wire_enu is not None:
                east, up, north = (sum(a * b for a, b in zip(axis, direction, strict=True))
                                   for axis in snapshot.icrf_to_wire_enu)
            else:
                v = self.positions.position_at(pair.star, utc(t), observer).direction_enu
                east, up, north = v.x, v.y, v.z
            return bodies[pair.foreground], _Disc(direction, (east, up, north), 0.0, math.inf)

        return poses

    def query(self, data: dict, observer: ScientificObserver, cancel: threading.Event,
              horizon: VisibilityHorizon) -> dict:
        kind = data.get("kind")
        days = _SOLAR_DAYS if kind == SOLAR_TRANSIT else _LUNAR_DAYS
        lo, hi = (instant(data[k]).timestamp() for k in ("startUtc", "endUtc"))
        if not 0 < hi - lo <= days * _DAY:
            raise ValueError(f"Tria un interval positiu de fins a {days} dies.")
        offset, limit = data.get("offset", 0), data.get("limit", 16)
        actor = data.get("actor", "")
        if (type(offset) is not int or offset < 0 or type(limit) is not int or not 1 <= limit <= 50
                or not isinstance(actor, str) or len(actor) > 100):
            raise ValueError("Pàgina o filtre no vàlid.")
        _check_cancel(cancel)
        version = self.provider.kernel_generation
        stars = self._stars() if kind == LUNAR_OCCULTATION else None
        hits: list[dict] = []
        unavailable: set[str] = set()
        covered = False

        def collect(overlaps: tuple[_Overlap, ...]) -> None:
            for event in overlaps:
                _check_cancel(cancel)
                labels = (_NAMES[event.pair.foreground], event.pair.label)
                if actor and not any(_fold(actor) in _fold(key) for key in
                                     (*labels, event.pair.foreground, event.pair.background)):
                    continue
                result = self._visible(
                    event, observer, lo, hi, horizon, cancel,
                    include_daytime_lunar_occultations=data.get("includeDaytimeLunarOccultations") is True,
                )
                if result is not None:
                    hits.append(result)

        if kind == SOLAR_TRANSIT:
            overlaps, missing, covered = self._solar(lo, hi, observer, cancel)
            unavailable.update(missing)
            collect(overlaps)
        else:
            base = math.floor((lo - 8 * 3600) / _WINDOW) * _WINDOW
            while base < hi + 8 * 3600:
                overlaps, missing, has_coverage = self._lunar_cached(base, observer, stars, cancel)
                unavailable.update(missing)
                covered |= has_coverage
                collect(overlaps)
                # Els contactes lluny de la vora queden ordenats per finestral.
                if len(hits) > offset + limit and instant(hits[-1]["utc"]).timestamp() < base + _WINDOW - 8 * 3600:
                    break
                base += _WINDOW
        _check_cancel(cancel)
        if self.provider.kernel_generation != version:
            raise RuntimeError("Els nuclis han canviat durant la consulta.")
        if not covered:
            raise RuntimeError("Els nuclis no cobreixen els cossos necessaris en aquest interval.")
        hits.sort(key=lambda hit: (hit["utc"], hit["actors"]))
        end = offset + limit
        return {"rows": hits[offset:end], "nextOffset": end if len(hits) > end else None,
                "reference": "topocentric", "kernelGeneration": version,
                "unavailableActors": sorted(unavailable),
                **({"stellarCatalogAvailable": stars is not None} if kind == LUNAR_OCCULTATION else {})}

    def capture_stars(self) -> FixedCatalogIndex | None:
        return self._stars()

    def highlight_sources(self, actor: str, stars: FixedCatalogIndex | None) -> tuple[bool, bool]:
        """Decideix quines famílies poden contenir el filtre abans de calcular-les."""
        def matches(*names: str) -> bool:
            return any(actor in _fold(name) for name in names)

        solar = any(matches(ident, _NAMES[ident]) for ident in ("sun", *INNER))
        lunar = any(matches(ident, _NAMES[ident]) for ident in ("moon", *INNER, *OUTER))
        if not lunar and stars is not None:
            lunar = any(matches(star.object_id, star.display_name) for star in stars.objects)
        return solar, lunar

    def highlights(self, observer, horizon, start, end, lo, hi, cancel, actor, stars, *,
                   include_daytime_lunar_occultations: bool = False,
                   sources: tuple[bool, bool] = (True, True)):
        """Adaptador del resum compartit; retorna només fenòmens del seu finestral."""
        include_solar, include_lunar = sources
        base = math.floor(start / _WINDOW) * _WINDOW
        lunar = tuple(event for origin in (base - _WINDOW, base, base + _WINDOW)
                      for event in self._lunar_cached(origin, observer, stars, cancel)[0]
                      if event.contacts[-1][1] > start and event.contacts[0][1] < end) if include_lunar else ()
        solar = self._solar(start, end, observer, cancel)[0] if include_solar else ()
        rows = []
        for event in (*lunar, *solar):
            labels = (_NAMES[event.pair.foreground], event.pair.label)
            if actor and not any(actor in _fold(key) for key in (*labels, event.pair.foreground, event.pair.background)):
                continue
            result = self._visible(
                event, observer, lo, hi, horizon, cancel,
                include_daytime_lunar_occultations=include_daytime_lunar_occultations,
            )
            if result is not None and start <= instant(result["utc"]).timestamp() < end:
                rows.append(result)
        return rows

    def _solar(self, lo, hi, observer, cancel):
        events, missing = [], set()
        covered = False
        times = _coarse_times(lo - 4 * _DAY, hi + 4 * _DAY, 2 * _DAY)
        for planet in INNER:
            pair = _Pair(planet, "sun", _NAMES["sun"])
            poses = self._poses(pair, observer)

            def coarse(t: float) -> float:
                nonlocal covered
                _check_cancel(cancel)
                try:
                    v = self.provider.geocentric_event_vectors(utc(t), (planet, "sun"))
                    a, b = v[planet], v["sun"]
                except (RuntimeError, KeyError):
                    if lo <= t <= hi:
                        missing.add(planet)
                    return math.nan
                if lo - 2 * _DAY <= t <= hi + 2 * _DAY:
                    covered = True
                return angular_separation_deg(a, b) if math.hypot(*a) < math.hypot(*b) else 180.0

            angles = tuple(map(coarse, times))
            for i in range(1, len(times) - 1):
                if not (angles[i] < 14 and _peak(-angles[i - 1], -angles[i], -angles[i + 1])):
                    continue
                try:
                    event = _overlap(pair, poses, times[i - 1], times[i + 1], cancel)
                except RuntimeError:
                    _check_cancel(cancel)
                    missing.add(planet)
                    continue
                if event is not None:
                    events.append(event)
        return tuple(events), missing, covered

    def _lunar_cached(self, base, observer, stars, cancel):
        key = (base, observer, self.provider.kernel_generation, stars.version if stars else None)
        with self._lock:
            cached = self._chunks.get(key)
            if cached is not None:
                self._chunks.move_to_end(key)
                return cached
        result = self._lunar(base, observer, stars, cancel)
        _check_cancel(cancel)
        with self._lock:
            self._chunks[key] = result
            if len(self._chunks) > 64:
                self._chunks.popitem(last=False)
        return result

    def _lunar(self, base, observer, stars, cancel):
        ids = ("moon", *INNER, *OUTER)
        missing: set[str] = set()
        covered = False
        step = 3 * 3600
        times = tuple(range(base - 2 * step, base + _WINDOW + 2 * step, step))

        def load(t):
            nonlocal covered
            _check_cancel(cancel)
            try:
                values = self._load(t, observer, ids)
            except RuntimeError:
                values = {}
                for ident in ids:
                    try:
                        values.update(self._load(t, observer, (ident,)))
                    except RuntimeError:
                        continue
            if base <= t < base + _WINDOW:
                missing.update(set(ids) - values.keys())
                covered |= "moon" in values and (len(values) > 1 or stars is not None)
            return values

        samples = tuple(map(load, times))
        events = []
        for i in range(1, len(times) - 1):
            _check_cancel(cancel)
            left, middle, right = samples[i - 1:i + 2]
            if not all("moon" in sample for sample in (left, middle, right)):
                continue
            moons = (left["moon"], middle["moon"], right["moon"])
            pairs: list[_Pair] = []
            for planet in ids[1:]:
                if not all(planet in sample for sample in (left, middle, right)):
                    continue
                angles = tuple(angular_separation_deg(m.equatorial, s[planet].equatorial)
                               for m, s in zip(moons, (left, middle, right), strict=True))
                if angles[1] < 3 and _peak(*(-angle for angle in angles)):
                    pairs.append(_Pair("moon", planet, _NAMES[planet]))
            if stars is not None:
                for star in stars.candidates((_cone_bounds(moons[1].equatorial, 3.0),)):
                    direction = _direction(star)
                    if _peak(*(-angular_separation_deg(m.equatorial, direction) for m in moons)):
                        pairs.append(_Pair("moon", star.object_id, star.display_name, star))
            for pair in pairs:
                poses = self._poses(pair, observer)
                try:
                    event = _overlap(pair, poses, times[i] - 2 * step, times[i] + 2 * step, cancel)
                except RuntimeError:
                    _check_cancel(cancel)
                    if pair.star is None:
                        missing.add(pair.background)
                    continue
                if event is not None and base <= event.peak < base + _WINDOW:
                    if not any(prev.pair == pair and abs(prev.peak - event.peak) < step for prev in events[-8:]):
                        events.append(event)
        return tuple(sorted(events, key=lambda event: event.peak)), frozenset(missing), covered

    def _visible(self, event, observer, lo, hi, horizon, cancel, *,
                 include_daytime_lunar_occultations: bool = False):
        poses = self._poses(event.pair, observer)
        is_lunar = event.pair.kind == LUNAR_OCCULTATION

        @lru_cache(maxsize=512)
        def sun_at(t):
            try:
                return self._load(t, observer, ("sun",)).get("sun")
            except RuntimeError:
                return None

        def daylight_at(t):
            sun = sun_at(t)
            return None if sun is None else _horizontal(sun.horizontal)[1] >= 0

        @lru_cache(maxsize=512)
        def has_contrast(t):
            sun = sun_at(t)
            if sun is None:
                return False
            sun_altitude = _horizontal(sun.horizontal)[1]
            if astronomical_night(sun_altitude):
                return True
            if not math.isfinite(sun_altitude) or sun_altitude >= 0:
                return False
            foreground, background = poses(t)
            star = event.pair.star
            for body_id, disc in ((event.pair.foreground, foreground), (event.pair.background, background)):
                if star is not None and body_id == event.pair.background:
                    magnitude = star.visual_magnitude_v
                else:
                    magnitude = apparent_body_magnitude_v(body_id, disc.equatorial, disc.distance,
                                                          sun.equatorial, sun.distance)
                if not passes_solar_contrast(
                    sun_altitude, _horizontal(disc.horizontal)[1], magnitude, body_id=body_id,
                    solar_elongation_deg=angular_separation_deg(disc.equatorial, sun.equatorial),
                ):
                    return False
            return True

        def at(t, internal=None):
            _check_cancel(cancel)
            fore, back = poses(t)
            # Una estrella puntual defineix directament el raig del fenomen.
            if back.radius == 0:
                return _horizontal(back.horizontal)
            sep = angular_separation_deg(fore.horizontal, back.horizontal)
            if internal is True and fore.radius < back.radius:
                return _horizontal(_towards(back.horizontal, fore.horizontal, back.radius))
            if internal is not None:
                return _horizontal(_towards(fore.horizontal, back.horizontal, fore.radius))
            overlap_low = max(-fore.radius, sep - back.radius)
            overlap_high = min(fore.radius, sep + back.radius)
            return _horizontal(_towards(fore.horizontal, back.horizontal, (overlap_low + overlap_high) / 2))

        def basis(t, internal=None):
            foreground, background = poses(t)
            # Cap punt comú pot superar el sòl astronòmic si queda per sobre
            # del limbe superior d'un dels cossos.
            if any(_horizontal(disc.horizontal)[1] + disc.radius < horizon.geometric_elevation_deg
                   for disc in (foreground, background)):
                return None
            visibility = horizon.simultaneous_basis((at(t, internal),))
            if visibility and is_lunar and not include_daytime_lunar_occultations and not has_contrast(t):
                return None
            return visibility

        start = max(event.contacts[0][1], lo)
        end = min(event.contacts[-1][1], hi)
        if start >= end:
            return None
        sample_times = sorted(set(_coarse_times(start, end, 30) +
                                  [t for _, t, _ in event.contacts if start < t < end] +
                                  ([event.peak] if start < event.peak < end else [])))
        visible_samples = [basis(t) for t in sample_times]
        if not any(visible_samples):
            return None
        spans: list[dict] = []
        open_at = start if visible_samples[0] else None
        for a, b, a_basis, b_basis in zip(sample_times[:-1], sample_times[1:], visible_samples[:-1], visible_samples[1:], strict=True):
            if bool(a_basis) == bool(b_basis):
                continue
            transition = _refine_root(lambda t: 1.0 if basis(t) else -1.0, a, b, 1.0, 0.0, cancel)
            if b_basis:
                open_at = transition
            elif open_at is not None:
                spans.append({"startUtc": utc(open_at).isoformat(), "endUtc": utc(transition).isoformat()})
                open_at = None
        if open_at is not None:
            spans.append({"startUtc": utc(open_at).isoformat(), "endUtc": utc(end).isoformat()})
        phase_bases = [basis(t, inside) if lo <= t < hi else None for _, t, inside in event.contacts]
        navigation = next((t for (_, t, _), visible in zip(event.contacts, phase_bases, strict=True) if visible),
                          next((t for t, b in zip(sample_times, visible_samples, strict=True) if b and t < hi), None))
        if navigation is None:
            return None
        star = event.pair.star
        return {
            **row(event.pair.kind, navigation, (event.pair.foreground, event.pair.background), event.separation, "deg"),
            "actorNames": (_NAMES[event.pair.foreground], event.pair.label),
            **({"fixedActors": ({
                "id": event.pair.background, "raDeg": star.right_ascension_deg,
                "decDeg": star.declination_deg,
            },)} if star is not None else {}),
            "visible": True,
            "visibilityBasis": "geometric" if "geometric" in visible_samples or "geometric" in phase_bases else "terrain-sampled",
            "daylight": daylight_at(navigation),
            **({"solarContrast": "estimated" if has_contrast(navigation) else "geometry-only"} if is_lunar else {}),
            "navigationBody": event.pair.background if event.pair.kind == SOLAR_TRANSIT else "moon",
            "contacts": [{"name": name, "utc": utc(t).isoformat(), "visible": bool(visible) if lo <= t < hi else None,
                          "visibilityBasis": visible} for (name, t, _), visible in zip(event.contacts, phase_bases, strict=True)],
            "visibleSpans": spans,
            "resolutionSeconds": _TOLERANCE,
        }
