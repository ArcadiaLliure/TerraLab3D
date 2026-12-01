"""Adquisició explícita del catàleg visual amb consultes agrupades al TAP del CDS."""
from __future__ import annotations

import asyncio
from collections import Counter, defaultdict
from datetime import UTC, datetime
import hashlib
import json
import math
import sqlite3
from pathlib import Path
from threading import Event
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

from terralab3d.domain.resources.models import DownloadJobSnapshot, ResourceInstallState
from terralab3d.infrastructure.adapters.simbad_catalog import (
    ENDPOINT, MAX_BYTES, publish_snapshot, snapshot_path,
)
from terralab3d.infrastructure.resources.acquirers import ResourceAcquirer

FROM = """FROM flux v JOIN basic b ON b.oid=v.oidref JOIN otypedef t ON t.otype=b.otype"""
VISUAL = """v.filter='V' AND v.system='V' AND (t.path='*' OR t.path LIKE '* > %')"""
SELECT = """SELECT b.oid,b.main_id,b.ra,b.dec,b.pmra,b.pmdec,b.plx_value,b.coo_err_maj,b.pm_err_maj,
b.coo_bibcode,b.pm_bibcode,b.sp_type,b.otype,t.path,i.ids,v.flux AS v,v.qual AS vqual,
v.bibcode AS vref,blue.flux AS bmag,blue.qual AS bqual,blue.bibcode AS bref """
QUERIES = {
    "coverage": f"SELECT COUNT(*) AS n {FROM} WHERE {VISUAL} AND v.flux<=6.5",
    "extension": f"SELECT COUNT(*) AS n {FROM} WHERE {VISUAL} AND v.flux>6.5 AND v.flux<=8",
    "stars": SELECT + FROM + """ JOIN ids i ON i.oidref=b.oid
        LEFT OUTER JOIN flux blue ON blue.oidref=b.oid AND blue.filter='B' AND blue.system='V'
        WHERE """ + VISUAL + " AND v.flux<=6.5",
    "systems": """SELECT DISTINCT b.oid AS parent,c.oid AS child,c.main_id AS child_name,c.ra,c.dec,c.pmra,c.pmdec,i.id AS gaia
        """ + FROM + """ JOIN h_link h ON h.parent=b.oid JOIN basic c ON c.oid=h.child
        JOIN otypedef ct ON ct.otype=c.otype LEFT OUTER JOIN ident i ON i.oidref=c.oid AND i.id LIKE 'Gaia DR3 %'
        WHERE """ + VISUAL + """ AND v.flux<=6.5 AND (ct.path='*' OR ct.path LIKE '* > %')
        AND (h.membership IS NULL OR h.membership>=90)""",
}
MAX_ROWS = 50000


def parse_table(data):
    root = ET.fromstring(data)
    resources = [r for r in root.findall(".//{*}RESOURCE") if r.get("type") == "results"]
    if len(resources) != 1:
        raise ValueError("Resposta TAP sense recurs de resultats únic")
    resource = resources[0]
    statuses = [i for i in resource.findall("{*}INFO") if i.get("name") == "QUERY_STATUS"]
    if not statuses or any(i.get("value") != "OK" for i in statuses):
        raise ValueError("TAP incomplet: " + ", ".join(str(i.get("value"))+" "+(i.text or "")[:200] for i in statuses))
    table = resource.find("{*}TABLE")
    if table is None or table.find("{*}DATA/{*}TABLEDATA") is None:
        raise ValueError("Format TABLEDATA absent")
    names = [f.attrib["name"] for f in table.findall("{*}FIELD")]
    if len(set(names)) != len(names):
        raise ValueError("Columnes TAP repetides")
    rows = [dict(zip(names, (c.text for c in row.findall("{*}TD")), strict=True))
            for row in table.findall("{*}DATA/{*}TABLEDATA/{*}TR")]
    if len(rows) >= MAX_ROWS:
        raise ValueError("Límit MAXREC assolit")
    return rows


def download(query, cancelled):
    params = dict(REQUEST="doQuery", LANG="ADQL", FORMAT="votable/td", MAXREC=MAX_ROWS, QUERY=query)
    req = Request(ENDPOINT+"?"+urlencode(params), headers={"User-Agent": "TerraLab3D/SIMBAD-1"})
    for attempt in range(3):
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
        try:
            with urlopen(req, timeout=90) as response:
                data = bytearray()
                while chunk := response.read(65536):
                    if cancelled.is_set():
                        raise InterruptedError("Adquisició SIMBAD cancel·lada")
                    data.extend(chunk)
                    if len(data) > MAX_BYTES:
                        raise ValueError("La resposta TAP supera el límit de mida")
                return bytes(data)
        except (HTTPError, URLError, TimeoutError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code < 500 and exc.code != 429:
                raise
            cancelled.wait(2 ** (attempt + 1))
    raise RuntimeError("No s’ha pogut completar la consulta")


def acquire_catalog(path: Path, cancelled: Event, *, archive: Path | None = None, replay=False):
    tables = {}
    hashes = {}
    for name, query in QUERIES.items():
        raw_path = archive / (name+".xml") if archive else None
        data = raw_path.read_bytes() if replay and raw_path else download(query, cancelled)
        tables[name] = parse_table(data)
        hashes[name] = hashlib.sha256(data).hexdigest()
        if raw_path and not replay:
            archive.mkdir(parents=True, exist_ok=True)
            raw_path.write_bytes(data)
    count = int(tables["coverage"][0]["n"])
    if len(tables["stars"]) != count or len({r["oid"] for r in tables["stars"]}) != count:
        raise ValueError("La cardinalitat dels joins no coincideix amb el recompte TAP")
    children = defaultdict(dict)
    for link in tables["systems"]:
        children[link["parent"]][link["child"]] = {"name":link["child_name"], "gaia":link["gaia"],
            **{k: float(link[k]) if link[k] is not None else None for k in ("ra","dec","pmra","pmdec")}}
    rows = []
    for raw in tables["stars"]:
        row = {k: raw[k] for k in ("main_id","coo_bibcode","pm_bibcode","sp_type","otype","path","vqual","vref","bqual","bref")}
        for key in ("ra","dec","pmra","pmdec","plx_value","coo_err_maj","pm_err_maj","v","bmag"):
            row["b" if key == "bmag" else key] = float(raw[key]) if raw[key] is not None else None
        aliases = {" ".join(a.split()) for a in raw["ids"].split("|")
                   if a.startswith(("NAME ", "Gaia DR3 ", "HIP ", "HR ", "HD ", "* ", "** ", "V* "))}
        row["aliases"] = sorted(aliases)
        row["children"] = sorted(children[raw["oid"]].values(), key=lambda c: c["name"])
        rows.append(row)
    uses = Counter(alias for row in rows for alias in row["aliases"])
    for row in rows:
        # Una referència externa completa i unívoca es conserva quan canvia main_id.
        choices = [a for prefix in ("Gaia DR3 ", "HIP ", "HR ", "HD ", "* ", "** ", "V* ")
                   for a in row["aliases"] if a.startswith(prefix) and uses[a] == 1]
        row["key"] = "simbad:" + (choices[0] if choices else row["main_id"].strip())

    bins = Counter("V≤2.5" if r["v"]<=2.5 else "2.5<V≤4" if r["v"]<=4 else "4<V≤6.5" for r in rows)
    bins["6.5<V≤8 (consulta de control)"] = int(tables["extension"][0]["n"])
    regions = Counter(f"{min(5,int(r['ra']/60))},{min(3,int((1+math.sin(math.radians(r['dec'])))*2))}" for r in rows)
    metadata = {"source":"SIMBAD, CDS Strasbourg", "endpoint":ENDPOINT, "processor":2, "queries":QUERIES,
                "queried_at":datetime.now(UTC).isoformat(), "inputs":hashes, "frame":"ICRS J2000.0",
                "units":{"ra,dec":"deg","pmra,pmdec":"mas/yr","coo_err_maj,plx_value":"mas","v,b":"mag (Vega)"},
                "license":"ODbL 1.0 per a la base. Verificar drets dels continguts abans de redistribuir.",
                "limitations":"Selecció bibliogràfica amb V disponible, sense garantia de completesa.",
                "magnitude_bins":dict(bins), "regions_ra_sindec":dict(regions),"types":dict(Counter(r["otype"] for r in rows)),
                "missing_b":sum(r["b"] is None for r in rows)}
    if archive:
        provenance = archive/"queries.json"
        if replay:
            original = json.loads(provenance.read_text(encoding="utf8"))
            if original["queries"] != QUERIES or original["inputs"] != hashes:
                raise ValueError("Les consultes o els checksums de les entrades han canviat")
            metadata["queried_at"] = original["queried_at"]
        else:
            provenance.write_text(json.dumps(metadata,ensure_ascii=False), encoding="utf8")
    return publish_snapshot(path, rows, metadata, cancelled)


class SimbadTapAcquirer(ResourceAcquirer):
    async def acquire(self, job_id, descriptor, variant, active_tasks):
        from .simbad_batches import acquire, magnitude
        from terralab3d.infrastructure.adapters.simbad_store import store_path, summary
        cancelled = Event()
        path = store_path()
        try:
            limit = magnitude(dict(variant.metadata).get("magnitudeLimit", 8.0))
            previous = summary() or (self.repository.get_resource_state(descriptor.id,variant.id) or {}).get("manifestData") or {}
            metadata = dict(previous, requestedMagnitudeLimit=limit)
            self.repository.set_resource_state(descriptor.id, ResourceInstallState.DOWNLOADING, variant.id, manifest_data=metadata)
            await self._send_snapshot(DownloadJobSnapshot(job_id, descriptor.id, variant.id, ResourceInstallState.DOWNLOADING,
                                                         0,None,None,None,None,None), force=True)
            loop = asyncio.get_running_loop()
            def progress(completed, remaining, detail):
                if cancelled.is_set():
                    raise InterruptedError("Adquisició SIMBAD cancel·lada")
                snapshot = DownloadJobSnapshot(job_id, descriptor.id, variant.id, ResourceInstallState.DOWNLOADING,
                    path.stat().st_size if path.exists() else 0, None, None,
                    f"{completed} lots verificats · {detail}", None, None)
                loop.call_soon_threadsafe(lambda: asyncio.create_task(self._send_snapshot(snapshot, force=True)))
            manifest = await asyncio.to_thread(acquire, limit, cancelled, progress)
            size = path.stat().st_size
            self.repository.set_resource_state(descriptor.id, ResourceInstallState.READY, variant.id,
                                               resolved_path=str(path), downloaded_bytes=size, manifest_data=dict(manifest, requestedMagnitudeLimit=limit))
            await self._send_snapshot(DownloadJobSnapshot(job_id,descriptor.id,variant.id,ResourceInstallState.READY,
                                                         size,size,1,None,None,None),force=True)
        except asyncio.CancelledError:
            cancelled.set()
            raise
        except (OSError, ValueError, KeyError, ET.ParseError, sqlite3.Error) as exc:
            await self._fail_job(job_id, descriptor.id, variant.id, "SIMBAD_TAP", str(exc))
        finally:
            if active_tasks.get(job_id) is asyncio.current_task():
                active_tasks.pop(job_id)
