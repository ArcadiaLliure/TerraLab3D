"""Contracte, casos sintètics i fites de referència SPICE (passos 32–36)."""
import math
import threading
from datetime import datetime, timezone

import pytest

from terralab3d.application.ephemeris_events import EphemerisEvents, instant
from terralab3d.domain.eclipses.temporal import (
    EventSearchCancelled, angular_crossings, sampled_extrema,
)
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets

DALLAS = ScientificObserver(32.78, -96.80, 130)
DELHI = ScientificObserver(28.61, 77.21, 217)


def query(service, mode, start, end, observer=DALLAS, cancel=None, horizon_at=None, **options):
    return service.query(
        {"mode": mode, "startUtc": start + "T00:00:00Z", "endUtc": end + "T00:00:00Z", **options},
        observer, 1, cancel or threading.Event(), horizon_at,
    )


def test_minima_do_not_report_monotonic_edges_and_refine_multiple_windows():
    values = sampled_extrema(lambda t: ((t-2.2)*(t-6.8))**2, list(range(10)), 0.001, None)
    assert values == pytest.approx([2.2, 6.8], abs=0.001)
    assert sampled_extrema(lambda t: t, list(range(10)), 0.001, None) == []


def test_angular_root_across_wrap_but_not_in_the_opposite_direction():
    samples = list(range(0, 360, 10))
    angle = lambda t: (t + 12.3) % 360
    assert angular_crossings(angle, samples, 0, 0.001, None) == pytest.approx([347.7], abs=0.001)
    assert angular_crossings(angle, samples, 180, 0.001, None) == pytest.approx([167.7], abs=0.001)


def test_cancel_before_using_data_and_reject_invalid_interval():
    event = threading.Event()
    event.set()
    with pytest.raises(EventSearchCancelled):
        sampled_extrema(lambda _: pytest.fail("No es pot avaluar després de cancel·lar"), [0, 1], 0.001, event)
    with pytest.raises(ValueError, match="zona"):
        instant("2025-01-01T00:00:00")


@pytest.fixture(scope="module")
def science():
    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    adapter = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        yield EphemerisEvents(adapter)
    finally:
        adapter.close()


def test_moon_phases_and_apsides(science):
    # USNO: https://aa.usno.navy.mil/data/MoonPhases
    result = query(science, "body", "2025-01-01", "2025-02-01", body="moon")
    times = {event["kind"]: instant(event["utc"]) for event in result["rows"]}
    for kind, at in {
        "first-quarter": "2025-01-06T23:56Z", "full-moon": "2025-01-13T22:27Z",
        "last-quarter": "2025-01-21T20:31Z", "new-moon": "2025-01-29T12:36Z",
    }.items():
        assert abs((times[kind] - instant(at)).total_seconds()) < 120
    distances = {event["kind"]: event["value"] for event in result["rows"]}
    assert 360_000 < distances["perigee"] < distances["apogee"] < 410_000
    assert result["reference"] == "geocentric-ecliptic-j2000"


@pytest.mark.parametrize("body,start,end,kind,day", [
    ("mars", "2025-01-01", "2025-02-01", "opposition", "2025-01-16"),
    ("venus", "2025-01-01", "2025-02-01", "elongation-east", "2025-01-10"),
    ("mercury", "2025-03-01", "2025-03-31", "elongation-east", "2025-03-08"),
])
def test_body_event(science, body, start, end, kind, day):
    event, = query(science, "body", start, end, body=body)["rows"]
    assert event["kind"] == kind and event["utc"].startswith(day)


def test_body_pagination_and_order(science):
    page = query(science, "body", "2025-01-01", "2025-04-01", body="moon")
    assert len(page["rows"]) == 8 and page["nextOffset"] == 8
    later = query(science, "body", "2025-01-01", "2025-04-01", body="moon", offset=8)
    assert page["rows"][-1]["utc"] < later["rows"][0]["utc"]


def test_apparent_pair_and_preview_use_same_spice_observer(science):
    events = query(science, "pair", "2024-04-08", "2024-04-09", bodyA="sun", bodyB="moon")
    event, = events["rows"]
    assert event["kind"] == "occultation" and event["value"] < 0.05
    assert event["utc"].startswith("2024-04-08T18:42")
    result = query(science, "preview", "2024-04-08", "2024-04-09", actors=["sun", "moon"], animated=True)
    assert len(result["frames"]) == 9
    for frame in result["frames"]:
        assert [x["id"] for x in frame] == ["sun", "moon"]
        assert all(math.isclose(math.hypot(*x["direction"]), 1.0) for x in frame)


def test_static_actor_wrap_and_no_cartesian_query(science):
    sun = science.provider.event_ephemeris(instant("2025-03-20T09:00Z"), DALLAS, ("sun",)).bodies[0]
    x, y, z = sun.direction_icrf
    fixed = {"id": "test-equinocci", "raDeg": math.degrees(math.atan2(y, x)) % 360, "decDeg": math.degrees(math.asin(z))}
    result = query(science, "pair", "2025-03-19", "2025-03-21", bodyA="sun", fixed=fixed)
    event, = result["rows"]
    assert event["kind"] == "occultation" and event["actors"] == ("sun", "test-equinocci")
    assert abs((instant(event["utc"]) - instant("2025-03-20T09:00Z")).total_seconds()) < 3


def test_eclipses_reuse_contacts_and_distinguish_visibility(science):
    solar, = query(science, "eclipse", "2024-04-01", "2024-04-30", kind="solar", visibleOnly=True)["rows"]
    assert solar["utc"].startswith("2024-04-08T18:42") and solar["classification"] == "total"
    assert [contact["name"] for contact in solar["contacts"]] == ["C1", "C2", "C3", "C4"]
    lunar, = query(science, "eclipse", "2025-03-01", "2025-03-31", kind="lunar", visibleOnly=True)["rows"]
    assert lunar["classification"] == "total"
    assert abs((instant(lunar["utc"]) - datetime(2025, 3, 14, 6, 59, tzinfo=timezone.utc)).total_seconds()) < 120
    assert query(science, "eclipse", "2025-03-01", "2025-03-31", DELHI, kind="lunar", visibleOnly=True)["rows"] == []
    hidden, = query(science, "eclipse", "2024-04-01", "2024-04-30", kind="solar", horizon_at=lambda _: 89)["rows"]
    assert not hidden["visible"] and hidden["visibilityBasis"] == "terrain-sampled"


def test_invalid_unsupported_body_and_cancelled_query(science):
    with pytest.raises(ValueError, match="fites pròpies"):
        query(science, "body", "2025-01-01", "2025-02-01", body="sun")
    flag = threading.Event()
    flag.set()
    with pytest.raises(EventSearchCancelled):
        query(science, "body", "2025-01-01", "2025-02-01", cancel=flag, body="moon")


def test_pair_no_eclipse_far_from_threshold_and_cache(science):
    event = query(science, "pair", "2024-04-04", "2024-04-05", bodyA="sun", bodyB="moon", kind="occultation")
    assert event["rows"] == []
    before = science.body_cache_hits
    query(science, "body", "2025-01-03", "2025-01-10", body="moon")
    same = query(science, "body", "2025-01-03", "2025-01-10", DELHI, body="moon")
    assert same["rows"] and science.body_cache_hits == before + 1


def test_ephemeris_bridge_cancel_and_two_independent_views():
    import asyncio
    from contextvars import ContextVar

    from terralab3d.infrastructure.ephemeris_query_bridge import EphemerisQueryBridge

    class Bridge:
        client = ContextVar("client")
        sent = []

        @property
        def current_client_id(self):
            return self.client.get()

        def on(self, name, handler):
            pass

        def on_disconnect(self, handler):
            pass

        async def send_view(self, payload):
            self.sent.append((self.client.get(), payload["requestId"], payload["status"]))

    class Service:
        def query(self, data, observer, generation, cancel, horizon):
            if data["requestId"] == "old":
                cancel.wait(2)
                if cancel.is_set():
                    raise EventSearchCancelled()
            return {"rows": []}

    async def run():
        bridge = Bridge()
        handler = EphemerisQueryBridge(bridge, Service(), lambda: DALLAS, lambda: 1, lambda: None)
        bridge.client.set("viewer-a")
        await handler.request({"requestId": "old", "channel": "search", "mode": "body"})
        await asyncio.sleep(0)
        bridge.client.set("viewer-b")
        await handler.request({"requestId": "other", "channel": "search", "mode": "body"})
        # El cancel d'una altra connexió no pot aturar la petició de b.
        await handler.cancel({"requestId": "old", "channel": "search"})
        bridge.client.set("viewer-a")
        await handler.request({"requestId": "new", "channel": "search", "mode": "body"})
        await asyncio.wait_for(asyncio.gather(*handler.tasks), timeout=3)
        assert sorted(bridge.sent) == [("viewer-a", "new", "ok"), ("viewer-b", "other", "ok")]
        assert not handler.active
        await handler.close()

    asyncio.run(run())
