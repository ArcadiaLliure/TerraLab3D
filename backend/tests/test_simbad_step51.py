"""Fixtures artificials i aïllades per als contractes del catàleg estel·lar."""
import asyncio
import hashlib
import io
from threading import Event
import zipfile
from xml.etree.ElementTree import ParseError

import numpy as np
import pytest

from terralab3d.application.star_coordinator import StarCoordinator
from terralab3d.application.star_pick_resolver import StarPickResolver
from terralab3d.domain.stars.models import StarBatch
from terralab3d.domain.stars.photometry import visual_values
from terralab3d.domain.stars.reconciliation import reconcile
from terralab3d.domain.stars.star_pick_models import StarPickRequest
from terralab3d.infrastructure.adapters.simbad_catalog import publish_snapshot, read_snapshot, snapshot_path
from terralab3d.infrastructure.adapters.star_catalog_adapter import GaiaStarCatalogAdapter
from terralab3d.infrastructure.resources.gaia_acquirer import install_gaia_result
from terralab3d.infrastructure.resources.simbad_acquirer import parse_table


def star(name, ra, **updates):
    return dict({"key":"simbad:"+name, "main_id":name, "aliases":["NAME "+name],
                 "ra":ra, "dec":0., "pmra":0., "pmdec":0., "coo_err_maj":1., "pm_err_maj":1.,
                 "plx_value":None, "v":2., "b":None, "vqual":"C", "vref":"test",
                 "path":"*", "otype":"*", "children":[]}, **updates)


def test_integritat_tap():
    xml = b'<VOTABLE><RESOURCE type="results"><INFO name="QUERY_STATUS" value="OK"/><TABLE><FIELD name="id"/><DATA><TABLEDATA><TR><TD>8</TD></TR></TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>'
    assert parse_table(xml) == [{"id":"8"}]
    for status in (b"OVERFLOW", b"ERROR"):
        with pytest.raises(ValueError):
            parse_table(xml.replace(b"</TABLE>", b'</TABLE><INFO name="QUERY_STATUS" value="'+status+b'"/>'))
    with pytest.raises(ParseError):
        parse_table(xml[:-8])
    with pytest.raises(ValueError):
        parse_table(xml.replace(b"<TD>8</TD>",b""))


def test_publicacio_atomica_reproduible(tmp_path):
    path = tmp_path/"snapshot.zip"
    r = star("Control",10)
    publish_snapshot(path,[r],{},Event())
    before = path.read_bytes()
    publish_snapshot(path,[r],{},Event())
    assert path.read_bytes() == before
    stop = Event()
    stop.set()
    with pytest.raises(InterruptedError):
        publish_snapshot(path,[star("Nova",20)],{},stop)
    for invalid in ([r,r],[dict(r,dec=91)], [dict(r,v=float("nan"))], [dict(r,ra=None)], [dict(r,aliases=["Gaia DR3 erroni"])], [dict(r,children=[1])]):
        with pytest.raises(ValueError):
            publish_snapshot(path,invalid,{},Event())
    assert path.read_bytes() == before
    with zipfile.ZipFile(io.BytesIO(before)) as source, zipfile.ZipFile(path,"w") as corrupt:
        corrupt.writestr("manifest.json",source.read("manifest.json"))
        corrupt.writestr("stars.json",b"[]")
    with pytest.raises(ValueError,match="checksum"):
        read_snapshot(path)


def test_font_absent_mes_feble_que_el_minim_gaia_i_bandes():
    exact = 9007199254741009
    gaia = StarBatch([5,20],[0,0],[-1,3],[.5,np.nan],[17,exact])
    common = star("Comuna",20, aliases=[f"Gaia DR3 {exact}"],v=2.7,b=3.1)
    result = reconcile(gaia,[common,star("Suplement",40)])
    assert result.counts["exactes"] == result.counts["suplements"] == 1
    batch = result.batch
    assert len(batch)==3 and int(batch.source_id[1])==exact
    visual, colors = visual_values(batch)
    assert batch.mag[1] == 3 and visual[1] == pytest.approx(2.7)
    assert np.isnan(batch.bp_rp[1]) and list(colors[2]) == [255]*3
    assert batch.identity(2) == "simbad:Suplement"
    assert result.deep_overlap(StarBatch([20,56],[0,0],[10,10],[1,1],[exact,123])).tolist()==[True,False]


def test_esfera_moviment_propi_i_ambiguitat():
    gaia = StarBatch([.0001,180,80,80.00002],[0,89.99999,0,0],[4,4,3,3],[1]*4,[1,2,3,4])
    result = reconcile(gaia, [star("Meridià",359.9999,pmra=45), star("Pol",0,dec=89.99999),
                              star("Doble",80.00001)])
    assert result.counts["astrometriques"] == 2
    assert result.counts["ambigues"] == 1
    assert len(result.batch)==4


def test_components_i_flux_integrat():
    parent = star("AB",10,path="* > **",children=[
        {"name":"B","gaia":"Gaia DR3 25","ra":10.001,"dec":0.,"pmra":None,"pmdec":None}])
    gaia = StarBatch([10.001,50],[0,0],[4,2],[1,1],[25,26])
    result = reconcile(gaia,[parent,star("B",10.001),star("Veïna",70)])
    assert result.counts["components_gaia"] == result.counts["components_simbad"] == 1
    assert result.counts["suplements"] == 2 and len(result.batch)==3
    assert result.deep_overlap(gaia).all()


def test_simbad_exclusiu_amb_gaia_instal_lat(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path))
    gaia = tmp_path / "data/sky/gaia"
    gaia.mkdir(parents=True)
    install_gaia_result(b"source_id,ra,dec,phot_g_mean_mag,bp_rp\n9007199254741009,12,0,0,1\n", gaia, Event())
    publish_snapshot(snapshot_path(), [star("Control", 10)], {}, Event())

    def reject_gaia(*args, **kwargs):
        pytest.fail("El mode SIMBAD no ha d'obrir Gaia encara que estigui instal·lat")

    monkeypatch.setattr(GaiaStarCatalogAdapter, "__init__", reject_gaia)

    async def exercise():
        coordinator = StarCoordinator()
        resolver = StarPickResolver()
        coordinator.set_pick_resolver(resolver)
        await coordinator.start()
        assert coordinator.get_status().effective_source == "simbad"
        assert coordinator._resident.counts["gaia"] == 0
        assert len(coordinator._resident.batch) == 1
        assert coordinator.resolve_identity("simbad:Control").identity == "simbad:Control"
        result = await coordinator.request_deep_catalog(
            deep_query_revision=1, ra_deg=10, dec_deg=0, radius_deg=5, photometric_limit=12,
        )
        assert result["state"] == "unavailable" and result["selectedStarCount"] == 0
        assert "stars:deep:camera" not in coordinator._resources
        await coordinator.refresh_catalog()
        assert coordinator.get_status().effective_source == "simbad"
        snapshot_path().unlink()
        await coordinator.refresh_catalog()
        assert coordinator.get_status().effective_source == "none"
        assert "stars:general" not in coordinator._resources
        await coordinator.shutdown()

    asyncio.run(exercise())


def test_quatre_disponibilitats_versions_i_buffer(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT",str(tmp_path))
    gaia = tmp_path/"data/sky/gaia"
    gaia.mkdir(parents=True)
    async def exercise():
        c = StarCoordinator(str(gaia))
        resolver = StarPickResolver()
        c.set_pick_resolver(resolver)
        packets = []
        async def publish(*packet): packets.append(packet)
        async def ignore(*args): pass
        c.set_publishers(publish,ignore,ignore)
        await c.start()
        assert c.get_status().effective_source=="none" and not packets
        publish_snapshot(snapshot_path(),[star("Control",10)],{},Event())
        await c.refresh_catalog()
        assert c.get_status().effective_source=="simbad"
        _,version,meta,data = packets[-1]
        assert meta["contentHash"]==hashlib.sha256(data).hexdigest()[:16]
        assert len(data)==meta["byteLength"]
        assert meta["bufferLayout"]["catalogIndices"]["offset"]%4==0
        pick=StarPickRequest("test",1,"stars:general",version,0,"select")
        assert resolver.resolve(pick).resolved.identity=="simbad:Control"
        await c.update_celestial_transform(41,180)
        assert len(packets)==1
        await c.publish_current_state()
        assert packets[0] == packets[1]
        install_gaia_result(b"source_id,ra,dec,phot_g_mean_mag,bp_rp\n9007199254741009,12,0,0,1\n",gaia,Event())
        await c.refresh_catalog()
        assert c.get_status().effective_source=="simbad+gaia"
        assert resolver.resolve(pick).status=="stale"
        snapshot_path().write_bytes(b"truncat")
        await c.refresh_catalog()
        assert c.get_status().effective_source=="gaia"
        await c.shutdown()
        assert resolver.resolve(pick).status=="missing"
    asyncio.run(exercise())
