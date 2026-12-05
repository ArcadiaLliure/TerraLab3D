"""Contracte del catàleg mundial i els seus refinaments locals."""

from datetime import datetime, timezone
from threading import Event
from types import SimpleNamespace

import pytest

from terralab3d.application.astronomical_events import AstronomicalEventSearcher
from terralab3d.application.eclipse_directory import eclipse_catalog, list_eclipses
from terralab3d.domain.eclipses.temporal import EventSearchCancelled
from terralab3d.domain.solar_system.models import ScientificObserver


def utc(value: str) -> datetime:
    return datetime.fromisoformat(value).replace(tzinfo=timezone.utc)


DALLAS = ScientificObserver(32.78, -96.80, 130)
DELHI = ScientificObserver(28.61, 77.21, 217)


def listing(start, end, *, searcher=None, provider=None, observer=DALLAS, cancel=None, **options):
    return list_eclipses(searcher, provider, options, utc(start), utc(end), observer, 1, cancel or Event())


def test_complete_offline_catalog_and_half_open_range():
    entries = eclipse_catalog()
    assert sum(entry.kind == "solar" for entry in entries) == 224
    assert sum(entry.kind == "lunar" for entry in entries) == 228
    assert len({(entry.kind, entry.number) for entry in entries}) == 452
    rows = listing("2026-01-01", "2027-01-01")
    assert [row["globalUtc"][:10] for row in rows] == ["2026-02-17", "2026-03-03", "2026-08-12", "2026-08-28"]
    assert [row["classification"] for row in rows] == ["annular", "total", "total", "partial"]
    assert all(row["globalTimeScale"] == "UT1-approx-UTC" and "visible" not in row for row in rows)
    # NASA va publicar 17:47:06 TD i ΔT = 75 s, no 17:47:06 UTC.
    assert rows[2]["utc"] == "2026-08-12T17:45:51+00:00"
    assert listing("2026-08-12", "2026-08-12T17:45:51", kind="solar") == []
    assert listing("2026-08-12T17:45:51", "2026-08-13", kind="solar") == [rows[2]]


def test_filter_by_hybrid_class_and_report_missing_coverage():
    rows = listing("2023-01-01", "2028-01-01", kind="solar", classification="hybrid")
    assert len(rows) == 1 and rows[0]["utc"].startswith("2023-04-20")
    with pytest.raises(ValueError, match="2001–2100"):
        listing("1900-01-01", "1901-01-01")
    with pytest.raises(RuntimeError, match="SPICE"):
        listing("2023-01-01", "2028-01-01", visibleOnly=True)
    flag = Event()
    flag.set()
    with pytest.raises(EventSearchCancelled):
        listing("2023-01-01", "2028-01-01", cancel=flag)


def test_refine_only_current_page_but_do_not_remove_distant_events():
    requests = []

    def search(_request_id, _observer, _generation, start, end, **_kwargs):
        requests.append(start + (end - start) / 2)
        return SimpleNamespace(event_exists=False, locally_visible=False, greatest_utc=None)

    searcher = SimpleNamespace(search_solar=search, search_lunar=search)
    rows = listing("2026-01-01", "2031-01-01", searcher=searcher, provider=object(), offset=3, limit=2)
    assert len(rows) >= 20
    assert len(requests) == 2
    assert [at.isoformat() for at in requests] == [row["globalUtc"] for row in rows[3:5]]
    assert all(row["visible"] is False for row in rows[3:5])
    assert "visible" not in rows[2] and "visible" not in rows[5]


@pytest.fixture(scope="module")
def science():
    from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets

    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    adapter = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        yield adapter
    finally:
        adapter.close()


def test_dallas_local_solar_contacts_and_delhi_retains_global_event(science):
    searcher = AstronomicalEventSearcher(science)
    common = dict(searcher=searcher, provider=science, kind="solar")
    known, = listing("2024-04-01", "2024-04-30", **common, observer=DALLAS, visibleOnly=True)
    assert known["globalUtc"] == "2024-04-08T18:17:15+00:00"
    assert known["localUtc"].startswith("2024-04-08T18:42")
    assert known["classification"] == known["localClassification"] == "total"
    assert [contact["name"] for contact in known["contacts"]] == ["C1", "C2", "C3", "C4"]
    elsewhere, = listing("2024-04-01", "2024-04-30", **common, observer=DELHI)
    assert elsewhere["classification"] == "total" and elsewhere["visible"] is False
    assert elsewhere["utc"] == elsewhere["globalUtc"]
    assert listing("2024-04-01", "2024-04-30", **common, observer=DELHI, visibleOnly=True) == []


def test_solar_overlap_uses_the_occulted_part_not_the_whole_sun():
    import math
    from terralab3d.domain.eclipses.visibility import solar_overlap_points

    def body(alt, radius):
        alt = math.radians(alt)
        return SimpleNamespace(direction_enu=(0, math.sin(alt), math.cos(alt)), angular_radius_deg=radius)

    sun = body(0.10, 0.25)
    moon = body(-0.25, 0.25)
    # El Sol surt però la intersecció de tots dos discos queda completament tapada.
    assert max(alt for _, alt in solar_overlap_points(sun, moon)) < 0.02
    assert solar_overlap_points(sun, body(-0.41, 0.25)) == ()


TARRAGONA = ScientificObserver(41.1189, 1.2445, 50)
BARCELONA = ScientificObserver(41.3870, 2.1700, 20)
PRIORAT = ScientificObserver(41.212403, 0.807272, 378.5)


def terrain(observer, elevation, *, mask=lambda _: True):
    import numpy as np
    from terralab3d.application.apparent_trajectory import VisibilityHorizon
    from terralab3d.domain.horizon.models import HorizonProfile, HorizonQuality
    from terralab3d.domain.identifiers import ResourceId

    valid = np.array([mask(az) for az in range(360)], dtype=np.uint8)
    zeros = np.zeros(360, dtype=np.float32)
    return VisibilityHorizon(HorizonProfile(
        resource_id=ResourceId("horizon.eclipsi"), version=1, content_key="eclipsi-test",
        source_ids=("relleu-sintetic",), source_fingerprint="eclipsi-test", observer_generation=1,
        latitude_deg=observer.latitude_deg, longitude_deg=observer.longitude_deg,
        terrain_elevation_m=observer.elevation_m, eye_elevation_m=observer.elevation_m,
        visible_radius_m=25000, azimuth_start_deg=0, angular_step_deg=1,
        horizon_elevation_deg=np.array([elevation(az) for az in range(360)], dtype=np.float32),
        occluder_distance_m=zeros, occluder_height_m=zeros, valid_mask=valid,
        quality=HorizonQuality.REAL if valid.all() else HorizonQuality.PARTIAL_DEM,
        resolved_fraction=float(valid.mean()),
    ), 0, require_terrain=True)


def directory(science, observer, start, end, horizon=None, **options):
    from terralab3d.application.sky_event_queries import SkyEventQueries

    return SkyEventQueries(science, lambda: []).query(
        {"mode": "eclipse", "startUtc": utc(start).isoformat(), "endUtc": utc(end).isoformat(),
         "visibleOnly": True, **options}, observer, 1, Event(), horizon,
    )


def test_2026_totality_last_one_minute_and_local_classification(science):
    dates = ("2026-08-12", "2026-08-13")
    row, = directory(science, TARRAGONA, *dates)["rows"]
    assert row["visibleClassification"] == "total"
    c1, c2, c3, c4 = row["contacts"]
    assert [c["name"] for c in (c1, c2, c3, c4)] == ["C1", "C2", "C3", "C4"]
    # ServiAstro (UB): 20:29:25 i 20:30:25 CEST. El conjunt mínim SPICE
    # no incorpora el marc terrestre d'alta precisió ni correcció del limbe.
    for contact, published in [(c2, "2026-08-12T18:29:25"), (c3, "2026-08-12T18:30:25")]:
        assert abs((datetime.fromisoformat(contact["utc"]) - utc(published)).total_seconds()) < 20
    assert row["navigationUtc"] == row["localUtc"] != row["globalUtc"]
    assert row["eclipseDurationSeconds"] == round((datetime.fromisoformat(c4["utc"]) - datetime.fromisoformat(c1["utc"])).total_seconds())
    assert row["eclipseTotalitySeconds"] == round((datetime.fromisoformat(c3["utc"]) - datetime.fromisoformat(c2["utc"])).total_seconds())
    assert row["eclipseObscuration"] == 1
    assert 3.8 < row["eclipseAppearance"]["sunAltitudeDeg"] < 4.7

    partial, = directory(science, BARCELONA, *dates, classification="partial")["rows"]
    assert partial["classification"] == "total"  # tipus mundial, no el que veu Barcelona
    assert partial["visibleClassification"] == "partial"
    assert 0.99 < partial["eclipseObscuration"] < 1
    assert "eclipseTotalitySeconds" not in partial
    assert partial["eclipseAppearance"]["centerOffsetRatio"] > 0
    assert directory(science, BARCELONA, *dates, classification="total")["rows"] == []


def test_ridge_hides_totality_but_navigation_lands_in_visible_partial_phase(science):
    def ridge(az):
        return 5 if 280 <= az <= 300 else 0

    dates = ("2026-08-12", "2026-08-13")
    horizon = terrain(TARRAGONA, ridge)
    row, = directory(science, TARRAGONA, *dates, horizon)["rows"]
    assert row["localClassification"] == "total" and row["visibleClassification"] == "partial"
    assert row["visibilityBasis"] == "terrain-sampled"
    assert row["navigationUtc"] < row["localUtc"]
    assert any(span["startUtc"] <= row["navigationUtc"] <= span["endUtc"] for span in row["visibleSpans"])
    contacts = {contact["name"]: contact["visible"] for contact in row["contacts"]}
    assert contacts == {"C1": True, "C2": False, "C3": False, "C4": False}
    assert row["totalityTerrainOccluded"] is True
    assert directory(science, TARRAGONA, *dates, horizon, classification="total")["rows"] == [row]
    assert directory(science, TARRAGONA, *dates, horizon, classification="partial")["rows"] == []

    masked = terrain(TARRAGONA, lambda _: 0, mask=lambda az: not 240 <= az <= 320)
    assert directory(science, TARRAGONA, *dates, masked)["rows"] == []
    unknown, = directory(science, TARRAGONA, *dates, masked, visibleOnly=False)["rows"]
    assert unknown["localVisibility"] == "unavailable" and "navigationUtc" not in unknown



def test_total_eclipse_entirely_hidden_by_terrain_is_a_non_navigable_local_result(science):
    dates = ("2026-08-12", "2026-08-13")
    closed = terrain(TARRAGONA, lambda _: 45)
    assert directory(science, TARRAGONA, *dates, closed)["rows"] == []
    row, = directory(science, TARRAGONA, *dates, closed, includeTerrainHiddenTotal=True, classification="total")["rows"]
    assert row["localClassification"] == "total"
    assert row["visible"] is False
    assert row["localVisibility"] == "terrain-occluded-total"
    assert row["localEndsUtc"] > row["localUtc"]
    assert "navigationUtc" not in row
    assert row["eclipseObscuration"] == 1
    assert row["eclipseTotalitySeconds"] > 0
    assert directory(science, TARRAGONA, *dates, closed, includeTerrainHiddenTotal=True, classification="partial")["rows"] == []
    # Un eclipsi total mundial però parcial localment no entra per l'excepció.
    assert directory(science, BARCELONA, *dates, closed, includeTerrainHiddenTotal=True)["rows"] == []


def test_priorat_global_lunar_below_horizon_and_solar_only_partial(science):
    terrain_closed = terrain(PRIORAT, lambda _: 90)
    dates = ("2027-07-18", "2027-07-19")
    geom, = directory(science, PRIORAT, *dates, visibleOnly=False)["rows"]
    assert geom["localVisibility"] == "below-horizon"
    assert "navigationUtc" not in geom
    assert directory(science, PRIORAT, *dates, includeTerrainHiddenTotal=True)["rows"] == []
    partial, = directory(science, PRIORAT, "2027-08-02", "2027-08-03")["rows"]
    assert partial["classification"] == "total" and partial["visibleClassification"] == "partial"
    assert partial["navigationUtc"].startswith("2027-08-02T08:56")
    assert directory(science, PRIORAT, "2027-08-02", "2027-08-03", terrain_closed)["rows"] == []



def test_lunar_metrics_use_shadow_area_and_lunar_contacts(science):
    total, = directory(science, TARRAGONA, "2022-05-16", "2022-05-17", visibleOnly=False)["rows"]
    assert total["localClassification"] == "total"
    assert total["eclipseObscuration"] == 1
    assert total["eclipseDurationSeconds"] > total["eclipseTotalitySeconds"] > 3600
    partial, = directory(science, TARRAGONA, "2024-09-18", "2024-09-19", visibleOnly=False)["rows"]
    assert partial["localClassification"] == "partial"
    assert 0.03 < partial["eclipseObscuration"] < 0.06
    assert "eclipseTotalitySeconds" not in partial
    assert "sunAltitudeDeg" not in partial["eclipseAppearance"]


def test_include_ongoing_local_event_after_its_world_maximum(science):
    row, = directory(science, TARRAGONA, "2026-08-12T18:40:00", "2026-08-13")["rows"]
    assert row["localClassification"] == "total" and row["visibleClassification"] == "partial"
    assert row["navigationUtc"] == "2026-08-12T18:40:00+00:00"
