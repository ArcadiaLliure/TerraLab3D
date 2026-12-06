"""Comprova la geometria i els píxels vàlids de preses WFC3/UVIS d’Urà."""
from __future__ import annotations

import argparse
import hashlib
from itertools import combinations
import json
from pathlib import Path

from astropy.io import fits
from astropy.time import Time
from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import uniform_filter
import spiceypy as spice

from uranus_hst_ansae import Projection, fit_limb, tangent_axes
from uranus_hst_wfc3_holdout import predict
from uranus_hst_wfc3_optical_holdout import compare_optical, signal
from uranus_hst_wfc3_radial_holdout import RadialFrame, evaluate
from uranus_hst_wfpc2 import focal_coordinates
from uranus_hst_wfpc2_diffraction import centered_kernel, disc_basis, planet_prediction
from uranus_hst_wfpc2_prescreen import overlap
from uranus_hst_wfpc2_registration import ControlFrame, compare
from uranus_ring_orbit_reference import MANIFEST as ORBITS

RANGES_KM = {"epsilon":[49600,52700],"background":[55000,63500],
             "nu":[66100,69900],"mu":[86000,103000]}


def coverage_by_side(radius, focal, valid):
    result = {}
    for key,(inner,outer) in RANGES_KM.items():
        band = (radius >= inner) & (radius < outer)
        result[key] = {}
        for label,sign in (("plus",1),("minus",-1)):
            sector = band & (sign*focal[...,0]>0) & (
                np.abs(focal[...,1]) < np.tan(np.deg2rad(14))*np.abs(focal[...,0]))
            total = int(np.count_nonzero(sector))
            result[key][label] = [int(np.count_nonzero(sector & valid)),total]
    return result


def load_psf(path, chip):
    with fits.open(path) as hd:
        h = hd[0].header
        if (h.get("INSTRUME") != f"WFC3_UVIS{chip}" or h.get("FILTER") != "F547M"
                or abs(h.get("PIXSCALE",0)-.04)>.0001 or min(hd[0].data.shape)<400):
            raise ValueError(f"{path}: nucli òptic WFC3 no compatible")
        return centered_kernel(hd[0].data),hashlib.sha256(path.read_bytes()).hexdigest()


def inspect(path, models=None, *, radial=False, optical=False):
    with fits.open(path, checksum=True) as hd:
        h, sci, qual, err = hd[0].header, hd["SCI",1], hd["DQ",1], hd["ERR",1]
        q = sci.header
        if (h["INSTRUME"]!="WFC3" or h["DETECTOR"]!="UVIS" or h["FILTER"]!="F547M"
                or h["FLATCORR"]!="COMPLETE" or h["PHOTCORR"]!="COMPLETE"
                or q["BUNIT"].strip().upper()!="ELECTRONS" or not q["PHOTFLAM"]>0
                or sci.data.shape!=qual.data.shape or sci.data.shape!=err.data.shape):
            raise ValueError(f"{path.name}: producte WFC3 no compatible")
        wcs = WCS(q, hd)
        if wcs.sip is None:
            raise ValueError(f"{path.name}: el producte no proporciona WCS/SIP")
        et=spice.str2et(Time(.5*(h["EXPSTART"]+h["EXPEND"]),format="mjd",scale="utc").isot)
        look,light=spice.spkpos("799",et,"J2000","LT+S","399")
        emission=et-light
        distance,ra,dec=spice.recrad(look)
        frame=spice.pxform("J2000","URING_EPSILON",emission)
        pole=spice.pxform("URANUS_EQUATORIAL","J2000",emission)[:,2]
        sight=look/distance
        east=np.cross([0,0,1.],sight)
        east/=np.linalg.norm(east)
        north=np.cross(sight,east)
        pa=np.rad2deg(np.arctan2(east@pole,north@pole))
        opening=np.rad2deg(np.arcsin(np.clip(-sight@pole,-1.,1.)))
        projection=Projection(distance,opening,pa)
        valid=(qual.data==0)&np.isfinite(sci.data)&np.isfinite(err.data)&(err.data>0)
        center, stats=fit_limb(sci.data,wcs,projection,(25559.,24973.))
        if stats["limbMedianAbsoluteResidualArcsec"]>.04:
            raise ValueError(f"{path.name}: registre del limbe insuficient")
        tx,ty=tangent_axes(wcs,sci.data.shape,center)
        xy,_=focal_coordinates(tx,ty,np.rad2deg(ra),np.rad2deg(dec),distance,frame)
        radius=np.hypot(xy[...,0],xy[...,1])
        safe=valid&(radius>=55000)&(radius<=63500)
        smoothed=uniform_filter(safe.astype(float),size=3,mode="constant")>.999
        # Només es poden comparar coordenades de detector amb la mateixa finestra i binning.
        detector=[q["CCDCHIP"],q["LTV1"],q["LTV2"],q["BINAXIS1"],q["BINAXIS2"],list(sci.data.shape)]
        limb_region=np.hypot(tx,ty) < 25559./distance
        saturated=int(np.count_nonzero(limb_region & ((qual.data.astype(int)&(256|2048))!=0)))
        result={"root":h["ROOTNAME"],"proposal":h["PROPOSID"],"filter":h["FILTER"],
                "aperture":h["APERTURE"],"utc":spice.et2utc(et,"ISOC",3),
                "cte":h.get("PCTECORR"),"detector":detector,"orientatDeg":q["ORIENTAT"],
                "openingDeg":float(opening),"limb":stats,"saturatedDiscPixels":saturated,
                "discSamples":int(np.count_nonzero(limb_region)),
                "photflam":q["PHOTFLAM"],"validBySide":coverage_by_side(radius,xy,valid)}
        residual = None
        injection = None
        if models is not None:
            kernel, key = load_psf(models/h["ROOTNAME"]/"model00.fits",q["CCDCHIP"])
            # El disc es determina amb píxels interiors; no es modela l'anell amb aquest ajust.
            b = np.deg2rad(opening)
            oval = np.hypot(25559.*np.sin(b),24973.*np.cos(b))
            basis,r = disc_basis(tx,ty,25559./distance,oval/distance,float(pa))
            counts = sci.data.astype(float)
            predicted, errors = planet_prediction(counts,valid,basis,r,kernel)
            residual = counts-predicted
            if optical:
                artificial = signal(xy,kernel)
                injected = counts+artificial
                predicted_injected,_ = planet_prediction(injected,valid,basis,r,kernel)
                injection = (artificial,injected-predicted_injected)
            result["tinyTimDiagnostic"] = {"psfSha256":key,**errors}
        frame = ControlFrame(residual,safe,*stats["centerDetectorXY"],wcs,center)
        basic = (frame,smoothed,result)
        with_radial = (*basic,RadialFrame(residual,valid,xy))
        return (*with_radial,injection) if optical else with_radial if radial else basic


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kernels",type=Path)
    parser.add_argument("captures",nargs="+",type=Path)
    parser.add_argument("--tinytim-psf",type=Path)
    parser.add_argument("--holdout",action="store_true")
    parser.add_argument("--radial-holdout",action="store_true")
    parser.add_argument("--optical-holdout",action="store_true")
    args=parser.parse_args()
    if (args.holdout or args.radial_holdout or args.optical_holdout) and args.tinytim_psf is None:
        parser.error("El contrast reservat requereix --tinytim-psf")
    fk=json.loads(ORBITS.read_text())["files"]["frame"]
    if hashlib.sha256((args.kernels/fk["file"]).read_bytes()).hexdigest()!=fk["sha256"]:
        raise ValueError("Marc PDS4 no verificat")
    for filename in ("naif0012.tls","pck00011.tpc","de440s.bsp","ura111.bsp",fk["file"]):
        spice.furnsh(str(args.kernels/filename))
    results=[(path,inspect(path,args.tinytim_psf,radial=args.radial_holdout,optical=args.optical_holdout)) for path in args.captures]
    captures=[{**entry[2],"file":path.name,"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
              for path,entry in results]
    reduced = {e[2]["root"]:e[0].prepare() for _,e in results} if args.tinytim_psf else {}
    pairs=[]
    for (_,a),(_,b) in combinations(results,2):
        if a[2]["detector"]!=b[2]["detector"]:
            pairs.append({"first":a[2]["root"],"second":b[2]["root"],"rejected":"Finestra del detector diferent"})
            continue
        shift, common=overlap(a[:3],b[:3])
        row={"first":a[2]["root"],"second":b[2]["root"],
             "shiftDetectorPixels":shift,"commonControlBlocksUpperBound":common,
             "discriminates":shift>=5 and common>=48}
        if reduced:
            row["backgroundContrast"]=compare(a[0],b[0],reduced[row["first"]],reduced[row["second"]])
        pairs.append(row)
    output={"captures":captures,"pairs":pairs}
    if args.holdout or args.radial_holdout or args.optical_holdout:
        detector=captures[0]["detector"]
        proposal=captures[0]["proposal"]
        if any(c["detector"]!=detector or c["proposal"]!=proposal for c in captures):
            parser.error("El contrast reservat requereix la mateixa finestra, filtre i programa")
    if args.holdout:
        by_root={e[2]["root"]:e[0] for _,e in results}
        output["holdout"]={root:predict(by_root,reduced,root) for root in by_root}
    if args.radial_holdout:
        frames = {e[2]["root"]:e[3] for _,e in results}
        output["radialHoldout"] = {
            key: {side: evaluate(frames,key,sign) for side,sign in (("plus",1),("minus",-1))}
            for key in frames
        }
    if args.optical_holdout:
        frames = {e[2]["root"]:e[3] for _,e in results}
        output["opticalHoldout"] = {
            e[2]["root"]: {side: compare_optical(frames,e[2]["root"],*e[4],sign)
                            for side,sign in (("plus",1),("minus",-1))}
            for _,e in results
        }
    print(json.dumps(output,indent=2,ensure_ascii=False,allow_nan=False))


if __name__=="__main__":
    main()
