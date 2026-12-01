"""Selecció automàtica, canvi explícit i reconciliació del selector estel·lar."""
import asyncio
from threading import Event

import pytest

from test_simbad_step51 import star
from terralab3d.application.star_coordinator import StarCoordinator
from terralab3d.application.star_pick_resolver import StarPickResolver
from terralab3d.domain.stars.catalog_selection import select_catalog_mode
from terralab3d.domain.stars.star_pick_models import StarPickRequest
from terralab3d.infrastructure.adapters.simbad_catalog import publish_snapshot, snapshot_path
from terralab3d.infrastructure.resources.gaia_acquirer import install_gaia_result


@pytest.mark.parametrize("simbad,gaia,expected",[(False,False,None),(True,False,"simbad"),(False,True,"gaia"),(True,True,"combined")])
def test_default_depèn_de_les_fonts_valides(simbad,gaia,expected):
    assert select_catalog_mode(None,simbad=simbad,gaia=gaia)==expected


def test_canvis_modes_i_descàrregues_no_substitueixen_eleccio_manual(tmp_path,monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT",str(tmp_path))
    directory=tmp_path/"data/sky/gaia"; directory.mkdir(parents=True)
    install_gaia_result(b"source_id,ra,dec,phot_g_mean_mag,bp_rp\n9007199254741009,12,0,3,1\n17,50,0,4,1\n",directory,Event())
    rows=[star("Comuna",12,aliases=["Gaia DR3 9007199254741009"],v=2.7),star("Suplement",30,v=3)]
    publish_snapshot(snapshot_path(),rows,{},Event())

    async def exercise():
        coordinator=StarCoordinator(); resolver=StarPickResolver(); coordinator.set_pick_resolver(resolver)
        packets=[]; statuses=[]
        async def publish(*packet): packets.append(packet)
        async def status(value): statuses.append(value)
        async def ignore(*args): pass
        coordinator.set_publishers(publish,status,ignore)
        await coordinator.start()
        assert statuses[-1]["catalogMode"]=="combined" and statuses[-1]["automaticSelection"]
        assert len(coordinator._resident.batch)==3 and coordinator._resident.counts["exactes"]==1
        previous=StarPickRequest("old",0,"stars:general",coordinator.catalog_version.version,0,"select")
        assert await coordinator.set_catalog_mode("gaia")
        assert len(coordinator._resident.batch)==2 and not coordinator._resident.batch.simbad
        assert resolver.resolve(previous).status=="stale"
        assert await coordinator.set_catalog_mode("simbad")
        assert len(coordinator._resident.batch)==2 and coordinator._resident.counts["gaia"]==0
        count=len(packets)
        assert await coordinator.set_catalog_mode("simbad") and len(packets)==count
        await coordinator.refresh_catalog()  # notificació de recurs instal·lat
        assert coordinator.get_status().effective_source=="simbad"
        assert not statuses[-1]["automaticSelection"]
        await coordinator.publish_current_state()
        assert statuses[-1]["catalogMode"]=="simbad"
        await asyncio.gather(coordinator.set_catalog_mode("gaia"),coordinator.set_catalog_mode("combined"))
        assert statuses[-1]["catalogMode"]=="combined"
        await asyncio.gather(coordinator.set_catalog_mode("simbad"),coordinator.set_catalog_mode("combined"))
        assert statuses[-1]["catalogMode"]=="combined"  # desfer un canvi pendent
        assert not await coordinator.set_catalog_mode("desconegut")
        assert statuses[-1]["catalogMode"]=="combined" and statuses[-1]["selectionError"]
        snapshot_path().unlink()
        await coordinator.refresh_catalog()
        assert statuses[-1]["catalogMode"]=="gaia" and statuses[-1]["automaticSelection"]
        assert not await coordinator.set_catalog_mode("simbad")
        assert statuses[-1]["availableCatalogs"]=={"simbad":False,"gaia":True}
        await coordinator.shutdown()
    asyncio.run(exercise())
