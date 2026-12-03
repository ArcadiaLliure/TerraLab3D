from __future__ import annotations

import asyncio
import math
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.deep_sky_coordinator import DeepSkyCoordinator
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery, FixedSkyVisibilityRequest
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.stars.calculations import equatorial_to_enu_matrix
from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject
from terralab3d.domain.visibility.sidereal_coverage import (
    AzimuthSector, sector_hour_angle_windows, swept_equatorial_bounds,
)
from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

START = datetime(2026, 12, 3, 20, tzinfo=timezone.utc)
TIME = AstronomicalEngine()


def _object(name: str, ra: float, dec: float) -> ObservableObject:
    return ObservableObject(name, ObservableFamily.DEEP_SKY, name,
                            right_ascension_deg=ra % 360, declination_deg=dec)


def _at_local(name, observer, at, az, alt):
    az, alt = math.radians(az), math.radians(alt)
    local = np.array((math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)))
    reference = equatorial_to_enu_matrix(
        math.radians(observer.latitude_deg),
        math.radians(TIME.local_sidereal_angle_deg(at, observer.longitude_deg)),
    ).T @ local
    ra = math.degrees(math.atan2(reference[1], reference[0]))
    dec = math.degrees(math.asin(np.clip(reference[2], -1, 1)))
    return _object(name, ra, dec)


@pytest.mark.parametrize("latitude", [-89.0, 0.0, 41.0, 89.0])
def test_sweep_covers_interior_north_wrap_poles_and_negative_altitudes(latitude):
    longitude = -TIME.local_sidereal_angle_deg(START, 0) - 0.15
    observer = ScientificObserver(latitude, longitude, 3000)
    end = START + timedelta(minutes=45)
    lst = TIME.local_sidereal_angle_deg(START, longitude)
    delta = (TIME.local_sidereal_angle_deg(end, longitude) - lst) % 360
    sectors = (AzimuthSector(345, 15),)
    rows = [
        _at_local(f"{minute}/{az}/{alt}", observer, START + timedelta(minutes=minute), az, alt)
        for minute in (0, 7, 22, 38, 45)
        for az in (345, 350, 0, 4, 14.999)
        for alt in (-1.0, 0.0, 20.0, 60.0, 89.999, 90.0)
    ]
    index = FixedCatalogIndex(rows, version="fixture")
    got = index.candidates(swept_equatorial_bounds(latitude, lst, delta, -1.5, sectors))
    assert {row.object_id for row in got} == {row.object_id for row in rows}


def test_sector_crossing_uses_zenith_discontinuity_and_does_not_require_a_sample():
    # A l'equador l'objecte passa d'est a oest en travessar el zenit.
    assert list(sector_hour_angle_windows(0, 0, -20, 20, (AzimuthSector(80, 100),))) == [(-20, 0)]
    observer = ScientificObserver(41, 2, 0)
    mid = START + timedelta(minutes=57)
    target = _at_local("ngc-mig", observer, mid, 320.0, 32.0)
    rows = [target] + [_object(str(i), i * 7.3, (i % 39) * 4.5 - 86) for i in range(400)]
    index = FixedCatalogIndex(rows, version="fixture")
    request = FixedSkyVisibilityRequest(
        observer, 1, START, START + timedelta(hours=2), (AzimuthSector(319.98, 320.02),),
        sample_count=9, use_terrain_horizon=False,
    )
    reference = ObservablePositionService(None)
    assert not request.sectors[0].contains(reference.position_at(target, request.start_utc, observer).azimuth_deg)
    assert not request.sectors[0].contains(reference.position_at(target, request.end_utc, observer).azimuth_deg)
    query = FixedSkyVisibilityQuery(ApparentTrajectorySampler(None))
    indexed = query.query(index, request)
    exhaustive = query.query(index, request, exhaustive=True)
    assert indexed.objects == exhaustive.objects
    assert indexed.candidate_count < exhaustive.candidate_count
    found = next(row for row in indexed.objects if row.object_id == target.object_id)
    assert any(window.start_utc < mid < window.end_utc for window in found.windows)


def test_coordinator_reads_real_format_reuses_index_and_reloads_when_catalog_changes(tmp_path):
    source = tmp_path / "NGC.csv"
    source.write_text("Name;Type;RA;Dec\nNGC0042;G;01:02:03;+14:00:00\n", encoding="utf-8")
    adapter = NgcCatalogAdapter(None)
    adapter._resolve_csv_source = lambda: source
    first = adapter.load_fixed_visibility_catalog()
    assert adapter.load_fixed_visibility_catalog() is first
    source.write_text("Name;Type;RA;Dec\nNGC0142;G;02:03:04;+21:00:00\n", encoding="utf-8")
    second = adapter.load_fixed_visibility_catalog()
    assert second.version != first.version
    query = FixedSkyVisibilityQuery(ApparentTrajectorySampler(None))
    coordinator = DeepSkyCoordinator(adapter)
    request = FixedSkyVisibilityRequest(
        ScientificObserver(41, 2, 0), 1, START, START + timedelta(hours=25),
        sample_count=16, use_terrain_horizon=False,
    )
    result = asyncio.run(coordinator.query_visibility(query, request))
    assert result.catalog_version == second.version
    assert [row.object_id for row in result.objects] == ["NGC142"]
    source.unlink()
    with pytest.raises(FileNotFoundError):
        asyncio.run(coordinator.query_visibility(query, request))


def test_visibility_elsewhere_does_not_count_as_visibility_in_sector():
    observer = ScientificObserver(0, 0, 0)
    lst = TIME.local_sidereal_angle_deg(START, 0)
    # Est a H=-135° (sota horitzó); a l'oest després del trànsit (visible).
    target = _object("sense-interseccio", lst + 135, 0)
    index = FixedCatalogIndex((target,), version="fixture")
    query = FixedSkyVisibilityQuery(ApparentTrajectorySampler(None))
    # Una finestra curta: l'objecte passa pel sector est, però no hi és visible.
    short = FixedSkyVisibilityRequest(
        observer, 1, START, START + timedelta(minutes=45), (AzimuthSector(85, 95),),
        sample_count=9, use_terrain_horizon=False,
    )
    assert not query.query(index, short, exhaustive=True).objects
    assert not query.query(index, short).objects
    # Amb un interval més llarg, el mateix objecte ja és visible cap a l’oest.
    end = START + timedelta(hours=12)
    visible = FixedSkyVisibilityRequest(
        observer, 1, START, end, (AzimuthSector(265, 275),),
        sample_count=16, use_terrain_horizon=False,
    )
    assert query.query(index, visible).objects
