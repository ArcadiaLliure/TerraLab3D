"""Preselecció de preses d'Urà per cobertura, abans de mirar residus."""
from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
from io import BytesIO
from itertools import combinations
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from astropy.io import fits
from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import uniform_filter
import spiceypy as spice

from uranus_hst_ansae import Projection, fit_limb, tangent_axes
from uranus_hst_wfpc2 import focal_coordinates
from uranus_hst_wfpc2_registration import ControlFrame, registrations, sample
from uranus_ring_orbit_reference import MANIFEST as ORBITS

TARGETS = ("URANUS", "URANUS-BLUE", "URANUS-WFPC2-BLUE")
MAST = "https://mast.stsci.edu/api/v0/invoke"


def search():
    query = {"service":"Mast.Caom.Filtered", "params":{
        "columns":"obs_id,proposal_id,target_name,instrument_name,filters,t_exptime",
        "filters":[{"paramName":key,"values":values} for key,values in (
            ("obs_collection",["HST"]), ("target_name",list(TARGETS)), ("filters",["F547M"]),
            ("instrument_name",["WFPC2/PC"]),
        )],
    }, "format":"json", "pagesize":1000, "page":1}
    with urlopen(MAST,data=urlencode({"request":json.dumps(query)}).encode(),timeout=30) as reply:
        response = json.load(reply)
    if response["status"]!="COMPLETE" or len(response["data"]) >= 1000:
        raise ValueError("La cerca MAST no és completa")
    return response["data"]


def read_capture(path, product):
    root = product["obs_id"]
    scipath, dqpath = (path/f"{root}_{ext}.fits" for ext in ("c0m","c1m"))
    payloads = [f.read_bytes() for f in (scipath,dqpath)]
    hashes = [hashlib.sha256(raw).hexdigest() for raw in payloads]
    with fits.open(BytesIO(payloads[0]),checksum=True) as hd, fits.open(BytesIO(payloads[1]),checksum=True) as dq:
        h, sci, qual = hd[0].header, hd["SCI",1], dq["SCI",1]
        if (h["ROOTNAME"].lower() != root or dq[0].header["ROOTNAME"].lower() != root
                or h["INSTRUME"]!="WFPC2" or h["PROPOSID"]!=int(product["proposal_id"])
                or h["FILTNAM1"]!="F547M" or h["FILTNAM2"].strip()
                or sci.header["DETECTOR"]!=1 or qual.header["DETECTOR"]!=1
                or h["FLATCORR"]!="COMPLETE" or h["DOPHOTOM"]!="COMPLETE"):
            raise ValueError("Producte científic no compatible amb PC1 F547M")
        utc = f"{h['DATE-OBS']}T{h['TIME-OBS']}"
        et = spice.str2et(utc)+float(h["EXPTIME"])/2
        look, lt = spice.spkpos("799",et,"J2000","LT+S","399")
        emission = et-lt
        distance,ra,dec = spice.recrad(look)
        frame = spice.pxform("J2000","URING_EPSILON",emission)
        pole = spice.pxform("URANUS_EQUATORIAL","J2000",emission)[:,2]
        eye = look/distance
        east = np.cross([0,0,1.],eye)
        east /= np.linalg.norm(east)
        north = np.cross(eye,east)
        pa = np.rad2deg(np.arctan2(east@pole,north@pole))
        opening = np.rad2deg(np.arcsin(np.clip(-eye@pole,-1,1)))
        if abs(eye@frame[2]) < .02:
            raise ValueError("Massa a prop del cantell per al model de projecció actual")
        proj = Projection(distance,opening,pa)
        wcs = WCS(sci.header,hd)
        if wcs.sip is None:
            raise ValueError("El FITS no proporciona transformació SIP")
        valid = (qual.data==0)&np.isfinite(sci.data)
        center, stats = fit_limb(sci.data,wcs,proj,(25559.,24973.))
        if stats["limbMedianAbsoluteResidualArcsec"]>.04:
            raise ValueError("Centre del limbe insuficient")
        tx,ty = tangent_axes(wcs,sci.data.shape,center)
        xy,_ = focal_coordinates(tx,ty,np.rad2deg(ra),np.rad2deg(dec),distance,frame)
        radius = np.hypot(xy[...,0],xy[...,1])
        support = valid & (radius>=55000)&(radius<=63500)
        smoothed = uniform_filter(support.astype(float),size=3,mode="constant")>.999
        # Només cal la geometria i la qualitat; no s'aprèn de la intensitat del fons.
        return (ControlFrame(None,support,*stats["centerDetectorXY"],wcs,center),smoothed,
                {"startUtc":utc,"openingDeg":float(opening),"limb":stats,
                 "c0mSha256":hashes[0],"c1mSha256":hashes[1],
                 "validControlPixels":int(np.count_nonzero(support))})


def overlap(a,b):
    first,mask,_ = a
    second,mask_b,_ = b
    shift = float(np.hypot(first.x_center-second.x_center,first.y_center-second.y_center))
    if shift < 5:
        return shift, 0
    y,x = np.nonzero(mask)
    select = (x%4==0)&(y%4==0)
    detector,sky = registrations(first,second,x[select],y[select])
    _,det_mask = sample(mask_b,mask_b,detector)
    _,sky_mask = sample(mask_b,mask_b,sky)
    return shift,int(np.count_nonzero(det_mask&sky_mask))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--discover",action="store_true",help="Torna la resposta de catàleg MAST filtrada.")
    parser.add_argument("--catalog", type=Path)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--kernels", type=Path)
    args = parser.parse_args()
    if args.discover:
        print(json.dumps(search(),indent=2))
        return
    if not all((args.catalog,args.archive,args.kernels)):
        parser.error("Calen les rutes --catalog, --archive i --kernels")
    fk = json.loads(ORBITS.read_text())["files"]["frame"]
    if hashlib.sha256((args.kernels/fk["file"]).read_bytes()).hexdigest()!=fk["sha256"]:
        raise ValueError("Marc PDS4 no verificat")
    files = ("naif0012.tls","pck00011.tpc","de440s.bsp","ura111.bsp",fk["file"])
    for filename in files:
        spice.furnsh(str(args.kernels/filename))
    rows = json.loads(args.catalog.read_text())
    captures,metadata,rejected,pairs = {},{},{},[]
    for product in rows:
        root = product["obs_id"]
        try:
            captures[root]=read_capture(args.archive,product)
            metadata[root] = {**product,**captures[root][2]}
        except (ValueError, KeyError, OSError) as exc:
            rejected[root] = str(exc)
    best = None
    tested = 0
    displaced = 0
    for a,b in combinations(sorted(captures,key=lambda n:metadata[n]["startUtc"]),2):
        tested += 1
        shift,common = overlap(captures[a],captures[b])
        if shift < 5:
            continue
        displaced += 1
        days = (datetime.fromisoformat(metadata[b]["startUtc"])-
                datetime.fromisoformat(metadata[a]["startUtc"])).total_seconds()/86400
        gap = abs(metadata[b]["openingDeg"]-metadata[a]["openingDeg"])
        pair = {"first":a,"second":b,"commonBlocksUpperBound":common,
                      "centerDisplacementPx":shift,"days":days,"openingDifferenceDeg":gap,
                      "sameProposal":metadata[a]["proposal_id"]==metadata[b]["proposal_id"]}
        if best is None or common > best["commonBlocksUpperBound"]:
            best = pair
        if common >= 48:
            pairs.append(pair)
    pairs.sort(key=lambda p:(not p["sameProposal"],p["days"],p["openingDifferenceDeg"],-p["commonBlocksUpperBound"]))
    print(json.dumps({"captures":metadata,"rejected":rejected,"pairsExamined":tested,
                      "withDisplacement":displaced,"bestOverlap":best,"pairs":pairs},
                     indent=2,ensure_ascii=False,allow_nan=False))


if __name__ == "__main__":
    main()
