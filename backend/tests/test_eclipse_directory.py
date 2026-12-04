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
