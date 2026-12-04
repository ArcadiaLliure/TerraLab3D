from __future__ import annotations

from datetime import datetime, timedelta, timezone
from threading import Event

import numpy as np
import pytest

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.astronomical_events import EventSearchCancelled
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery
from terralab3d.application.tonight_recommendations import TonightRecommendations, astronomical_night
from terralab3d.domain.horizon.models import HorizonProfile, HorizonQuality
from terralab3d.domain.resources.models import ResourceId
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.visibility.models import HorizonProvenance, ObservableFamily, ObservableObject
from terralab3d.domain.visibility.tonight_windows import sample_tonight_windows
from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

AT = datetime(2026, 12, 3, 21, tzinfo=timezone.utc)
SITE = ScientificObserver(41.15, 1.10, 300)


def test_astronomical_night_contains_evening_or_next_night_and_handles_polar_day():
    time = AstronomicalEngine()
    start, end = astronomical_night(time, AT, SITE)
    assert start < AT < end
    assert start.date() < end.date()
    noon = AT.replace(hour=13)
    upcoming = astronomical_night(time, noon, SITE)
    assert upcoming[0] > noon and upcoming[0].date() == noon.date()
    assert astronomical_night(time, AT.replace(month=6), ScientificObserver(89, 0, 0)) is None


def test_recommendations_rank_only_known_catalog_targets_and_use_svg_families(tmp_path):
    source = tmp_path / "NGC.csv"
    source.write_text(
        "Name;Type;RA;Dec;V-Mag;MajAx;M;Identifiers;Common names\n"
        "NGC0224;G;00:42:44;+41:16:09;3.4;190;31;PGC 2557;Andromeda Galaxy, Great Andromeda Nebula\n"
        "NGC1976;Cl+N;05:35:17;-05:23:30;4.0;90;42;;Orion Nebula\n"
        "NGC0752;OCl;01:57:41;+37:47:06;5.7;50;;;\n"
        "NGC0707;GCl;02:00:00;+37:00:00;8.5;2;;;\n"
        "NGC0768;Neb;02:00:00;+37:00:00;;15;99;;Ring Nebula\n"
        "NGC0753;Other;02:00:00;+37:00:00;0.1;;;;\n"
        "NGC0754;G;02:00:00;+37:00:00;14.0;;;;\n",
        encoding="utf-8",
    )
    adapter = NgcCatalogAdapter(None)
    adapter._resolve_csv_source = lambda: source
    service = TonightRecommendations(
        adapter.load_visibility_snapshot, FixedSkyVisibilityQuery(ApparentTrajectorySampler(None)), AstronomicalEngine(),
    )
    result = service.recommend(SITE, 1, AT, "all", use_terrain=False, cancel=Event())
    assert result["status"] == "ok"
    cards = result["objects"]
    assert len(cards) == 7
    assert {row["kind"] for row in cards} == {"galaxy", "cluster_nebula", "open_cluster", "globular_cluster", "nebula", "other"}
    assert [row["score"] for row in cards] == sorted((row["score"] for row in cards), reverse=True)
    by_id = {row["id"]: row for row in cards}
    assert by_id["NGC224"]["majorAxisArcmin"] == pytest.approx(190)
    assert by_id["NGC768"]["magnitudeV"] is None
    assert by_id["NGC754"]["magnitudeV"] == pytest.approx(14.0)
    assert set(by_id["NGC224"]["aliases"]) == {
        "Andromeda Galaxy", "Great Andromeda Nebula", "PGC 2557",
    }
    northwest = service.recommend(SITE, 1, AT, "NO", use_terrain=False, cancel=Event())
    assert northwest["objects"] != cards
    assert all(row["startUtc"] < row["endUtc"] for row in cards)
    stop = Event()
    stop.set()
    with pytest.raises(EventSearchCancelled):
        service.recommend(SITE, 1, AT, "all", use_terrain=False, cancel=stop)


def test_full_catalogue_sampler_reuses_terrain_floor_and_marks_fallback():
    times = tuple(AT + timedelta(minutes=i) for i in range(41))
    sidereal = tuple(i * 0.25 for i in range(41))
    target = ObservableObject(
        object_id="sample", family=ObservableFamily.DEEP_SKY, display_name="Sample",
        right_ascension_deg=0.0, declination_deg=0.0,
    )
    count = 360
    elevations = np.full(count, 20.0, dtype=np.float32)
    profile = HorizonProfile(
        resource_id=ResourceId("earth.horizon.profile"),
        version=1, content_key="test", source_ids=("test",), source_fingerprint="test",
        observer_generation=1, latitude_deg=60, longitude_deg=0,
        terrain_elevation_m=0, eye_elevation_m=0, visible_radius_m=100_000,
        azimuth_start_deg=0, angular_step_deg=1,
        horizon_elevation_deg=elevations,
        occluder_distance_m=np.ones(count, dtype=np.float32),
        occluder_height_m=np.ones(count, dtype=np.float32),
        valid_mask=np.ones(count, dtype=np.uint8),
        quality=HorizonQuality.REAL, resolved_fraction=1.0,
    )

    def visible(horizon):
        return list(sample_tonight_windows(
            (target,), times, sidereal, 60, horizon, 0.0, (),
            timedelta(minutes=10), Event(),
        ))

    _, (real,) = visible(profile)[0]
    assert real.horizon is HorizonProvenance.REAL
    assert real.start == times[0]
    assert real.end == times[-1]
    assert real.peak_altitude_deg == pytest.approx(30.0)
    _, (fallback,) = visible(None)[0]
    assert fallback.horizon is HorizonProvenance.FALLBACK_ASTRONOMICAL
    elevations[:] = 35.0
    assert visible(profile) == []
