"""Fixtures artificials: lots disjunts, represa i publicació atòmica SIMBAD."""
import re
from threading import Event
from xml.etree import ElementTree as ET

import numpy as np
import pytest

from test_simbad_step51 import star
from terralab3d.application.star_coordinator import _merge_brightest, _slice_batch
from terralab3d.infrastructure.adapters import simbad_store as store
from terralab3d.infrastructure.adapters.simbad_catalog import publish_snapshot, snapshot_path
from terralab3d.infrastructure.adapters.star_catalog_adapter import FallbackStarCatalogAdapter
from terralab3d.infrastructure.resources import simbad_batches as batches
from terralab3d.domain.stars.reconciliation import reconcile


def votable(rows):
    root = ET.Element("VOTABLE")
    resource = ET.SubElement(root,"RESOURCE",type="results")
    ET.SubElement(resource,"INFO",name="QUERY_STATUS",value="OK")
    table = ET.SubElement(resource,"TABLE")
    names = list(rows[0]) if rows else []
    for name in names:
        ET.SubElement(table,"FIELD",name=name)
    data = ET.SubElement(ET.SubElement(table,"DATA"),"TABLEDATA")
    for row in rows:
        tr = ET.SubElement(data,"TR")
        for name in names:
            ET.SubElement(tr,"TD").text = None if row[name] is None else str(row[name])
    return ET.tostring(root)


class Service:
    def __init__(self):
        self.downloads = []
        self.values = [("1",7.,10.),("2",7.9,20.),("3",8.5,30.)]

    def __call__(self, query, cancelled):
        low = re.search(r"v.flux>([-\d.]+)",query)
        high = float(re.search(r"v.flux<=([-\d.]+)",query)[1])
        rows = [r for r in self.values if (low is None or r[1]>float(low[1])) and r[1]<=high]
        if "COUNT(*)" in query:
            return votable([{"n":len(rows)}])
        if "SELECT DISTINCT" in query:
            return votable([])
        self.downloads.extend(r[0] for r in rows)
        return votable([dict(oid=oid,main_id="Prova "+oid,ra=ra,dec=0,pmra=0,pmdec=0,plx_value=None,
            coo_err_maj=1,pm_err_maj=1,coo_bibcode=None,pm_bibcode=None,sp_type=None,otype="*",path="*",
            ids="NAME Prova "+oid,v=v,vqual="C",vref="fixture",bmag=None,bqual=None,bref=None) for oid,v,ra in rows])


def prepare(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT",str(tmp_path))
    publish_snapshot(snapshot_path(),[star("Brillant",1,v=-1)],{},Event())
    monkeypatch.setattr(batches,"BATCH_ROWS",2)


def test_ampliacio_incremental_i_checkpoint(tmp_path, monkeypatch):
    prepare(tmp_path,monkeypatch)
    service = Service()
    stop = Event()
    def pause(done,pending,message):
        if message.startswith("Lot verificat") and done==1:
            stop.set()
    with pytest.raises(InterruptedError):
        batches.acquire(8,stop,pause,run_query=service)
    assert store.summary()["magnitudeLimit"]==6.5
    assert len(FallbackStarCatalogAdapter.load_simbad())==1
    downloaded = list(service.downloads)
    result = batches.acquire(8,Event(),run_query=service)
    assert result["magnitudeLimit"]==8 and result["starCount"]==3
    assert service.downloads.count("1")==service.downloads.count("2")==1
    assert len(service.downloads)>=len(downloaded)
    result = batches.acquire(9,Event(),run_query=service)
    assert result["starCount"]==4 and service.downloads==["1","2","3"]
    assert len(FallbackStarCatalogAdapter.load_simbad())==4  # inclou V=9; cap tall implícit a 8
    deep = list(FallbackStarCatalogAdapter().query_cone(30,0,1,9))
    assert sum(map(len,deep))==1 and deep[0].identity(0)=="simbad:oid:3"
    before=list(service.downloads)
    batches.acquire(7,Event(),run_query=service)
    assert service.downloads==before and store.summary()["magnitudeLimit"]==9


def test_bandes_i_identitats_simbad_es_preserven_en_lots_profunds():
    first=reconcile(None,[star("A",10,v=9)]).batch
    second=reconcile(None,[star("B",20,v=10)]).batch
    merged=_merge_brightest(first,second,3)
    assert [merged.identity(i) for i in range(len(merged))]==["simbad:A","simbad:B"]
    selected=_slice_batch(merged,np.array([1]))
    assert selected.identity(0)=="simbad:B" and selected.simbad[0]["v"]==10
    resident=reconcile(None,[star("A",10,v=7)])
    close=reconcile(None,[star("B",10.00001,v=9)]).batch
    assert not resident.deep_overlap(close).any()
    assert resident.deep_overlap(reconcile(None,[star("A",10,v=7)]).batch).all()


def test_augmentar_objectiu_durant_pausa_no_repeteix_lots(tmp_path,monkeypatch):
    prepare(tmp_path,monkeypatch)
    service=Service(); stop=Event()
    def pause(done,pending,message):
        if message.startswith("Lot verificat") and done==1: stop.set()
    with pytest.raises(InterruptedError):
        batches.acquire(8,stop,pause,run_query=service)
    result=batches.acquire(9,Event(),run_query=service)
    assert result["starCount"]==4
    assert service.downloads==["1","2","3"]


def test_integritat_registre_i_validacio_limit(tmp_path,monkeypatch):
    prepare(tmp_path,monkeypatch)
    batches.acquire(8,Event(),run_query=Service())
    with store.connect(create=True) as db:
        db.execute("UPDATE stars SET payload='{}' WHERE oid='1'")
        db.commit()
    with pytest.raises(ValueError,match="Checksum"):
        store.load_general()
    for invalid in (float("nan"),float("inf"),True,"8",-28):
        with pytest.raises(ValueError):
            batches.acquire(invalid,Event(),run_query=Service())


def test_sistemes_entre_lots_i_espais_dels_noms(tmp_path,monkeypatch):
    prepare(tmp_path,monkeypatch)
    store.initialize()
    integrated = -2.5*np.log10(10**(-.4*9)+10**(-.4*10))
    parent = star("AB",10,v=float(integrated),path="* > **")
    with store.connect(create=True) as db:
        store.insert_rows(db,[parent])
        db.commit()
    with store.connect(create=True) as db:
        store.insert_rows(db,[star("AB  A",10,v=9),star("AB B",10.0001,v=10)])
        db.commit()
    store.publish(10,Event())
    records=list(store.cone_records(10,0,1,11))
    assert [r["key"] for r in records]==["simbad:AB"]
    with store.connect(create=True) as db:
        store.insert_rows(db,[star("Meridià",359.999,v=9)])
        db.commit()
    store.publish(10,Event())
    assert [r["key"] for r in store.cone_records(.001,0,.01,10)]==["simbad:Meridià"]


def test_recompte_inconsistent_no_publica(tmp_path,monkeypatch):
    prepare(tmp_path,monkeypatch)
    monkeypatch.setattr(batches,"BATCH_ROWS",20000)
    service=Service()
    def inconsistent(query,cancelled):
        return votable([{"n":3}]) if "COUNT(*)" in query else service(query,cancelled)
    with pytest.raises(ValueError,match="cardinalitat"):
        batches.acquire(8,Event(),run_query=inconsistent)
    assert store.summary()["magnitudeLimit"]==6.5


def test_transport_respecta_retry_after(monkeypatch):
    from urllib.error import HTTPError
    from terralab3d.infrastructure.resources import simbad_tap as tap
    waits=[]
    class Signal:
        def is_set(self): return False
        def wait(self,seconds): waits.append(seconds); return False
    class Response:
        def __init__(self): self.parts=iter([b"ok",b""])
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def geturl(self): return "https://simbad.cfa.harvard.edu/"
        def read(self,*args): return next(self.parts)
    attempts=[]
    def respond(*args,**kwargs):
        attempts.append(1)
        if len(attempts)==1:
            raise HTTPError("https://simbad.cfa.harvard.edu/",429,"rate",{"Retry-After":"5"},None)
        return Response()
    monkeypatch.setattr(tap,"urlopen",respond)
    monkeypatch.setattr(tap,"_LAST_REQUEST",0)
    assert tap.request("https://simbad.cfa.harvard.edu/",Signal())[1]==b"ok"
    assert 5 in waits and len(attempts)==2
