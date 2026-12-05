"""Contracte i geometria de la descoberta automàtica d'efemèrides."""

import math
import threading
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.observable_positions import ObservablePositionService
from terralab3d.application.sky_event_queries import SkyEventQueries
from terralab3d.domain.horizon.models import HorizonProfile, HorizonQuality
from terralab3d.domain.identifiers import ResourceId

from terralab3d.application.automatic_ephemerides import AutomaticEphemerides, _cone_bounds
from terralab3d.domain.eclipses.models import ApparentEventBody, AstronomicalEventEphemeris, GeometryQuality
from terralab3d.domain.eclipses.temporal import EventSearchCancelled
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject

START = datetime(2026, 12, 4, tzinfo=timezone.utc)
OBS = ScientificObserver(41.38, 2.17, 25)


def vector(ra, dec=0):
    r, d = math.radians(ra), math.radians(dec)
    return math.cos(d) * math.cos(r), math.cos(d) * math.sin(r), math.sin(d)


def target(ident, ra, dec=0, label=None):
    return ObservableObject(
        ident, ObservableFamily.DEEP_SKY, label or ident,
        right_ascension_deg=ra, declination_deg=dec,
    )


class SyntheticProvider:
    kernel_generation = "synthetic-1"

    def __init__(self):
        self.calls = 0
        self.hide_below_horizon = False
        self.sun_altitude_deg = -20

    def event_ephemeris(self, utc, observer, body_ids, *, include_body_orientation=False):
        self.calls += 1
        hours = (utc - START).total_seconds() / 3600
        bodies = []
        states = {
            "sun": (100, 0, 0.26),
            "moon": (355 + hours * 0.6, 0.0, 0.25),
            "venus": (3, 0.1, 0.008),
            "mars": (7, 0.6, 0.004),
        }
        for ident in body_ids:
            if ident == "saturn":
                raise RuntimeError("SPK absent")
            if ident not in states:
                continue
            ra, dec, radius = states[ident]
            direction = vector(ra, dec)
            az = math.radians({"sun": 180, "moon": 20, "venus": 80, "mars": 140}[ident])
            alt = -2 if ident == "venus" and self.hide_below_horizon else 30
            if ident == "sun":
                alt = self.sun_altitude_deg
            horizontal = math.cos(math.radians(alt))
            enu = (math.sin(az) * horizontal, math.sin(math.radians(alt)), math.cos(az) * horizontal)
            bodies.append(ApparentEventBody(ident, 0, direction, enu, 100000, radius, alt, 1))
        return AstronomicalEventEphemeris(
            utc, observer.latitude_deg, observer.longitude_deg, observer.elevation_m,
            self.kernel_generation, "synthetic", GeometryQuality.SCIENTIFIC, tuple(bodies),
        )


def run(service, *, days=2, cancel=None, horizon=None, **options):
    return service.query(
        {
            "mode": "discover", "startUtc": START.isoformat(),
            "endUtc": (START + timedelta(days=days)).isoformat(), **options,
        },
        OBS, 1, cancel or threading.Event(), horizon,
    )


def test_dinamic_fix_i_dinamic_dinamic_ordenats_i_filtrables():
    index = FixedCatalogIndex([
        target("NGC 6720", 0.4, 0.55, "Ring Nebula"),
        target("NGC 2202", 5.2, 0.03),
        target("NGC 9000", 40, 35),
    ], version="1")
    from types import SimpleNamespace
    ring = SimpleNamespace(name="NGC 6720", common_name="Ring Nebula", messier_nr=57, v_magnitude=8.8)
    service = AutomaticEphemerides(SyntheticProvider(), lambda: (index, (ring,)))
    result = run(service, limit=50)
    rows = result["rows"]
    assert result["catalogAvailable"] is True and "saturn" in result["unavailableActors"]
    assert [row["utc"] for row in rows] == sorted(row["utc"] for row in rows)
    ring_event = next(row for row in rows if row["actors"] == ("moon", "NGC 6720"))
    assert ring_event["actorNames"] == ("Lluna", "Ring Nebula · M57")
    assert ring_event["kind"] == "conjunction"
    assert ring_event["fixedActors"] == [{"id": "NGC 6720", "raDeg": 0.4, "decDeg": 0.55}]
    assert ring_event["daylight"] is False
    assert abs((datetime.fromisoformat(ring_event["utc"]) - START).total_seconds() - 9 * 3600) < 30
    assert next(row for row in rows if row["actors"] == ("moon", "venus"))["kind"] == "occultation"
    assert next(row for row in rows if row["actors"] == ("moon", "NGC 2202"))["kind"] == "minimum"
    assert not any("NGC 9000" in row["actors"] for row in rows)
    assert run(service, actor="ngc6720")["rows"] == [ring_event]
    assert run(service, actor="ring")["rows"] == [ring_event]
    assert run(service, actor="M57")["rows"] == [ring_event]
    assert len(run(service, kind="occultation")["rows"]) == 1



def test_el_sol_ha_de_ser_sota_lhoritzo_tambe_si_els_dos_actors_son_alts():
    provider = SyntheticProvider()
    provider.sun_altitude_deg = 0
    index = FixedCatalogIndex([], version="1")
    service = SkyEventQueries(provider, lambda: (index, ()))
    assert not run(service, limit=50, notableOnly=True)["rows"]
    assert provider.calls > 0
    no_sun = SyntheticProvider()
    no_sun.sun_altitude_deg = float("nan")
    assert not run(SkyEventQueries(no_sun, lambda: (index, ())), limit=50)["rows"]


def test_paginacio_i_aturada_primerenca_reutilitzen_finestral():
    provider = SyntheticProvider()
    index = FixedCatalogIndex([], version="1")
    service = AutomaticEphemerides(provider, lambda: (index, ()))
    first = run(service, days=720, limit=1)
    assert first["nextOffset"] == 1
    assert len(first["rows"]) == 1
    calls = provider.calls
    assert 100 <= calls < 400, calls  # nomès el primer finestral de 14 dies
    second = run(service, days=2, limit=1, offset=1)
    assert len(second["rows"]) == 1 and second["rows"][0]["utc"] > first["rows"][0]["utc"]
    assert provider.calls == calls


def test_sense_cataleg_no_es_perden_esdeveniments_dinamics():
    def missing():
        raise FileNotFoundError()
    service = AutomaticEphemerides(SyntheticProvider(), missing)
    result = run(service)
    assert not result["catalogAvailable"] and result["rows"]


def test_cancellacio_previa_i_limits():
    provider = SyntheticProvider()
    service = AutomaticEphemerides(provider, lambda: pytest.fail("No es pot llegir el catàleg"))
    cancel = threading.Event()
    cancel.set()
    with pytest.raises(EventSearchCancelled):
        run(service, cancel=cancel)
    with pytest.raises(ValueError, match="interval"):
        run(service, days=732)
    with pytest.raises(ValueError, match="Pàgina"):
        run(service, limit=51)
    assert provider.calls == 0


def test_index_esferic_cobreix_meridia_i_pols():
    index = FixedCatalogIndex([
        target("west", 359.9), target("east", 0.2), target("far", 12),
        target("polar", 220, 89.9),
    ], version="1")
    assert {obj.object_id for obj in index.candidates((_cone_bounds(vector(0, 0), 0.5),))} == {"east", "west"}
    assert {obj.object_id for obj in index.candidates((_cone_bounds(vector(0, 89.7), 0.5),))} == {"polar"}


def test_el_panell_compacte_prioritza_les_fites_destacades():
    index = FixedCatalogIndex([target("NGC 2202", 5.2, 0.03)], version="1")
    service = AutomaticEphemerides(SyntheticProvider(), lambda: (index, ()))
    assert any(row["kind"] == "minimum" for row in run(service)["rows"])
    highlights = run(service, notableOnly=True)["rows"]
    assert highlights and all(row["kind"] != "minimum" for row in highlights)



def profile_at(sector: float, *, elevation=89.0, observer_generation=1) -> HorizonProfile:
    angles = np.arange(360)
    ridge = (angles - sector + 180) % 360 - 180
    return HorizonProfile(
        resource_id=ResourceId("earth.horizon.profile"),
        version=7,
        content_key=f"serra:{sector}:{elevation}",
        source_ids=("relleu-sintetic",), source_fingerprint="relleu-sintetic",
        observer_generation=observer_generation, latitude_deg=OBS.latitude_deg, longitude_deg=OBS.longitude_deg,
        terrain_elevation_m=OBS.elevation_m - 1.7, eye_elevation_m=OBS.elevation_m,
        visible_radius_m=20_000.0, azimuth_start_deg=0.0, angular_step_deg=1.0,
        horizon_elevation_deg=np.where(np.abs(ridge) < 3, elevation, 0.1).astype(np.float32),
        occluder_distance_m=np.ones(360, dtype=np.float32), occluder_height_m=np.ones(360, dtype=np.float32),
        valid_mask=np.ones(360, dtype=np.uint8), quality=HorizonQuality.REAL, resolved_fraction=1.0,
    )


def test_només_es_paginen_les_parelles_visibles_i_canviar_relleu_no_recalcula_spice():
    provider = SyntheticProvider()
    index = FixedCatalogIndex([], version="1")
    service = SkyEventQueries(provider, lambda: (index, ()))
    geometric = run(service, limit=50)["rows"]
    assert geometric and all(event["visible"] and event["visibilityBasis"] == "geometric" for event in geometric)
    assert any("venus" in row["actors"] for row in geometric)
    calls = provider.calls

    sampler = ApparentTrajectorySampler(None, horizon_profile=lambda: profile_at(80))
    visibility = sampler.capture_visibility_horizon(OBS, True, observer_generation=1)
    first = run(service, horizon=visibility, limit=1)
    assert first["rows"] == [
        {**event, "visibilityBasis": "terrain-sampled"} for event in geometric if "venus" not in event["actors"]
    ][:1]
    assert first["rows"] and first["nextOffset"] is None
    assert provider.calls == calls

    wrong_observer = sampler.capture_visibility_horizon(OBS, True, observer_generation=2)
    assert run(service, horizon=wrong_observer, limit=50)["rows"] == geometric
    assert provider.calls == calls


def test_tambe_es_comprova_el_punt_fix_amb_la_transformacio_del_pas22():
    provider = SyntheticProvider()
    # Tria l'AR perquè el punt fix sigui alt a l'instant de l'aproximació.
    from terralab3d.domain.time.engine import AstronomicalEngine
    ra = AstronomicalEngine().local_sidereal_angle_deg(START + timedelta(hours=9), OBS.longitude_deg)
    # Conserva la proximitat amb la Lluna sintètica canviant l'angle del seu patró.
    original = provider.event_ephemeris

    def shifted(*args, **kwargs):
        from dataclasses import replace
        sample = original(*args, **kwargs)
        twist = math.radians(ra - 0.4)
        return replace(sample, bodies=tuple(
            replace(body, direction_icrf=(x * math.cos(twist) - y * math.sin(twist),
                                          x * math.sin(twist) + y * math.cos(twist), z))
            for body in sample.bodies for x, y, z in (body.direction_icrf,)
        ))

    provider.event_ephemeris = shifted
    fixed = target("NGC 6720", ra, 0.55)
    index = FixedCatalogIndex([fixed], version="fixture-positiu")
    from types import SimpleNamespace
    record = SimpleNamespace(name="NGC 6720", common_name="Ring Nebula", messier_nr=57, v_magnitude=8.8)
    service = SkyEventQueries(provider, lambda: (index, (record,)))
    event, = run(service, actor="M57")["rows"]
    at = datetime.fromisoformat(event["utc"])
    position = ObservablePositionService(None).position_at(fixed, at, OBS)
    assert position.altitude_deg > 30 and abs(position.azimuth_deg - 20) > 10
    sampler = ApparentTrajectorySampler(None, horizon_profile=lambda: profile_at(position.azimuth_deg))
    visibility = sampler.capture_visibility_horizon(OBS, True, observer_generation=1)
    assert not run(service, actor="M57", horizon=visibility)["rows"]
    assert visibility.simultaneous_basis(((20, 30),)) == "terrain-sampled"
    assert visibility.simultaneous_basis(((position.azimuth_deg, position.altitude_deg),)) is None


def test_horitzó_astronòmic_exclou_el_cos_tapat_sense_dem():
    provider = SyntheticProvider()
    provider.hide_below_horizon = True
    index = FixedCatalogIndex([], version="1")
    service = SkyEventQueries(provider, lambda: (index, ()))
    rows = run(service, limit=50)["rows"]
    assert rows and all("venus" not in event["actors"] for event in rows)

def test_descoberta_real_filtra_m4_al_crepuscle_i_reutilitza_openngc():
    """Smoke científic reproduïble amb els recursos reals instal·lats."""
    from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets
    from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    ngc = NgcCatalogAdapter(None)
    try:
        index, _ = ngc.load_visibility_snapshot()
    except FileNotFoundError:
        pytest.skip("Catàleg OpenNGC gestionat no disponible")
    if not any(obj.object_id == "NGC6121" for obj in index.objects):
        pytest.skip("La versió instal·lada d'OpenNGC no conté M4")
    provider = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        service = AutomaticEphemerides(provider, ngc.load_visibility_snapshot)
        discovered = run(service, days=30, notableOnly=True, limit=5)
        assert discovered["catalogAvailable"] is True
        assert len(discovered["rows"]) == 5
        # L'aproximació de M4 que apareixia al desembre no té contrast
        # superficial comprovat amb la llum del crepuscle.
        assert not any(event["actors"] == ("moon", "NGC6121") for event in discovered["rows"])
        assert any("fixedActors" in event for event in discovered["rows"])
        before = provider.event_query_count
        assert run(service, days=30, notableOnly=True, limit=5) == discovered
        assert provider.event_query_count == before
    finally:
        provider.close()



def test_mercuri_ngc6369_no_es_mostra_a_la_conjuncio_diurna_del_priorat():
    from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets
    from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    ngc = NgcCatalogAdapter(None)
    try:
        index, _ = ngc.load_visibility_snapshot()
    except FileNotFoundError:
        pytest.skip("Catàleg OpenNGC gestionat no disponible")
    if not any(obj.object_id == "NGC6369" for obj in index.objects):
        pytest.skip("La versió instal·lada d'OpenNGC no conté NGC6369")
    provider = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        observer = ScientificObserver(41.212403, 0.807272, 378.5)
        at = datetime(2026, 12, 21, 12, 29, tzinfo=timezone.utc)
        sample = provider.event_ephemeris(at, observer, ("sun", "mercury"), include_body_orientation=False)
        assert sample.body("sun").altitude_deg > 24
        assert sample.body("mercury").altitude_deg > 10
        result = SkyEventQueries(provider, ngc.load_visibility_snapshot).query({
            "mode": "discover", "kind": "conjunction", "actor": "NGC6369",
            "startUtc": "2026-12-21T00:00:00Z", "endUtc": "2026-12-23T00:00:00Z",
        }, observer, 1, threading.Event())
        assert result["rows"] == []
    finally:
        provider.close()


def test_la_cerca_avancada_per_parella_tambe_exclou_el_cos_tapat():
    provider = SyntheticProvider()
    index = FixedCatalogIndex([], version="1")
    service = SkyEventQueries(provider, lambda: (index, ()))
    request = {
        "mode": "pair", "startUtc": START.isoformat(), "endUtc": (START + timedelta(days=2)).isoformat(),
        "bodyA": "moon", "bodyB": "venus", "kind": "all",
    }
    event, = service.query(request, OBS, 1, threading.Event())["rows"]
    assert event["visible"] is True
    sampler = ApparentTrajectorySampler(None, horizon_profile=lambda: profile_at(80))
    visibility = sampler.capture_visibility_horizon(OBS, True, observer_generation=1)
    assert service.query(request, OBS, 1, threading.Event(), visibility)["rows"] == []


def test_el_bridge_no_publica_un_resultat_dun_perfil_substituit():
    import asyncio
    from terralab3d.infrastructure.ephemeris_query_bridge import EphemerisQueryBridge

    class Bridge:
        current_client_id = "client"
        def __init__(self):
            self.sent = []
        def on(self, name, handler):
            pass
        def on_disconnect(self, handler):
            pass
        async def send_view(self, payload):
            self.sent.append(payload)

    class Service:
        def query(self, data, observer, generation, cancel, horizon):
            assert horizon.profile.content_key == profile_at(20).content_key
            active[0] = profile_at(80)
            return {"rows": []}

    async def exercise():
        bridge = Bridge()
        handler = EphemerisQueryBridge(
            bridge, Service(), lambda: OBS, lambda: 1, lambda: active[0],
            lambda observer, generation: sampler.capture_visibility_horizon(
                observer, True, observer_generation=generation,
            ),
        )
        await handler.request({"requestId": "canvi", "channel": "overview-events", "mode": "discover"})
        await asyncio.gather(*handler.tasks)
        assert [msg["status"] for msg in bridge.sent] == ["stale"]

    active = [profile_at(20)]
    sampler = ApparentTrajectorySampler(None, horizon_profile=lambda: active[0])
    asyncio.run(exercise())


def test_cerca_freda_m45_mateixa_geometria_i_aliasos_que_el_bloc_general():
    from types import SimpleNamespace
    index = FixedCatalogIndex([
        target("Mel022", 0.4, 0.55, "Pleiades"),
        target("NGC1432", 0.8, 0.55, "Maia Nebula"),
    ], version="with-addendum")
    record = SimpleNamespace(name="Mel022", common_name="Pleiades", messier_nr=45, v_magnitude=1.2)
    provider = SyntheticProvider()
    filtered = SkyEventQueries(provider, lambda: (index, (record,)), load_stars=lambda: [])
    assert filtered.discs is not None
    assert filtered.discs.highlight_sources("m45", None) == (False, False)
    assert filtered.discs.highlight_sources("venus", None) == (True, True)
    assert filtered.discs.highlight_sources("lluna", None) == (False, True)

    from terralab3d.application.apparent_trajectory import VisibilityHorizon
    horizon = VisibilityHorizon(None, -90)

    row, = run(filtered, actor="M45", horizon=horizon)["rows"]
    assert row["actors"] == ("moon", "Mel022")
    assert row["kind"] == "conjunction"
    calls = provider.calls
    assert run(filtered, actor="Plèiades", horizon=horizon)["rows"] == [row]
    assert provider.calls == calls

    unfiltered = AutomaticEphemerides(SyntheticProvider(), lambda: (index, (record,)))
    all_rows = run(unfiltered, limit=50)["rows"]
    assert next(event for event in all_rows if event["actors"] == row["actors"])["utc"] == row["utc"]
    assert all("Mel022" not in event["actors"] for event in run(filtered, actor="NGC 1432", horizon=horizon)["rows"])
