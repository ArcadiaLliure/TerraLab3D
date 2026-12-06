"""Contrasta patrons de fons de PC1 amb dos registres, sense sostreure'ls."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
from itertools import combinations
import json
from pathlib import Path

from astropy.coordinates import SkyCoord
from astropy.wcs import WCS
from astropy.wcs.utils import wcs_to_celestial_frame
import numpy as np
from scipy.ndimage import map_coordinates, uniform_filter
from scipy.stats import spearmanr


@dataclass
class ControlFrame:
    residual_dn: np.ndarray
    support: np.ndarray
    x_center: float
    y_center: float
    wcs: WCS
    center: SkyCoord

    def prepare(self):
        y, x = np.indices(self.support.shape)
        detector_radius = np.hypot(x-self.x_center,y-self.y_center)
        bins = (detector_radius/4).astype(int)
        # Retirem el pendent radial comú abans de comparar estructures.
        detrended = np.zeros_like(self.residual_dn)
        used = self.support & np.isfinite(self.residual_dn)
        for k in np.unique(bins[used]):
            zone = used & (bins == k)
            detrended[zone] = self.residual_dn[zone] - np.median(self.residual_dn[zone])
        weights = uniform_filter(used.astype(float),size=3,mode="constant")
        smoothed = uniform_filter(detrended,size=3,mode="constant")
        return smoothed, weights > .999


def registrations(first, second, x, y):
    """Coord. detector i coord. angulars relatives al limbe ajustat."""
    point = first.wcs.pixel_to_world(x, y)
    offsets = point.transform_to(first.center.skyoffset_frame())
    sky = second.center.skyoffset_frame().realize_frame(offsets.data)
    native = sky.transform_to(wcs_to_celestial_frame(second.wcs))
    sx, sy = second.wcs.world_to_pixel_values(native.spherical.lon.deg,native.spherical.lat.deg)
    return (x,y),(sx,sy)


def sample(image, mask, xy):
    x,y = xy
    points = np.vstack((y,x))
    values = map_coordinates(image,points,order=1,mode="constant",cval=0,prefilter=False)
    coverage = map_coordinates(mask.astype(float),points,order=1,mode="constant",cval=0,prefilter=False)
    return values, coverage > .999


def compare(first, second, first_reduced, second_reduced):
    dx = second.x_center-first.x_center
    dy = second.y_center-first.y_center
    shift = float(np.hypot(dx,dy))
    a, mask = first_reduced
    y, x = np.nonzero(mask)
    decimated = (y % 4 == 0) & (x % 4 == 0)
    x,y = x[decimated],y[decimated]
    if shift < 5:
        b, valid = sample(*second_reduced,(x,y))
        count = int(valid.sum())
        pair = {"centerDisplacementPx":shift,"commonBlocks":count,
                "rejected":"Desplaçament inferior a cinc píxels"}
        if count >= 48 and min(np.ptp(a[y[valid],x[valid]]),np.ptp(b[valid])) > 0:
            pair["repeatabilityRhoDetectorOnly"] = float(spearmanr(a[y[valid],x[valid]],b[valid]).statistic)
        return pair
    detector, sky = registrations(first,second,x,y)
    b, detector_valid = sample(*second_reduced,detector)
    c, sky_valid = sample(*second_reduced,sky)
    common = detector_valid & sky_valid
    count = int(common.sum())
    if count < 48:
        return {"centerDisplacementPx":shift,"commonBlocks":count,"rejected":"Suport comú insuficient"}
    target = a[y[common],x[common]]
    fixed = b[common]
    shifted = c[common]
    if min(np.ptp(v) for v in (target,fixed,shifted)) <= 0:
        return {"centerDisplacementPx":shift,"commonBlocks":count,"rejected":"Sense variació en el suport comú"}
    return {"centerDisplacementPx":shift,"commonBlocks":count,
            "rhoDetector":float(spearmanr(target,fixed).statistic),
            "rhoSky":float(spearmanr(target,shifted).statistic)}


def main():
    from uranus_hst_wfpc2 import MANIFEST, analyse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    parser.add_argument("tiny_tim_dir", type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text())
    products = {p["root"]:p for p in manifest["products"]
                if p["filter"]=="F547M" and p["proposal"] in (6818,8634)}
    captures = {}
    analysed = analyse(args.archive_dir,psf=True,outer_outliers=True,
                       diffraction_dir=args.tiny_tim_dir,registrations=captures,roots=products)
    if set(captures) != set(products):
        missing = {row["root"]: row.get("rejectedReason", "Manca el model nominal")
                   for row in analysed if row["root"] not in captures}
        raise ValueError(f"No hi ha residus nominals per a totes les preses: {missing}")
    frames = {root: ControlFrame(*data) for root,data in captures.items()}
    stamps = {root:frame.prepare() for root,frame in frames.items()}
    dates = {root:datetime.fromisoformat(p["startUtc"]) for root,p in products.items()}
    result = []
    for a,b in combinations(sorted(frames,key=dates.get),2):
        if products[a]["proposal"] != products[b]["proposal"]:
            continue
        result.append({"first":a,"second":b,"proposal":products[a]["proposal"],
                       "days":(dates[b]-dates[a]).total_seconds()/86400,
                       **compare(frames[a],frames[b],stamps[a],stamps[b])})
    print(json.dumps(result,indent=2,ensure_ascii=False,allow_nan=False))


if __name__ == "__main__":
    main()
