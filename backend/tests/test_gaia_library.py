"""Fixtures artificials de biblioteca, lots i magnituds superiors a 8."""
import asyncio
import json
import re
from threading import Event

import numpy as np
import pytest

from test_simbad_batches import votable
from terralab3d.application.star_coordinator import StarCoordinator, _merge_brightest, _slice_batch
from terralab3d.domain.stars.models import StarBatch
from terralab3d.domain.stars.reconciliation import reconcile
from terralab3d.infrastructure.adapters.gaia_library import library_summary
from terralab3d.infrastructure.adapters.star_catalog_adapter import GaiaStarCatalogAdapter
from terralab3d.infrastructure.adapters.tile_manifest import TileManifest
from terralab3d.infrastructure.resources import gaia_batches as batches
from terralab3d.infrastructure.resources.download_manager import DownloadJobManager
from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
from terralab3d.infrastructure.resources.layer_database import LayerDatabase


def library(tmp_path, monkeypatch, *, general_mag=3, deep=False):
    monkeypatch.setenv("TERRALAB_DATA_ROOT",str(tmp_path))
    monkeypatch.setenv("APPDATA",str(tmp_path/"app"))
    directory = tmp_path/"data/sky/gaia"; directory.mkdir(parents=True)
    np.savez(directory/"tile_all.npz",source_id=np.array([17],dtype="int64"),ra=[12.],dec=[0.],mag=[general_mag],bp_rp=[1.])
    manifest = {"version":1,"general_tile":{"file":"tile_all.npz","mag_limit":max(8,general_mag),"star_count":1},"deep_tiles":[]}
    if deep:
        np.savez(directory/"deep.npz",source_id=np.array([18],dtype="int64"),ra=[12.],dec=[0.],mag=[12.],bp_rp=[1.])
        manifest["deep_tiles"] = [dict(file="deep.npz",ra_min=0,ra_max=360,dec_min=-90,dec_max=90,mag_min=8,mag_max=15,star_count=1)]
    (directory/"tile_manifest.json").write_text(json.dumps(manifest),encoding="utf-8")
    return directory


class Service:
    def __init__(self):
        self.downloads=[]
        self.rows=[dict(source_id=str(9007199254741009+i),ra="12",dec="0",phot_g_mean_mag=str(mag),bp_rp=None)
                   for i,mag in enumerate([9,10,10.5,12])]

    def __call__(self,adql,cancelled):
        high=float(re.search(r"phot_g_mean_mag<=([-\d.]+)",adql)[1])
        low=re.search(r"phot_g_mean_mag>([-\d.]+)",adql)
        rows=[row for row in self.rows if float(row["phot_g_mean_mag"])<=high and
              (low is None or float(row["phot_g_mean_mag"])>float(low[1]))]
        if "COUNT(*)" in adql:
            return votable([{"n":len(rows)}])
        self.downloads.extend(row["source_id"] for row in rows)
        return votable(rows)


def test_manifest_complet_no_descarrega_i_el_general_no_talla_a_8(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch,general_mag=9,deep=True)
    before=(directory/"tile_manifest.json").read_bytes()
    def reject(*args): pytest.fail("Una biblioteca vàlida no s'ha de tornar a baixar")
    result=batches.acquire(15,Event(),lambda *args:None,directory=directory,run=reject)
    assert result["starCount"]==2 and result["magnitudeLimit"]==15
    assert (directory/"tile_manifest.json").read_bytes()==before
    adapter=GaiaStarCatalogAdapter(directory)
    assert adapter.load_general_catalog().mag.tolist()==[9]
    assert adapter.load_general_catalog(mag_limit=8).mag.tolist()==[]
    assert adapter.load_general_catalog().mag.tolist()==[9]
    async def exercise():
        coordinator=StarCoordinator(); await coordinator.start()
        assert coordinator._resident.batch.mag.tolist()==[9]
        assert coordinator.catalog_magnitude_limit==15
        await coordinator.shutdown()
    asyncio.run(exercise())


def test_lots_pausa_represa_i_ids_64_bits_sense_tocar_el_general(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch)
    original=(directory/"tile_manifest.json").read_bytes()
    general=(directory/"tile_all.npz").read_bytes()
    service=Service(); cancelled=Event()
    monkeypatch.setattr(batches,"BATCH_ROWS",3)
    def pause(done,pending,detail):
        if detail.startswith("Lot verificat"): cancelled.set()
    with pytest.raises(InterruptedError):
        batches.acquire(12,cancelled,pause,directory=directory,run=service)
    assert (directory/"tile_manifest.json").read_bytes()==original
    result=batches.acquire(12,Event(),lambda *args:None,directory=directory,run=service)
    assert result["starCount"]==5 and len(service.downloads)==len(set(service.downloads))==4
    assert (directory/"tile_all.npz").read_bytes()==general
    adapter=GaiaStarCatalogAdapter(directory)
    field=list(adapter.query_cone(12,0,1,12))
    assert sum(map(len,field))==4
    assert {batch.identity(i) for batch in field for i in range(len(batch))}=={"gaia-dr3:"+row["source_id"] for row in service.rows}


def test_biblioteca_nova_pot_comencar_mes_feble_que_8(tmp_path,monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT",str(tmp_path))
    directory=tmp_path/"data/sky/gaia"
    service=Service(); service.rows=service.rows[:1]
    result=batches.acquire(9,Event(),lambda *args:None,directory=directory,run=service)
    assert result["starCount"]==1  # el cau general no duplica el recompte del dataset
    assert GaiaStarCatalogAdapter(directory).load_general_catalog().mag.tolist()==[9]


def test_rescan_recompte_real_i_eliminacio_limitada_a_gaia(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch,deep=True)
    protected=tmp_path/"data/sky/protegit.txt"; protected.write_text("conserva",encoding="utf-8")
    manifest=json.loads((directory/"tile_manifest.json").read_text())
    manifest["deep_tiles"].append(dict(manifest["deep_tiles"][0],file="../protegit.txt"))
    (directory/"tile_manifest.json").write_text(json.dumps(manifest),encoding="utf-8")
    class Bridge:
        async def send_download_job_snapshot(self,*args): pass
    async def exercise():
        repository=ResourceInstallationRepository(); repository.discover_existing_resources()
        assert repository.snapshot()["sky.stars.full::local"]["manifestData"]["magnitudeLimit"]==15
        manager=DownloadJobManager(LayerDatabase(),repository,Bridge())
        manager.delete_resource("sky.stars.full","dr3")
        await asyncio.sleep(0)
        assert protected.read_text()=="conserva"
        assert not (directory/"tile_manifest.json").exists() and not (directory/"deep.npz").exists()
        assert repository.snapshot()["sky.stars.full::local"]["status"]=="NOT_INSTALLED"
    asyncio.run(exercise())


def test_namespaces_i_slicing_no_fusionen_ids_històrics_amb_dr3():
    def batch(namespace,ra):
        return StarBatch(np.array([ra]),np.array([0]),np.array([9]),np.array([1]),np.array([9007199254741009]),namespace=namespace)
    old,new=batch("gaia-local",10),batch("gaia-dr3",20)
    combined=_merge_brightest(old,new,10)
    assert combined.identity(0).startswith("gaia-local:") and combined.identity(1).startswith("gaia-dr3:")
    assert _slice_batch(combined,np.array([1])).identity(0)==new.identity(0)
    assert not reconcile(old,[]).deep_overlap(new).any()


def test_consulta_de_con_prop_del_pol_inclou_tots_els_azimuts(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch,deep=True)
    path=directory/"tile_manifest.json"; manifest=json.loads(path.read_text())
    manifest["deep_tiles"][0].update(ra_min=40,ra_max=45,dec_min=85,dec_max=90)
    path.write_text(json.dumps(manifest),encoding="utf-8")
    parsed=TileManifest(); parsed.load(path)
    assert len(parsed.get_tiles_for_region(0,85,5.1))==1


def test_represa_no_repeteix_el_sector_que_travessa_ra_zero(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch,deep=True)
    path=directory/"tile_manifest.json"; manifest=json.loads(path.read_text())
    first=manifest["deep_tiles"][0]
    manifest["deep_tiles"]=[dict(first,ra_max=355),dict(first,ra_min=355,ra_max=0)]
    path.write_text(json.dumps(manifest),encoding="utf-8")
    def reject(*args): pytest.fail("El sector 355..0 ja està adquirit")
    assert batches.acquire(15,Event(),lambda *args:None,directory=directory,run=reject)["magnitudeLimit"]==15


def test_limit_exacte_del_general_historic_no_perd_g_igual_a_8(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch)
    service=Service(); service.rows=service.rows[:1]; service.rows[0]["phot_g_mean_mag"]="8"
    batches.acquire(8,Event(),lambda *args:None,directory=directory,run=service)
    field=list(GaiaStarCatalogAdapter(directory).query_cone(12,0,1,8))
    assert sum(map(len,field))==1 and field[0].mag[0]==8


def test_repara_nomes_el_lot_amb_checksum_incorrecte(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch)
    service=Service(); monkeypatch.setattr(batches,"BATCH_ROWS",3)
    batches.acquire(12,Event(),lambda *args:None,directory=directory,run=service)
    journal=json.loads((directory/"acquisition.json").read_text())
    damaged=next(part for part in journal["parts"] if part["star_count"])
    (directory/damaged["file"]).write_bytes(b"corrupt")
    service.downloads.clear()
    result=batches.acquire(12,Event(),lambda *args:None,directory=directory,run=service)
    assert result["starCount"]==5
    assert len(service.downloads)==damaged["star_count"]
    assert all(batches.verified(directory,part) for part in journal["parts"])


def test_cardinalitat_incorrecta_no_substitueix_biblioteca_activa(tmp_path,monkeypatch):
    directory=library(tmp_path,monkeypatch)
    original=(directory/"tile_manifest.json").read_bytes()
    service=Service()
    def incomplete(adql,cancelled):
        return service(adql,cancelled) if "COUNT(*)" in adql else votable(service.rows[:-1])
    with pytest.raises(ValueError,match="cardinalitat"):
        batches.acquire(12,Event(),lambda *args:None,directory=directory,run=incomplete)
    assert (directory/"tile_manifest.json").read_bytes()==original
