"""Efemèrides destacades: pistes topocèntriques i índex fix OpenNGC, sense producte global."""

from __future__ import annotations

import math
import threading
import unicodedata
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import combinations
from typing import Protocol

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.ephemeris_events import BODIES, EventEphemeris, event_contact, instant, row, utc
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.domain.eclipses.calculations import angular_separation_deg
from terralab3d.domain.eclipses.models import ApparentEventBody, Vector3
from terralab3d.domain.eclipses.temporal import _check_cancel, _refine_minimum
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import ObservableObject
from terralab3d.domain.visibility.sidereal_coverage import EquatorialBounds
from terralab3d.domain.visibility.twilight import (
    apparent_body_magnitude_v, astronomical_night, passes_solar_contrast,
)

# La conjunció amb el Sol i els eclipsis es consulten per separat.
_MOVING = tuple(body for body in BODIES if body != "sun")
_NAMES = dict(zip(_MOVING, ("Lluna", "Mercuri", "Venus", "Mart", "Júpiter", "Saturn", "Urà", "Neptú", "Plutó"), strict=True))
_STEP = 3 * 3600
_CHUNK = 14 * 86400
_RESOLUTION = 20.0
_FIXED_LIMIT = 1.0
_MOVING_LIMIT = 3.0
_COARSE_MOVING_DOT = math.cos(math.radians(_MOVING_LIMIT + 4.0))
_CACHE_CHUNKS = 64
_MAX_DAYS = 731


class CatalogRecord(Protocol):
    @property
    def name(self) -> str: ...
    @property
    def common_name(self) -> str | None: ...
    @property
    def messier_nr(self) -> int | None: ...
    @property
    def v_magnitude(self) -> float | None: ...


@dataclass(frozen=True, slots=True)
class _Highlight:
    t: float
    actors: tuple[str, str]
    labels: tuple[str, str]
    keys: tuple[str, ...]
    separation: float
    kind: str
    horizontal_contacts: tuple[tuple[float, float], tuple[float, float]]
    fixed_coordinates: tuple[float, float] | None = None
    twilight: bool = False

    def to_dict(self) -> dict:
        result = {
            **row(self.kind, self.t, self.actors, self.separation, "deg"),
            "actorNames": self.labels,
            "resolutionSeconds": _RESOLUTION,
            "daylight": False,
        }
        if self.twilight:
            result["solarContrast"] = "estimated"
        if self.fixed_coordinates is not None:
            ra, dec = self.fixed_coordinates
            result["fixedActors"] = [{"id": self.actors[1], "raDeg": ra, "decDeg": dec}]
        return result


@dataclass(frozen=True, slots=True)
class _FixedTarget:
    observable: ObservableObject
    direction: Vector3
    label: str
    search_names: tuple[str, ...]
    limit: float


@dataclass(frozen=True, slots=True)
class _Chunk:
    events: tuple[_Highlight, ...]
    unavailable: tuple[str, ...]


def _fold(value: str) -> str:
    return "".join(char for char in unicodedata.normalize("NFKD", value.casefold()) if char.isalnum())


def _dot(left: Vector3, right: Vector3) -> float:
    return left[0] * right[0] + left[1] * right[1] + left[2] * right[2]


def _direction(target: ObservableObject) -> Vector3:
    ra, dec = target.right_ascension_deg, target.declination_deg
    assert ra is not None and dec is not None
    r, d = math.radians(ra), math.radians(dec)
    return math.cos(d) * math.cos(r), math.cos(d) * math.sin(r), math.sin(d)


def _cone_bounds(direction: Vector3, radius: float) -> EquatorialBounds:
    """Rectangle conservador per a un casquet esfèric, també a la costura d'AR."""
    x, y, z = direction
    ra = math.degrees(math.atan2(y, x))
    dec = math.degrees(math.atan2(z, math.hypot(x, y)))
    low, high = max(-90.0, dec - radius), min(90.0, dec + radius)
    if low == -90.0 or high == 90.0:
        return EquatorialBounds(low, high, 0.0, 360.0)
    half = math.degrees(math.asin(min(1.0, math.sin(math.radians(radius)) / math.cos(math.radians(dec)))))
    return EquatorialBounds(low, high, ra - half, ra + half)


class AutomaticEphemerides:
    """Troba mínims sense requerir cap actor seleccionat i els retorna per ordre UTC."""

    def __init__(
        self, provider: EventEphemeris,
        catalog_snapshot: Callable[[], tuple[FixedCatalogIndex, tuple[CatalogRecord, ...]]],
    ) -> None:
        self.provider = provider
        self.positions = ObservablePositionService(provider)
        self._catalog_snapshot = catalog_snapshot
        self._lock = threading.Lock()
        self._cache: OrderedDict[tuple, _Chunk] = OrderedDict()
        self._catalog_targets: tuple[str, dict[str, _FixedTarget]] | None = None

    def query(
        self, data: dict, observer: ScientificObserver, generation: int, cancel: threading.Event,
        visibility: VisibilityHorizon | None = None,
        additional: Callable[[float, float, str], list[dict]] | None = None,
    ) -> dict:
        start, end = instant(data["startUtc"]), instant(data["endUtc"])
        if not timedelta(0) < end - start <= timedelta(days=_MAX_DAYS):
            raise ValueError(f"L'interval ha de ser positiu i de com a màxim {_MAX_DAYS} dies.")
        offset, limit = data.get("offset", 0), data.get("limit", 8)
        if type(offset) is not int or offset < 0 or type(limit) is not int or not 1 <= limit <= 50:
            raise ValueError("Pàgina no vàlida.")
        notable_only = data.get("notableOnly") is True
        actor = data.get("actor", "")
        kind = data.get("kind", "all")
        if not isinstance(actor, str) or len(actor) > 100 or kind not in ("all", "conjunction", "occultation", "minimum"):
            raise ValueError("Filtre d'efemèrides no admès.")
        _check_cancel(cancel)
        catalog, records = self._catalog()
        catalog_version = catalog.version if catalog is not None else None
        version = self.provider.kernel_generation
        lo, hi = start.timestamp(), end.timestamp()
        base = math.floor(lo / _CHUNK) * _CHUNK
        hits: list[dict] = []
        last_per_pair: dict[tuple[str, str], _Highlight] = {}
        unavailable: set[str] = set()
        actor_key = _fold(actor)
        # Una cerca de catàleg no ha de refinar tots els mínims del cel.
        moving_matches = frozenset(
            ident for ident, label in _NAMES.items()
            if actor_key in _fold(ident) or actor_key in _fold(label)
        )
        fixed_matches = frozenset() if not actor_key else frozenset(
            ident for ident, target in records.items()
            if any(actor_key in name for name in target.search_names)
        )
        scope = (moving_matches, fixed_matches) if actor_key else None
        candidate_index = catalog
        if scope is not None and not moving_matches and catalog is not None:
            candidate_index = FixedCatalogIndex(
                (records[ident].observable for ident in sorted(fixed_matches)), version=catalog.version,
            ) if fixed_matches else None
        skip = offset
        any_covered = False
        # Finestrals fixos: les pàgines i el panell reutilitzen la mateixa
        # geometria. Els minuts de simulació no invaliden el treball fet.
        while base < hi:
            _check_cancel(cancel)
            key = (base, observer, version, catalog_version)
            with self._lock:
                chunk = self._cache.get(key)
                if chunk is None and scope is not None:
                    key = (*key, scope)
                    chunk = self._cache.get(key)
                if chunk is not None:
                    self._cache.move_to_end(key)
            if chunk is None:
                chunk = self._build_chunk(base, observer, candidate_index, records, cancel, scope)
                _check_cancel(cancel)
                if chunk.unavailable != _MOVING:
                    with self._lock:
                        self._cache[key] = chunk
                        self._cache.move_to_end(key)
                        while len(self._cache) > _CACHE_CHUNKS:
                            self._cache.popitem(last=False)
            unavailable.update(chunk.unavailable)
            any_covered = any_covered or len(chunk.unavailable) < len(_MOVING)
            window: list[dict] = []
            for event in chunk.events:
                if additional is not None and event.kind == "occultation" and "moon" in event.actors:
                    continue
                if not lo <= event.t < hi or not any(actor_key in name for name in event.keys):
                    continue
                if (notable_only and event.kind == "minimum") or kind not in ("all", event.kind):
                    continue
                basis = None
                if visibility is not None:
                    basis = visibility.simultaneous_basis(event.horizontal_contacts)
                    if basis is None:
                        continue
                previous = last_per_pair.get(event.actors)
                # Rebutja els mínims diaris gairebé idèntics que pot introduir
                # la paral·laxi en una mateixa aproximació planetària lenta.
                if (previous is not None and event.kind == previous.kind == "conjunction"
                        and "moon" not in event.actors and event.t - previous.t <= 2 * 86400):
                    continue
                last_per_pair[event.actors] = event
                output = event.to_dict()
                if basis is not None:
                    output.update(visible=True, visibilityBasis=basis)
                window.append(output)
            if additional is not None:
                window.extend(additional(max(lo, base), min(hi, base + _CHUNK), actor_key))
                window.sort(key=lambda result: (result["utc"], result["actors"]))
            available = window[skip:]
            skip = max(0, skip - len(window))
            hits.extend(available[:limit + 1 - len(hits)])
            if len(hits) > limit:
                break
            base += _CHUNK
        _check_cancel(cancel)
        if self.provider.kernel_generation != version:
            raise RuntimeError("Els nuclis han canviat durant la consulta.")
        if not any_covered:
            raise RuntimeError("Els nuclis actius no cobreixen cap cos mòbil de l'interval.")
        return {
            "rows": hits[:limit],
            "nextOffset": offset + limit if len(hits) > limit else None,
            "kernelGeneration": version,
            "reference": "topocentric",
            "catalogAvailable": catalog is not None,
            "unavailableActors": sorted(unavailable),
        }

    def _catalog(self) -> tuple[FixedCatalogIndex | None, dict[str, _FixedTarget]]:
        try:
            index, records = self._catalog_snapshot()
        except FileNotFoundError:
            return None, {}
        with self._lock:
            cached = self._catalog_targets
        if cached is not None and cached[0] == index.version:
            return index, cached[1]
        metadata = {record.name: record for record in records}
        targets = {}
        for obj in index.objects:
            record = metadata.get(obj.object_id)
            named = record is not None and bool(record.common_name or record.messier_nr)
            mag = record.v_magnitude if record is not None else None
            bright = mag is not None and mag <= 10.5
            alias = f"M{record.messier_nr}" if record is not None and record.messier_nr else ""
            label = obj.display_name
            if label != obj.object_id:
                label = f"{label} · {alias or obj.object_id}"
            elif alias:
                label = f"{alias} · {obj.object_id}"
            # Totes les files entren a l'índex, però els objectes menys
            # coneguts només destaquen quan l'aproximació és molt estreta.
            targets[obj.object_id] = _FixedTarget(
                obj, _direction(obj), label, tuple(map(_fold, (obj.object_id, obj.display_name, alias))),
                _FIXED_LIMIT if named or bright else 0.12,
            )
        with self._lock:
            self._catalog_targets = (index.version, targets)
        return index, targets

    def _build_chunk(
        self, base: int, observer: ScientificObserver, catalog: FixedCatalogIndex | None,
        fixed: dict[str, _FixedTarget], cancel: threading.Event,
        scope: tuple[frozenset[str], frozenset[str]] | None = None,
    ) -> _Chunk:
        active = list(_MOVING)
        times = tuple(range(base - _STEP, base + _CHUNK + 2 * _STEP, _STEP))

        def load(t: float, ids: tuple[str, ...]) -> dict[str, ApparentEventBody]:
            _check_cancel(cancel)
            result = self.provider.event_ephemeris(utc(t), observer, ids, include_body_orientation=False)
            return {body.body_id: body for body in result.bodies}

        def read_sample(t: float) -> dict[str, ApparentEventBody]:
            if not active:
                return {}
            try:
                values = load(t, tuple(active))
            except RuntimeError:
                # Un únic SPK absent no ha d'invalidar tot el llistat.
                values = {}
                for ident in active:
                    try:
                        values.update(load(t, (ident,)))
                    except RuntimeError:
                        continue
            active[:] = [ident for ident in active if ident in values]
            return values

        samples = [read_sample(t) for t in times]
        cache: dict[tuple[float, tuple[str, ...]], dict[str, ApparentEventBody]] = {}
        events: list[_Highlight] = []

        def accurate(t: float, ids: tuple[str, ...]) -> dict[str, ApparentEventBody]:
            key = (t, ids)
            if key not in cache:
                cache[key] = load(t, ids)
            return cache[key]

        def refine(i: int, first: str, second: str, target: _FixedTarget | None) -> None:
            ids = (first, second) if target is None else (first,)

            def objective(t: float) -> float:
                state = accurate(t, ids)
                a = state[first].direction_icrf
                b = state[second].direction_icrf if target is None else target.direction
                return angular_separation_deg(a, b)

            t = _refine_minimum(objective, times[i - 1], times[i + 1], _RESOLUTION, cancel)
            if not base <= t < base + _CHUNK:
                return
            separation = objective(t)
            if separation > (_MOVING_LIMIT if target is None else target.limit):
                return
            # Ser per sobre del relleu no implica que la conjunció sigui observable.
            # La geometria nocturna queda al mateix bloc reutilitzable; els
            # trànsits i les ocultacions específiques tenen la seva pròpia política.
            try:
                sun = accurate(t, ("sun",)).get("sun")
            except RuntimeError:
                return
            if sun is None or not math.isfinite(sun.altitude_deg) or sun.altitude_deg >= 0:
                return
            in_twilight = not astronomical_night(sun.altitude_deg)
            if in_twilight and target is not None:
                # OpenNGC no garanteix contrast superficial durant el crepuscle.
                return
            state = accurate(t, ids)
            fixed_coordinates = None
            if in_twilight:
                for ident in ids:
                    actor = state[ident]
                    magnitude = apparent_body_magnitude_v(ident, actor.direction_icrf, actor.distance_km,
                                                         sun.direction_icrf, sun.distance_km)
                    if not passes_solar_contrast(
                        sun.altitude_deg, actor.altitude_deg, magnitude, body_id=ident,
                        solar_elongation_deg=angular_separation_deg(actor.direction_icrf, sun.direction_icrf),
                    ):
                        return
            if target is None:
                radius = state[first].angular_radius_deg + state[second].angular_radius_deg
                labels = (_NAMES[first], _NAMES[second])
                keys = tuple(map(_fold, (first, second, *labels)))
                kind = "occultation" if separation < radius else "conjunction"
                other = event_contact(state[second])
            else:
                ra, dec = target.observable.right_ascension_deg, target.observable.declination_deg
                assert ra is not None and dec is not None
                fixed_coordinates = (ra, dec)
                labels = (_NAMES[first], target.label)
                keys = (_fold(first), _fold(labels[0]), *target.search_names)
                # OpenNGC és un punt de referència, no un model de disc.
                kind = "minimum" if target.limit < _FIXED_LIMIT else "conjunction"
                apparent = self.positions.position_at(target.observable, utc(t), observer)
                other = (apparent.azimuth_deg, apparent.altitude_deg)
            events.append(_Highlight(
                t, (first, second), labels, keys, separation, kind, (event_contact(state[first]), other),
                fixed_coordinates, in_twilight,
            ))

        moving_matches, fixed_matches = scope if scope is not None else (frozenset(), frozenset())
        pairs = tuple(
            (first, second) for first, second in combinations(active, 2)
            if scope is None or first in moving_matches or second in moving_matches
        )
        for i in range(1, len(times) - 1):
            _check_cancel(cancel)
            before, current, after = samples[i - 1 : i + 2]
            for first, second in pairs:
                distance = [
                    _dot(sample[first].direction_icrf, sample[second].direction_icrf)
                    for sample in (before, current, after)
                ]
                if distance[1] > _COARSE_MOVING_DOT and _peak(*distance):
                    refine(i, first, second, None)

            if catalog is None:
                continue
            for actor in active:
                p, q, r = (sample[actor].direction_icrf for sample in (before, current, after))
                # El pas uniforme cobreix l'arc local amb el desplaçament
                # mostrejat dels veïns i un marge angular de 0,25°.
                span = max(angular_separation_deg(p, q), angular_separation_deg(q, r))
                bounds = _cone_bounds(q, _FIXED_LIMIT + span + 0.25)
                for obj in catalog.candidates((bounds,)):
                    ident = obj.object_id
                    if scope is not None and actor not in moving_matches and ident not in fixed_matches:
                        continue
                    target = fixed[ident]
                    if not _peak(*(_dot(direction, target.direction) for direction in (p, q, r))):
                        continue
                    # Cota transversal barata respecte dels dos trams. El
                    # marge absorbeix la curvatura i la paral·laxi diürna
                    # durant un pas de tres hores.
                    margin = 0.25 if actor == "moon" else 0.05
                    if _near_arc(target.direction, p, q, target.limit + margin) or _near_arc(
                        target.direction, q, r, target.limit + margin,
                    ):
                        refine(i, actor, ident, target)

        events.sort(key=lambda event: (event.t, event.separation, event.actors))
        return _Chunk(tuple(events), tuple(actor for actor in _MOVING if actor not in active))


def _peak(left: float, middle: float, right: float) -> bool:
    # Desempat sempre igual quan el mínim cau entre dues mostres.
    return left < middle >= right


def _near_arc(direction: Vector3, start: Vector3, end: Vector3, limit_deg: float) -> bool:
    # Distància al cercle màxim, una cota inferior de la distància a l'arc.
    normal = (
        start[1] * end[2] - start[2] * end[1],
        start[2] * end[0] - start[0] * end[2],
        start[0] * end[1] - start[1] * end[0],
    )
    return abs(_dot(direction, normal)) <= math.sin(math.radians(limit_deg)) * math.hypot(*normal)
