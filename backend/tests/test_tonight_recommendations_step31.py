from __future__ import annotations

from datetime import datetime, timezone
from threading import Event

import pytest

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.astronomical_events import EventSearchCancelled
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery
from terralab3d.application.tonight_recommendations import TonightRecommendations, astronomical_night
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.time.engine import AstronomicalEngine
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
        "Name;Type;RA;Dec;V-Mag;MajAx;M\n"
        "NGC0224;G;00:42:44;+41:16:09;3.4;190;31\n"
        "NGC1976;Cl+N;05:35:17;-05:23:30;4.0;90;42\n"
        "NGC0752;OCl;01:57:41;+37:47:06;5.7;50;\n"
        "NGC0707;GCl;02:00:00;+37:00:00;8.5;2;\n"
        "NGC0768;Neb;02:00:00;+37:00:00;;15;99\n"
        "NGC0753;Other;02:00:00;+37:00:00;0.1;;\n"
        "NGC0754;G;02:00:00;+37:00:00;14.0;;\n",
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
    assert {row["kind"] for row in cards} == {"galaxy", "cluster_nebula", "open_cluster", "globular_cluster", "nebula"}
    assert [row["score"] for row in cards] == sorted((row["score"] for row in cards), reverse=True)
    by_id = {row["id"]: row for row in cards}
    assert by_id["NGC224"]["majorAxisArcmin"] == pytest.approx(190)
    assert by_id["NGC768"]["magnitudeV"] is None
    northwest = service.recommend(SITE, 1, AT, "NO", use_terrain=False, cancel=Event())
    assert northwest["objects"] != cards
    assert all(row["startUtc"] < row["endUtc"] for row in cards)
    stop = Event()
    stop.set()
    with pytest.raises(EventSearchCancelled):
        service.recommend(SITE, 1, AT, "all", use_terrain=False, cancel=stop)
