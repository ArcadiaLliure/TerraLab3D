"""Contracte i geometria de la descoberta automàtica d'efemèrides."""

import math
import threading
from datetime import datetime, timedelta, timezone

import pytest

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

    def event_ephemeris(self, utc, observer, body_ids, *, include_body_orientation=False):
        self.calls += 1
        hours = (utc - START).total_seconds() / 3600
        bodies = []
        states = {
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
            bodies.append(ApparentEventBody(ident, 0, direction, direction, 100000, radius, 30, 1))
        return AstronomicalEventEphemeris(
            utc, observer.latitude_deg, observer.longitude_deg, observer.elevation_m,
            self.kernel_generation, "synthetic", GeometryQuality.SCIENTIFIC, tuple(bodies),
        )


def run(service, *, days=2, cancel=None, **options):
    return service.query(
        {
            "mode": "discover", "startUtc": START.isoformat(),
            "endUtc": (START + timedelta(days=days)).isoformat(), **options,
        },
        OBS, 1, cancel or threading.Event(),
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
    assert abs((datetime.fromisoformat(ring_event["utc"]) - START).total_seconds() - 9 * 3600) < 30
    assert next(row for row in rows if row["actors"] == ("moon", "venus"))["kind"] == "occultation"
    assert next(row for row in rows if row["actors"] == ("moon", "NGC 2202"))["kind"] == "minimum"
    assert not any("NGC 9000" in row["actors"] for row in rows)
    assert run(service, actor="ngc6720")["rows"] == [ring_event]
    assert run(service, actor="ring")["rows"] == [ring_event]
    assert run(service, actor="M57")["rows"] == [ring_event]
    assert len(run(service, kind="occultation")["rows"]) == 1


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


def test_descoberta_real_lluna_m4_i_reutilitzacio_amb_openngc():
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
        moon_m4 = next(event for event in discovered["rows"] if event["actors"] == ("moon", "NGC6121"))
        assert moon_m4["utc"].startswith("2026-12-08")
        assert 0.54 < moon_m4["value"] < 0.61
        before = provider.event_query_count
        assert run(service, days=30, notableOnly=True, limit=5) == discovered
        assert provider.event_query_count == before
    finally:
        provider.close()
