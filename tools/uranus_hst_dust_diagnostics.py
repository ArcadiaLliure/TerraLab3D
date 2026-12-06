"""Prova la sensibilitat de μ i ν al fons d'ACS/HRC, no genera perfils homologats."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from astropy.io import fits
from astropy.wcs import WCS
import numpy as np

from uranus_hst_acs_band import evaluate_band
from uranus_hst_ansae import AU_KM, Projection, ansa_profile, detector_solid_angles, register_moons, tangent_axes
from uranus_hst_calibration import MANIFEST, load_calibrated_product


BANDS = {"nu": ((66100, 69900), (56000, 80500)), "mu": ((86000, 103000), (74500, 116000))}


def fit_wings(sky_radius, angle_rad, signal, train, degree):
    """Fons suau en radi del cel i angle, ajustat fora de la banda i estels discrepants."""
    sigma_angle = np.deg2rad(22)
    center = float(np.median(np.log(sky_radius[train])))
    sample = np.polynomial.polynomial.polyvander2d(np.log(sky_radius)-center,angle_rad/sigma_angle,[degree,2])
    if np.count_nonzero(train) < (degree + 1) * 30:
        raise ValueError("No hi ha prou mostres fora de banda")
    x, y = sample[train], np.log(signal[train])
    active = np.ones(y.size,dtype=bool)
    for _ in range(6):
        params, _, rank, _ = np.linalg.lstsq(x[active],y[active],rcond=None)
        if rank < x.shape[1]:
            raise ValueError("Model empíric degenerat")
        residual = y-x @ params
        typical = np.median(residual[active])
        scatter = 1.4826 * np.median(np.abs(residual[active] - typical))
        if scatter <= 0:
            break
        new = np.abs(residual - typical) < 3.2 * scatter
        if np.array_equal(new,active):
            break
        if np.count_nonzero(new) < x.shape[1] * 8:
            raise ValueError("El fons no té suport després d'excloure discrepàncies")
        active = new
    return np.exp(sample @ params), float(scatter if scatter > 0 else 0)


def analyse_regions(major, minor, sky_radius, solid_angle, i_over_f, sigma_if, mu):
    output = {}
    angle = np.arctan2(minor,np.abs(major))
    radius = np.hypot(major,minor)
    for band, ((inner,outer),(lower,upper)) in BANDS.items():
        by_side = {}
        for sign, side in ((1,"plus"),(-1,"minus")):
            crop = (np.abs(angle) < np.deg2rad(22)) & (sign*major>0) & (
                radius >= lower) & (radius < upper) & (
                np.isfinite(i_over_f) & np.isfinite(sigma_if) & np.isfinite(sky_radius)
                & (sky_radius > 0))
            r, sky, a, value = radius[crop],sky_radius[crop],angle[crop],i_over_f[crop]
            train = ((r < inner - 1200) | (r > outer + 1200)) & (value>0)
            checks = {}
            edges = np.linspace(inner,outer,round((outer-inner)/600)+1)
            for degree in (2,3,4):
                background, scatter = fit_wings(sky,a,value,train,degree)
                # Retalla només extrems simètrics associats al fons, no el signe del senyal.
                okay = np.abs(value-background) < 5 * max(scatter,.000001) * background
                array = np.full(radius.shape,np.nan)
                measurement = (value-background)*mu
                array[crop] = np.where(okay,measurement,np.nan)
                profile = ansa_profile(major,minor,solid_angle,array,sigma_if*mu,edges,22)[side]
                valid_bins = sum(item["nPixels"]>0 for item in profile)
                if valid_bins == len(profile):
                    ew = sum(item["mean"]*(item["radiusKm"][1]-item["radiusKm"][0]) for item in profile)
                else:
                    ew = None
                checks[str(degree)] = {"normalEquivalentWidthKm":ew,"validRadialBins":valid_bins,
                                       "outOfBandRelativeResidualRobustSigma":scatter,
                                       "profile":profile}
            by_side[side]=checks
        output[band]=by_side
    return output


def reduce(directory, throughput_directory, p, manifest):
    calibration, flux, error = load_calibrated_product(directory,p,manifest)
    passband = evaluate_band(throughput_directory,p,calibration)
    geometry = p["geocentricProjectionCheck"]
    projection = Projection(geometry["observerDistanceAu"]*AU_KM,geometry["observerOpeningDeg"],
                            geometry["polePositionAngleDeg"])
    with fits.open(directory/p["file"]) as h:
        img = h["SCI",1]
        wcs = WCS(img.header,h)
        center, registration = register_moons(img.data,h["DQ",1].data,wcs,p["lunarAstrometry"])
        east, north = tangent_axes(wcs,flux.shape,center)
        major, minor = projection.ring_plane(east,north)
        area = detector_solid_angles(wcs,flux.shape)
        x,y = (wcs.wcs.crpix - 1).astype(int)
        reference_area = float(area[y,x])
    norm = np.pi*geometry["solarDistanceAu"]**2/(reference_area*passband["solarEquivalentFlamAtOneAu"])
    return {"fits":p["file"],"passband":passband,"registration":registration,
            "model":"diagnòstic de sensibilitat, cap perfil aprovat",
            "checks":analyse_regions(major,minor,np.hypot(east,north),area,flux*norm,error*norm,
                                      abs(np.sin(np.deg2rad(geometry["observerOpeningDeg"]))))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir",type=Path)
    parser.add_argument("throughput_dir",type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    print(json.dumps([reduce(args.archive_dir,args.throughput_dir,p,manifest) for p in manifest["products"]],
                     indent=2,allow_nan=False))


if __name__ == "__main__":
    main()
