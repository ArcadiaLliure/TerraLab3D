"""Reducció ACS/HRC per òrbita amb plantilla de llum dispersada fora dels anells."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import warnings

from astropy.io import fits
from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import map_coordinates, minimum_filter
from scipy.optimize import least_squares

from uranus_hst_acs_band import evaluate_band
from uranus_hst_ansae import (
    AU_KM, Projection, ansa_profile, detector_solid_angles, register_moons, unit_vectors,
)
from uranus_hst_calibration import load_calibrated_product


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/hst-acs-orbits.json"
# Finestres àmplies emmascarades abans de construir la plantilla de dispersió.
EXCLUDED_KM = ((0,59000),(64100,71900),(83000,106000))
MEASUREMENT_KM = {"nu":(66100,69900),"mu":(86000,103000)}


def masked_translate(image: np.ndarray, grid_y: np.ndarray, grid_x: np.ndarray):
    """Mostreig bilineal amb màscara estricta: mai importa llum d'un píxel DQ."""
    valid = np.isfinite(image)
    points = [grid_y,grid_x]
    weight = map_coordinates(valid.astype(float),points,order=1,mode="constant",cval=0,prefilter=False)
    value = map_coordinates(np.where(valid,image,0),points,order=1,mode="constant",cval=0,prefilter=False)
    return np.where(weight >= 1-1e-10,value,np.nan)


def align_glare(reference: np.ndarray, image: np.ndarray, center_xy):
    """Desplaçament subpíxel dins d'una òrbita, amb les ales interiors no saturades.

    És registre *relatiu*: només s'utilitza si una exposició té un centre
    absolut ancorat a les llunes. El fons no ajusta el senyal dels anells.
    """
    cy, cx = center_xy[1], center_xy[0]
    gy, gx = np.indices(reference.shape,dtype=float)
    r = np.hypot(gx-cx,gy-cy)
    good = (r >= 100)&(r<=175)&(abs(gx-cx)>100)&(reference>0)&np.isfinite(reference)
    py, px = gy[good][::3],gx[good][::3]
    samples = np.log(reference[good][::3])
    if len(samples) < 500:
        raise ValueError("No hi ha prou ales interiors per al registre relatiu")
    finite = np.isfinite(image) & (image>0)
    # El conjunt de mostres es fixa abans de l'ajust. Un desplaçament no
    # pot premiar la pèrdua de punts amb residu gran a la vora d'una màscara.
    eroded = minimum_filter(finite,size=13,mode="constant",cval=0)
    safe = eroded[py.astype(int),px.astype(int)]
    samples, py, px = samples[safe],py[safe],px[safe]
    if len(samples) < 400:
        raise ValueError("El registre relatiu no té una màscara estable")
    logged = np.log(image,out=np.full_like(image,np.nan),where=finite)

    def errors(p):
        dx,dy,offset = p
        observed=map_coordinates(logged,[py+dy,px+dx],order=1,mode="constant",cval=np.nan)
        return np.nan_to_num(observed-samples-offset,nan=.25)

    fit=least_squares(errors,[0,0,0],bounds=([-5,-5,-.4],[5,5,.4]),loss="soft_l1",f_scale=.025)
    residual=float(np.median(np.abs(fit.fun)))
    if not fit.success or np.max(np.abs(fit.x[:2])) >= 4.99 or residual>.035:
        raise ValueError("El patró interior no admet el registre relatiu")
    return [float(center_xy[0]+fit.x[0]),float(center_xy[1]+fit.x[1])],residual


def supported_median(values: list[np.ndarray], minimum: int):
    if not values or minimum < 1:
        raise ValueError("Nombre mínim de mostres de mediana no vàlid")
    cube = np.stack(values)
    support = np.count_nonzero(np.isfinite(cube),axis=0)
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore",message="All-NaN slice encountered")
        median = np.nanmedian(cube,axis=0)
    return np.where(support >= minimum,median,np.nan),support


def outside_bands(radius):
    good = np.isfinite(radius)
    for lower,upper in EXCLUDED_KM:
        good &= (radius < lower) | (radius > upper)
    return good


@dataclass(frozen=True)
class OrbitImage:
    name: str
    i_f: np.ndarray
    uncertainty: np.ndarray
    major: np.ndarray
    minor: np.ndarray
    area: np.ndarray
    opening_sine: float
    observations: list[dict]

    @property
    def radius(self):
        return np.hypot(self.major,self.minor)


def grid(size):
    y,x = np.indices((size,size),dtype=float)
    return y-(size-1)/2,x-(size-1)/2


def planetocentric_latitude(latitude_deg, ellipsoid_km):
    """ObsSub-LAT (Horizons #14) és planetodètica, no l'obertura del pla."""
    ratio = ellipsoid_km["pole"]/ellipsoid_km["equator"]
    lat = np.deg2rad(latitude_deg)
    return float(np.rad2deg(np.arctan2(ratio**2 * np.sin(lat), np.cos(lat))))


def relative_tangent(wcs, x, y, center):
    ray = unit_vectors(*wcs.pixel_to_world_values(x,y))
    ra,dec = center.ra.rad,center.dec.rad
    axis = unit_vectors(center.ra.deg,center.dec.deg)
    east = np.array([-np.sin(ra),np.cos(ra),0])
    north = np.array([-np.sin(dec)*np.cos(ra),-np.sin(dec)*np.sin(ra),np.cos(dec)])
    dot = ray @ axis
    return (ray @ east)/dot,(ray @ north)/dot


class InsufficientOrbitCoverage(ValueError):
    """Una òrbita no té prou preses registrades per contribuir a la mediana."""


def assemble_orbit(directory, synphot, orbit, manifest):
    gy,gx = grid(720)
    arrays, errors, diagnostics, geometries = [], [], [], []
    anchor = next((p for p in orbit["products"] if p.get("lunarAstrometry")),None)
    if anchor is None:
        raise ValueError("Òrbita sense cap centre ancorat astromètricament")
    anchor_img = load_calibrated_product(directory,anchor,manifest)[1]
    with fits.open(directory/anchor["file"]) as h:
        sci=h["SCI",1]
        _, anchor_registration=register_moons(sci.data,h["DQ",1].data,WCS(sci.header,h),anchor["lunarAstrometry"])
    for product in orbit["products"]:
        calibration,flux,sigma = load_calibrated_product(directory,product,manifest)
        band = evaluate_band(synphot,product,calibration)
        reference = product["geocentricProjectionCheck"]
        opening_deg = planetocentric_latitude(reference["observerPlanetodeticLatitudeDeg"],
                                               manifest["referenceEllipsoidKm"])
        projection = Projection(reference["observerDistanceAu"]*AU_KM,opening_deg,
                                reference["polePositionAngleDeg"])
        with fits.open(directory/product["file"]) as h:
            science = h["SCI",1]
            wcs = WCS(science.header,h)
            if wcs.sip is None:
                raise ValueError("ACS sense geometria instrumental SIP")
            if product.get("lunarAstrometry") is not None:
                center,registration = register_moons(science.data,h["DQ",1].data,wcs,product["lunarAstrometry"])
            else:
                try:
                    center_xy,residual = align_glare(anchor_img,flux,anchor_registration["centerDetectorXY"])
                except ValueError as exc:
                    diagnostics.append({"file":product["file"],"rejectedRegistration":str(exc)})
                    continue
                center = wcs.pixel_to_world(*center_xy)
                registration = {"method":"relative-inner-glare","anchor":anchor["file"],"centerDetectorXY":center_xy,
                                "medianAbsoluteLogResidual":residual}
            x,y = registration["centerDetectorXY"]
            xi,yi = (wcs.wcs.crpix-1).astype(int)
            area = detector_solid_angles(wcs,flux.shape)
            nominal_area = float(area[yi,xi])
            norm = np.pi*reference["solarDistanceAu"]**2/(nominal_area*band["solarEquivalentFlamAtOneAu"])
            arrays.append(masked_translate(flux,gy+y,gx+x)*norm)
            errors.append(masked_translate(sigma,gy+y,gx+x)*norm)
            diagnostics.append({"file":product["file"],"registration":registration,"exposureS":calibration["exposureS"]})
            geometries.append((wcs, x, y, center, projection))
    if len(arrays)<2:
        raise InsufficientOrbitCoverage(f"{orbit['name']}: no s'accepta una imatge única: {diagnostics}")
    wcs, x, y, center, projection = geometries[len(geometries)//2]
    east, north = relative_tangent(wcs,gx+x,gy+y,center)
    major, minor = projection.ring_plane(east,north)
    central = (major,minor,masked_translate(detector_solid_angles(wcs,flux.shape),gy+y,gx+x),
               abs(np.sin(np.deg2rad(projection.observer_opening_deg))))
    minimum = max(2,len(arrays)//2)
    combined,_ = supported_median(arrays,minimum)
    # ERR és de la presa individual: ús conservador de l'escala de soroll,
    # no l'error fotomètric total ni un error formal falsament independent.
    error,_ = supported_median(errors,minimum)
    return OrbitImage(orbit["name"],combined,error,*central,diagnostics)


def detector_glare(target: OrbitImage, references: list[OrbitImage], minimum=2):
    target_blank = outside_bands(target.radius)
    templates, scales = [],{}
    for orbit in references:
        if orbit.name == target.name:
            continue
        blank = outside_bands(orbit.radius)
        overlap = blank & target_blank & np.isfinite(target.i_f) & np.isfinite(orbit.i_f) & (
            target.i_f > 0) & (orbit.i_f > 0)
        if np.count_nonzero(overlap) < 4000:
            continue
        scale = float(np.median(target.i_f[overlap]/orbit.i_f[overlap]))
        if not np.isfinite(scale) or scale <= 0:
            continue
        scales[orbit.name] = scale
        templates.append(np.where(blank,orbit.i_f*scale,np.nan))
    if not templates:
        raise ValueError("No hi ha òrbites independents amb solapament fora dels anells")
    return (*supported_median(templates,minimum),scales)


def measure(target: OrbitImage, references: list[OrbitImage], *, multiscale=False):
    if multiscale:
        from uranus_hst_acs_multiscale import multiscale_glare
        glare, support, references_used = multiscale_glare(target,references)
        details = {"method":"multiscale-diagnostic","referencesUsed":references_used,
                   "interpolatedPixels":int(np.count_nonzero((support<2)&np.isfinite(glare)))}
    else:
        glare,support,scales = detector_glare(target,references)
        details = {"method":"detector-median","referenceScales":scales}
    data = (target.i_f-glare)*target.opening_sine
    error = target.uncertainty*target.opening_sine
    result = {}
    for band,(inner,outer) in MEASUREMENT_KM.items():
        edges = np.linspace(inner,outer,round((outer-inner)/600)+1)
        profiles = ansa_profile(target.major,target.minor,target.area,data,error,edges,22)
        diagnostics = {}
        for side,profile in profiles.items():
            baseline = ansa_profile(target.major,target.minor,target.area,target.i_f,error,edges,22)[side]
            fractions = [p["nPixels"]/max(1,b["nPixels"]) for p,b in zip(profile,baseline,strict=True)]
            candidate = None
            if min(fractions) >= .8 and all(item["nPixels"] >= 12 for item in profile):
                candidate = sum(item["mean"]*(item["radiusKm"][1]-item["radiusKm"][0]) for item in profile)
            diagnostics[side] = {"fractionRetainedMin":min(fractions),
                                 "normalEquivalentWidthCandidateKm":candidate,"profile":profile}
        result[band] = diagnostics
    off_ring = outside_bands(target.radius)&np.isfinite(data)&(target.i_f > 0)
    off_fraction = (target.i_f[off_ring]-glare[off_ring])/target.i_f[off_ring]
    off_mad = float(1.4826*np.median(np.abs(off_fraction-np.median(off_fraction)))) if off_fraction.size else None
    return {"orbit":target.name,"science":target.observations,**details,
            "offBandResidualMad":off_mad,"validDetectorPixelsWithTwoReferenceOrbits":int(np.count_nonzero(support>=2)),
            "bands":result,"status":"diagnòstic, no utilitzable com a calibratge V"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir",type=Path)
    parser.add_argument("throughput_dir",type=Path)
    parser.add_argument("--multiscale", action="store_true", help="Diagnòstic de fons suau i patró del detector.")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    science = set(manifest["scienceOrbits"])
    reference = set(manifest["psfReferenceOrbits"])
    names = [o["name"] for o in manifest["orbits"]]
    if science & reference or not science or len(reference)<2 or set(names)!=science|reference or len(names)!=len(set(names)):
        raise ValueError("Grups de ciència i de referència no vàlids o solapats")
    orbits, rejected = [], {}
    for group in manifest["orbits"]:
        try:
            orbits.append(assemble_orbit(args.archive_dir,args.throughput_dir,group,manifest))
        except InsufficientOrbitCoverage as exc:
            if group["name"] in science:
                raise
            rejected[group["name"]] = str(exc)
    models = [o for o in orbits if o.name in reference]
    if len(models)<2:
        raise ValueError("No s'han pogut apilar almenys dues òrbites de referència")
    outputs = [measure(o,models,multiscale=args.multiscale) for o in orbits if o.name in science]
    print(json.dumps({"science":outputs,"references":{o.name:o.observations for o in models},
                      "rejectedReferenceOrbits":rejected},indent=2,allow_nan=False))



if __name__ == "__main__":
    main()
