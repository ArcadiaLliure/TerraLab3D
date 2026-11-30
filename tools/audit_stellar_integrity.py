"""Compara els catàlegs locals amb el control independent IAU-CSN del projecte."""
import argparse
from collections import Counter
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import time

import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"backend/src"))
from terralab3d.domain.stars.reconciliation import ARCSEC, directions, reconcile
from terralab3d.infrastructure.adapters.iau_star_names import IAU_STAR_NAMES_SHA256
from terralab3d.infrastructure.adapters.simbad_catalog import read_snapshot
from terralab3d.infrastructure.adapters.star_catalog_adapter import GaiaStarCatalogAdapter


def controls(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != IAU_STAR_NAMES_SHA256:
        raise ValueError("El control requereix l’edició IAU-CSN de 2022")
    records = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if line.startswith(("#","$")) or not line.strip():
            continue
        mag, band, hip, hd, ra, dec, *_ = line[80:].split()
        if band == "V" and float(mag)<=6.5:
            records[line[:18].strip()] = (float(ra),float(dec),float(mag),
                                         {f"HIP {hip}",f"HD {hd}",line[36:49].strip()})
    return records


def audit(snapshot, gaia_dir, iau_path, legacy_dir):
    import psutil  # Només per a la mesura d’RSS del procés d’auditoria.
    started = time.perf_counter()
    manifest, rows = read_snapshot(snapshot)
    loaded = time.perf_counter()
    gaia = GaiaStarCatalogAdapter(gaia_dir).load_general_catalog() if gaia_dir else None
    before = time.perf_counter()
    resident = reconcile(gaia, rows)
    after = time.perf_counter()
    batch = resident.batch
    iau = controls(iau_path)
    candidates = cKDTree(directions(batch.ra,batch.dec))
    scene = json.loads((ROOT/"docs/reference-scenarios/stellar-catalog-integrity.json").read_text(encoding="utf8"))
    groups = scene["references"]
    groups["controls"] = scene["additional"]
    stats = {}
    orion_vectors = {}
    total = Counter()
    keys = {a:i for i,r in batch.simbad.items() for a in [r["main_id"], *r["aliases"]]}
    for name,(ra,dec,v,aliases) in iau.items():
        xyz = directions([ra],[dec])[0]
        near = candidates.query_ball_point(xyz,scene["limits"]["referenceArcsec"]*ARCSEC)
        identified = [i for i in near if i in batch.simbad and
                      (aliases.intersection(batch.simbad[i]["aliases"]) or "NAME "+name in batch.simbad[i]["aliases"])]
        total["control_iau"] += 1
        if len(identified) != 1:
            stats[name] = {"estat":"sense correspondència unívoca", "candidats":len(identified)}
            continue
        i = identified[0]
        total["identitat_i_posicio"] += 1
        r=batch.simbad[i]
        if name in groups["Ori"]:
            orion_vectors[name] = (xyz, candidates.data[i])
        delta=abs(r["v"]-v)
        if delta<=scene["limits"]["referenceMagnitude"]:
            total["dins_tolerancia_V"] += 1
        stats[name] = {"arcsec":round(float(np.linalg.norm(candidates.data[i]-xyz)/ARCSEC),3),
                       "delta_V":round(delta,3), "tipus":r["otype"],"dins_tolerancia_V":delta<=scene["limits"]["referenceMagnitude"]}
        if delta > scene["limits"]["referenceMagnitude"]:
            stats[name]["referencia_V"] = r["vref"]
            stats[name]["qualitat_V"] = r["vqual"]
    belt = {}
    for a,b in (("Mintaka","Alnilam"), ("Alnilam","Alnitak"), ("Mintaka","Alnitak")):
        if a in orion_vectors and b in orion_vectors:
            angles = [np.arctan2(np.linalg.norm(np.cross(u,v)), np.dot(u,v))
                      for u,v in zip(orion_vectors[a],orion_vectors[b],strict=True)]
            belt[a+"–"+b] = {"separacio_resident_graus":round(float(np.degrees(angles[1])),6),
                             "residu_IAU_arcsec":round(float(abs(angles[1]-angles[0])/ARCSEC),3)}
    selected = {k:{n:stats.get(n,{"font":"SIMBAD", "designacio_resident":n in keys,
                                  "control_IAU_2022":False}) for n in names} for k,names in groups.items()}
    old = np.load(io.BytesIO(subprocess.check_output(["git","show",
        "cd816278483970dff98cecf7eb6f9eba8cc46054:backend/src/terralab3d/data/fallback_catalog.npz"],cwd=ROOT)))
    legacy=GaiaStarCatalogAdapter(legacy_dir).load_general_catalog()
    supplement=old["mag"] < np.min(legacy.mag)-1e-4
    before_trees = {"reserva":cKDTree(directions(old["ra"],old["dec"])),
                    "gaia":cKDTree(directions(legacy.ra,legacy.dec)),
                    "general_antic":cKDTree(directions(np.r_[legacy.ra,old["ra"][supplement]],
                                                       np.r_[legacy.dec,old["dec"][supplement]]))}
    orion={}
    for name in groups["Ori"]:
        ra,dec,*_=iau[name]
        xyz = directions([ra],[dec])[0]
        orion[name]={k:round(float(2*np.arcsin(tree.query(xyz)[0]/2)/ARCSEC),2) for k,tree in before_trees.items()}
    gaia_dir = Path(gaia_dir) if gaia_dir else None
    return {"counts":resident.counts, "residents":len(batch), "manifest":{
            k:manifest[k] for k in ("count","sha256","queried_at","magnitude_bins","regions_ra_sindec","types","missing_b","inputs","queries")},
            "comparacio_IAU":dict(total), "constellacions":selected, "orio_abans_arcsec":orion, "cinturo_orio":belt,
            "timings_ms":{"simbad":round((loaded-started)*1000,1),"gaia":round((before-loaded)*1000,1),
                          "reconciliacio":round((after-before)*1000,1)},
            "rss_bytes_proces_auditoria":psutil.Process(os.getpid()).memory_info().rss,
            "referencies_per_camp":{key:dict(Counter(r[key] or "desconeguda" for r in rows))
                                    for key in ("bref","vref","coo_bibcode","pm_bibcode")}}


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("snapshot",type=Path)
    p.add_argument("iau",type=Path)
    p.add_argument("legacy",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--gaia",type=Path)
    args=p.parse_args()
    args.output.write_text(json.dumps(audit(args.snapshot,args.gaia,args.iau,args.legacy),
                                      ensure_ascii=False,indent=2)+"\n",encoding="utf8")
