"""Trànsits solars i ocultacions lunars: contactes, relleu i contrast SPICE."""
import math
import threading
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.disc_events import (
    DiscEvents, LUNAR_OCCULTATION, SOLAR_TRANSIT, _Disc, _Pair, _overlap,
)
from terralab3d.application.ephemeris_events import instant
from terralab3d.application.sky_event_queries import EphemerisResourcesUnavailable, SkyEventQueries
from terralab3d.domain.eclipses.models import ApparentEventBody, AstronomicalEventEphemeris, GeometryQuality
from terralab3d.domain.eclipses.temporal import EventSearchCancelled
from terralab3d.domain.horizon.models import HorizonProfile, HorizonQuality
from terralab3d.domain.identifiers import ResourceId
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets

START = datetime(2026, 12, 4, tzinfo=timezone.utc)
OBS = ScientificObserver(41.38, 2.17, 25)


def vector(ra, dec=0):
    a, d = math.radians(ra), math.radians(dec)
    return math.cos(a) * math.cos(d), math.sin(a) * math.cos(d), math.sin(d)


def enu(az, alt):
    a, h = math.radians(az), math.radians(alt)
    return math.sin(a) * math.cos(h), math.sin(h), math.cos(a) * math.cos(h)


class SyntheticSky:
    kernel_generation = "synthetic-1"

    def __init__(self, *, night=False, moon_back=False, epoch=START, sunset_hour=None):
        self.epoch = epoch
        self.night = night
        self.moon_back = moon_back
        self.sunset_hour = sunset_hour

    def event_ephemeris(self, t, observer, ids, *, include_body_orientation=False):
        hours = (t - self.epoch).total_seconds() / 3600
        alt = 25.0
        az = 180.0 + (hours - 12) * 10
        sun_alt = (self.sunset_hour - hours if self.sunset_hour is not None
                   else -10 if self.night else alt)
        directions = {"moon": (355 + hours * 0.6, 0.05, 0.25, 1e5 if not self.moon_back else 3e8),
                      "venus": (2.2, 0, 0.01, 4e7), "sun": (0, 25, 0.26, 1.5e8)}
        bodies = tuple(
            ApparentEventBody(key, 0, vector(ra, dec), enu(az, max(-89.0, min(89.0, sun_alt)) if key == "sun" else alt),
                              dist, rad, alt, 1)
            for key, (ra, dec, rad, dist) in directions.items() if key in ids
        )
        return AstronomicalEventEphemeris(
            t, observer.latitude_deg, observer.longitude_deg, observer.elevation_m,
            self.kernel_generation, "synthetic", GeometryQuality.SCIENTIFIC, bodies,
            icrf_to_wire_enu=((1, 0, 0), (0, 0, 1), (0, 1, 0)),
        )

    def geocentric_event_vectors(self, t, ids):
        return {key: (0, 0, 1.5e8) if key == "sun" else (5e7, 0, 0) for key in ids}


def request(service, kind, start="2026-12-04", end="2026-12-05", observer=OBS, horizon=None, **options):
    return service.query(
        {"mode": "discover", "kind": kind, "startUtc": start + "T00:00:00Z",
         "endUtc": end + "T00:00:00Z", **options},
        observer, 1, threading.Event(), horizon,
    )


def test_order_of_depth_and_grazing_contacts():
    def pose(t):
        return _Disc(vector(t / 100, 0.249), enu(0, 20), 0.25, 1), _Disc(vector(0), enu(0, 20), 0.01, 2)

    event = _overlap(_Pair("moon", "venus", "Venus"), pose, -100, 100, threading.Event())
    assert event is not None
    assert len(event.contacts) == 2  # solapament parcial, dos contactes externs
    assert _overlap(event.pair, lambda t: pose(t)[::-1], -100, 100, threading.Event()) is None

    def misses(t):
        fore, back = pose(t)
        return replace(fore, equatorial=vector(t / 100, 0.261)), back

    assert _overlap(event.pair, misses, -100, 100, threading.Event()) is None


def ridge(elevations):
    zeros = np.zeros(360, dtype=np.float32)
    return VisibilityHorizon(HorizonProfile(
        resource_id=ResourceId("horizon.test"), version=1, content_key="disc-test",
        source_ids=("relleu-sintetic",), source_fingerprint="relleu-sintetic", observer_generation=1,
        latitude_deg=OBS.latitude_deg, longitude_deg=OBS.longitude_deg, terrain_elevation_m=25,
        eye_elevation_m=25, visible_radius_m=25000, azimuth_start_deg=0, angular_step_deg=1,
        horizon_elevation_deg=elevations, occluder_distance_m=zeros, occluder_height_m=zeros,
        valid_mask=np.ones(360, dtype=np.uint8), quality=HorizonQuality.REAL, resolved_fraction=1.0,
    ), 0)


def test_partial_local_horizon_preserves_lunar_occultation_by_day():
    service = SkyEventQueries(SyntheticSky(), lambda: None)
    daytime = {"includeDaytimeLunarOccultations": True}
    assert not request(service, LUNAR_OCCULTATION)["rows"]
    all_open = request(service, LUNAR_OCCULTATION, **daytime)
    event, = all_open["rows"]
    assert event["actors"] == ("moon", "venus")
    assert event["daylight"] is True
    assert event["utc"] == event["contacts"][0]["utc"]
    assert all(c["visible"] for c in event["contacts"])
    assert all_open["stellarCatalogAvailable"] is False
    elevations = np.zeros(360, dtype=np.float32)
    elevations[170:181] = 45
    visible, = request(service, LUNAR_OCCULTATION, horizon=ridge(elevations), **daytime)["rows"]
    assert [c["visible"] for c in visible["contacts"]] == [False, False, True, True]
    assert visible["utc"] == visible["contacts"][2]["utc"]
    assert len(visible["visibleSpans"]) == 1
    partial = ridge(elevations)
    no_dem = VisibilityHorizon(replace(partial.profile, valid_mask=np.zeros(360, dtype=np.uint8)), 0)
    recovered, = request(service, LUNAR_OCCULTATION, horizon=no_dem, **daytime)["rows"]
    assert recovered["visibilityBasis"] == "geometric"
    assert all(c["visible"] for c in recovered["contacts"])
    assert not request(service, LUNAR_OCCULTATION, horizon=ridge(np.full(360, 45, np.float32)), **daytime)["rows"]
    assert not request(SkyEventQueries(SyntheticSky(moon_back=True), lambda: None), LUNAR_OCCULTATION, **daytime)["rows"]


def test_stellar_catalog_dark_and_pagination():
    # ENU sintètic: el punt estel·lar queda en altura positiva amb aquesta declinació.
    stars = [{"key": "brillant", "main_id": "Estrella de prova", "ra": 2.5, "dec": 0.15, "v": 2.1},
             {"key": "feble", "main_id": "Estrella feble", "ra": 2.5, "dec": 0.15, "v": 10.1}]
    service = SkyEventQueries(SyntheticSky(night=True), lambda: None, lambda: stars)
    event, = request(service, LUNAR_OCCULTATION, actor="Estrella")["rows"]
    assert event["actors"] == ("moon", "star:brillant")
    assert event["fixedActors"] == ({"id": "star:brillant", "raDeg": 2.5, "decDeg": 0.15},)
    assert event["daylight"] is False
    assert [phase["name"] for phase in event["contacts"]] == ["Desaparició", "Reaparició"]
    first = request(service, LUNAR_OCCULTATION, limit=1)
    second = request(service, LUNAR_OCCULTATION, limit=1, offset=first["nextOffset"])
    assert first["rows"][0]["utc"] < second["rows"][0]["utc"]


def test_rejects_bad_intervals_and_honours_cancel():
    service = DiscEvents(SyntheticSky(), lambda: pytest.fail("No es pot consultar SIMBAD"))
    cancel = threading.Event()
    cancel.set()
    data = {"kind": LUNAR_OCCULTATION, "startUtc": "2026-12-04T00:00:00Z", "endUtc": "2026-12-05T00:00:00Z"}
    with pytest.raises(EventSearchCancelled):
        service.query(data, OBS, cancel, VisibilityHorizon(None, 0))
    with pytest.raises(ValueError, match="interval"):
        service.query({**data, "endUtc": "2048-01-01T00:00:00Z"}, OBS, cancel, VisibilityHorizon(None, 0))


@pytest.fixture(scope="module")
def science():
    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    adapter = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        yield SkyEventQueries(adapter, lambda: None)
    finally:
        adapter.close()


@pytest.mark.parametrize("start,end,observer,id,reference,tolerance", [
    ("2019-11-11", "2019-11-12", ScientificObserver(32.78, -96.80, 130), "mercury",
     ("2019-11-11T12:35Z", "2019-11-11T18:04Z"), 180),
    ("2012-06-05", "2012-06-07", ScientificObserver(21.31, -157.85, 40), "venus",
     ("2012-06-05T22:09Z", "2012-06-06T04:49Z"), 480),
])
def test_solar_transits_against_gsfc_utc_dates(science, start, end, observer, id, reference, tolerance):
    # Contactes d'extrem NASA/GSFC (geocèntrics i arrodonits al minut).
    # La tolerància també admet la paral·laxi; no és homologació local.
    row, = request(science, SOLAR_TRANSIT, start, end, observer)["rows"]
    assert row["actors"] == (id, "sun")
    assert row["daylight"] is True
    assert len(row["contacts"]) == 4
    if id == "mercury":
        assert [c["visible"] for c in row["contacts"]] == [False, False, True, True]
    for contact, expected in zip((row["contacts"][0], row["contacts"][-1]), reference, strict=True):
        assert abs((instant(contact["utc"]) - instant(expected)).total_seconds()) < tolerance


def test_tarragona_2032_present_in_long_window(science):
    rows = request(science, SOLAR_TRANSIT, "2026-12-04", "2046-12-04", OBS)["rows"]
    assert any(row["actors"][0] == "mercury" and row["utc"].startswith("2032-11-13") for row in rows)


def test_saturn_lunar_occultation_at_greenwich(science):
    observer = ScientificObserver(51.4779, -0.0015, 46)
    result = request(science, LUNAR_OCCULTATION, "2024-08-21", "2024-08-22", observer, actor="Saturn")
    if "saturn" in result["unavailableActors"] and not result["rows"]:
        pytest.skip("El nucli actiu de Saturn no cobreix la data de contrast")
    event, = result["rows"]
    assert event["actors"] == ("moon", "saturn")
    # BAA publica la desaparició i reaparició a Greenwich: 03:28.7 i 04:21.2 UT.
    # Comparació amb el punt mig del parell de contactes de cada transició.
    ticks = [instant(phase["utc"]).timestamp() for phase in event["contacts"]]
    assert len(ticks) == 4
    for actual, expected in zip(((ticks[0] + ticks[1]) / 2, (ticks[2] + ticks[3]) / 2),
                                ("2024-08-21T03:28:42Z", "2024-08-21T04:21:12Z"), strict=True):
        assert abs(actual - instant(expected).timestamp()) < 120


def test_local_event_not_shared_between_greenwich_and_sydney(science):
    observer = ScientificObserver(-33.87, 151.21, 20)
    result = request(science, LUNAR_OCCULTATION, "2024-08-21", "2024-08-22", observer, actor="Saturn")
    if "saturn" in result["unavailableActors"] and not result["rows"]:
        pytest.skip("El nucli actiu de Saturn no cobreix la data de contrast")
    assert result["rows"] == []


def test_window_boundary_returns_lunar_event_once():
    from terralab3d.application.disc_events import _WINDOW

    # L'esdeveniment cavalca una frontera de dos finestrals de 14 dies.
    boundary = datetime.fromtimestamp((int(START.timestamp()) // _WINDOW) * _WINDOW, timezone.utc)
    service = SkyEventQueries(SyntheticSky(night=True, epoch=boundary - timedelta(hours=12)), lambda: None)
    hour = boundary.isoformat()
    start, end = ((boundary + timedelta(days=delta)).isoformat() for delta in (-1, 1))
    horizon = VisibilityHorizon(None, 0)

    def between(lo, hi):
        return service.discs.query({"kind": LUNAR_OCCULTATION, "startUtc": lo, "endUtc": hi},
                                   OBS, threading.Event(), horizon)["rows"]

    whole, = between(start, end)
    early, = between(start, hour)
    late, = between(hour, end)
    assert whole["actors"] == early["actors"] == late["actors"]
    assert len({c["utc"] for c in whole["contacts"]}) == 4
    assert {c["utc"] for c in early["contacts"]} == {c["utc"] for c in late["contacts"]}
    assert any(c["visible"] is None for c in early["contacts"])


def test_summary_merges_lunar_event_without_duplicate():
    def no_ngc():
        raise FileNotFoundError()

    service = SkyEventQueries(SyntheticSky(night=True), no_ngc, lambda: [])
    rows = request(service, "all", notableOnly=True)["rows"]
    assert sum(row["kind"] == LUNAR_OCCULTATION for row in rows) == 1
    assert not any(row["actors"] == ("moon", "venus") and row["kind"] == "occultation" for row in rows)
    assert [row["utc"] for row in rows] == sorted(row["utc"] for row in rows)


def test_51_piscium_rejected_at_reported_observer(science):
    observer = ScientificObserver(41.212403, 0.807272, 378.5)
    # SIMBAD ICRS J2000: 00h32m23.77894s, +06°57′19.7473″; V=5.679.
    stars = [{"key": "51-psc", "main_id": "* 51 Psc",
              "ra": 15 * (32/60 + 23.7789405384/3600),
              "dec": 6 + 57/60 + 19.747317924/3600, "v": 5.679}]

    def no_ngc():
        raise FileNotFoundError()

    assert science.provider is not None
    t = instant("2026-12-18T09:26:07Z")
    snapshot = science.provider.event_ephemeris(t, observer, ("moon",), include_body_orientation=False)
    moon = snapshot.bodies[0]
    assert moon.altitude_deg == pytest.approx(-29.07, abs=0.15)
    assert snapshot.icrf_to_wire_enu is not None
    projected = np.asarray(snapshot.icrf_to_wire_enu) @ np.asarray(moon.direction_icrf)
    assert projected == pytest.approx(moon.direction_enu, abs=1e-10)
    service = SkyEventQueries(science.provider, no_ngc, lambda: stars)
    for kind in (LUNAR_OCCULTATION, "all"):
        result = request(service, kind, "2026-12-18", "2026-12-19", observer, actor="51 Psc",
                         includeDaytimeLunarOccultations=True)
        assert result["rows"] == []


def test_resident_terrain_requires_confirmed_sector_without_rejecting_flat_dem():
    service = SkyEventQueries(SyntheticSky(night=True), lambda: None)
    no_profile = VisibilityHorizon(None, 0, require_terrain=True)
    with pytest.raises(EphemerisResourcesUnavailable, match="perfil de relleu"):
        request(service, LUNAR_OCCULTATION, horizon=no_profile)

    profile = ridge(np.zeros(360, dtype=np.float32)).profile
    confirmed = VisibilityHorizon(profile, 0, require_terrain=True)
    row, = request(service, LUNAR_OCCULTATION, horizon=confirmed)["rows"]
    assert row["visibilityBasis"] == "terrain-sampled"

    assert profile is not None
    mask = np.ones(360, dtype=np.uint8)
    mask[165:195] = 0
    partial = VisibilityHorizon(replace(profile, quality=HorizonQuality.PARTIAL_DEM, valid_mask=mask),
                                0, require_terrain=True)
    result = request(service, LUNAR_OCCULTATION, horizon=partial)
    assert result["rows"] == []
    assert result["terrainCoverage"] == "partial"


def test_sunset_preserves_only_the_visible_part_after_sunset():
    service = SkyEventQueries(SyntheticSky(sunset_hour=12), lambda: None)
    sunset = START + timedelta(hours=12)
    full, = request(service, LUNAR_OCCULTATION, includeDaytimeLunarOccultations=True)["rows"]
    filtered, = request(service, LUNAR_OCCULTATION)["rows"]
    assert full["daylight"] is True and instant(full["utc"]) < sunset
    assert filtered["daylight"] is False and instant(filtered["utc"]) > sunset
    assert abs((instant(filtered["visibleSpans"][0]["startUtc"]) - sunset).total_seconds()) < 2
    assert [c["visible"] for c in filtered["contacts"]] == [False, False, True, True]
    # Si el relleu tapa només la part nocturna, l'ocultació no es recomana.
    elevations = np.zeros(360, dtype=np.float32)
    elevations[180:] = 45
    assert not request(service, LUNAR_OCCULTATION, horizon=ridge(elevations))["rows"]


def test_overview_never_includes_daytime_lunar_occultations():
    def no_ngc():
        raise FileNotFoundError()

    service = SkyEventQueries(SyntheticSky(), no_ngc, lambda: [])
    assert not any(row["kind"] == LUNAR_OCCULTATION for row in
                   request(service, "all", channel="overview-events", notableOnly=True)["rows"])
    assert not any(row["kind"] == LUNAR_OCCULTATION for row in
                   request(service, "all", channel="search")["rows"])
    assert not any(row["kind"] == LUNAR_OCCULTATION for row in
                   request(service, "all", channel="overview-events", includeDaytimeLunarOccultations=True)["rows"])
    event, = (row for row in request(service, "all", channel="search", includeDaytimeLunarOccultations=True)["rows"]
              if row["kind"] == LUNAR_OCCULTATION)
    assert event["daylight"] is True


def test_44_cap_defaults_to_the_part_after_sunset(science):
    observer = ScientificObserver(41.212403, 0.807272, 378.5)
    # SIMBAD, HIP 107232 (ICRS J2000), https://simbad.idia.ac.za/simbad/sim-id?Ident=HIP+107232
    star = {"key": "44-cap", "main_id": "* 44 Cap",
            "ra": 15 * (21 + 43/60 + 4.3970602416/3600),
            "dec": -(14 + 23/60 + 58.957012860/3600), "v": 5.879}

    def no_ngc():
        raise FileNotFoundError()

    assert science.provider is not None
    service = SkyEventQueries(science.provider, no_ngc, lambda: [star])
    kwargs = {"start": "2026-12-14", "end": "2026-12-15", "observer": observer, "actor": "44 Cap"}
    summary, = request(service, "all", channel="overview-events", **kwargs)["rows"]
    for kind in ("all", LUNAR_OCCULTATION):
        night, = request(service, kind, **kwargs)["rows"]
        assert night["utc"] == summary["utc"]
        assert night["daylight"] is False
        assert night["utc"].startswith("2026-12-14T16:55")
        event, = request(service, kind, includeDaytimeLunarOccultations=True, **kwargs)["rows"]
        assert event["daylight"] is True
        assert abs((instant(event["utc"]) - instant("2026-12-14T15:38:25Z")).total_seconds()) < 2
