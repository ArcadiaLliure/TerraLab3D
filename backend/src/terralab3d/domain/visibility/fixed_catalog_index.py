"""Índex derivat en memòria: franges de declinació i ascensió recta ordenada."""

from __future__ import annotations

import math
from bisect import bisect_left, bisect_right
from collections.abc import Iterable
from dataclasses import dataclass

from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject
from terralab3d.domain.visibility.sidereal_coverage import EquatorialBounds

_BAND_DEG = 5.0
_FIXED_FAMILIES = (ObservableFamily.DEEP_SKY, ObservableFamily.STAR, ObservableFamily.COORDINATE)


@dataclass(frozen=True, slots=True)
class _Band:
    right_ascensions: tuple[float, ...]
    rows: tuple[ObservableObject, ...]


def _band(dec: float) -> int:
    return math.floor((dec + 90.0) / _BAND_DEG)


def _ra_intervals(low: float, high: float) -> tuple[tuple[float, float], ...]:
    width = high - low
    if width >= 360.0:
        return ((0.0, 360.0),)
    start = low % 360
    end = start + width
    if end >= 360:
        return ((start, 360.0), (0.0, end - 360.0))
    return ((start, end),)


class FixedCatalogIndex:
    def __init__(self, objects: Iterable[ObservableObject], *, version: str) -> None:
        if not version:
            raise ValueError("Catalog version cannot be empty")
        self.version = version
        bands: dict[int, list[tuple[float, ObservableObject]]] = {}
        identifiers: dict[str, ObservableObject] = {}
        for obj in objects:
            ra, dec = obj.right_ascension_deg, obj.declination_deg
            if (obj.family not in _FIXED_FAMILIES or ra is None or dec is None
                    or not 0 <= ra < 360 or not -90 <= dec <= 90):
                raise ValueError(f"Object {obj.object_id!r} is not valid for the fixed index")
            previous = identifiers.get(obj.object_id)
            if previous is not None:
                if (previous.right_ascension_deg, previous.declination_deg) != (ra, dec):
                    raise ValueError(f"Conflicting catalog coordinates for {obj.object_id!r}")
                continue
            identifiers[obj.object_id] = obj
            bands.setdefault(_band(dec), []).append((ra, obj))

        self.objects = tuple(identifiers.values())
        self._bands: dict[int, _Band] = {}
        for key, rows in bands.items():
            rows.sort(key=lambda row: row[0])
            self._bands[key] = _Band(
                tuple(ra for ra, _ in rows), tuple(obj for _, obj in rows),
            )

    def candidates(self, bounds: Iterable[EquatorialBounds]) -> tuple[ObservableObject, ...]:
        """Consulta posicions, sense recórrer els registres fora de les franges."""
        selected: dict[str, ObservableObject] = {}
        for area in bounds:
            intervals = _ra_intervals(area.ra_start_deg, area.ra_end_deg)
            for band_number in range(_band(area.dec_min_deg), _band(area.dec_max_deg) + 1):
                band = self._bands.get(band_number)
                if band is None:
                    continue
                for low, high in intervals:
                    start = bisect_left(band.right_ascensions, low)
                    end = bisect_right(band.right_ascensions, high)
                    for i in range(start, end):
                        row = band.rows[i]
                        dec = row.declination_deg
                        if dec is not None and area.dec_min_deg <= dec <= area.dec_max_deg:
                            selected[row.object_id] = row
                if len(selected) == len(self.objects):
                    return tuple(sorted(selected.values(), key=lambda row: row.object_id))
        return tuple(sorted(selected.values(), key=lambda row: row.object_id))
