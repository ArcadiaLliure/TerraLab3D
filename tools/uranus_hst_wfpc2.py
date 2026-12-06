"""Primera reducció fotomètrica de l’ε a baixa fase amb HST/WFPC2 i CALSPEC."""
from __future__ import annotations

import argparse
from io import BytesIO
import json
from pathlib import Path

from astropy.io import fits
from astropy.wcs import WCS
import numpy as np
import spiceypy

from uranus_hst_acs_stack import planetocentric_latitude
from uranus_hst_wfpc2_psf import moon_stamp, slit_recovery
from uranus_hst_wfpc2_diffraction import centered_kernel, disc_basis, planet_prediction
from uranus_hst_wfpc2_artifacts import flag_outer_outliers
from uranus_hst_wfpc2_transverse import transverse_residual
from uranus_hst_ansae import AU_KM, Projection, detector_solid_angles, fit_limb, tangent_axes, unit_vectors
from uranus_pps_profiles import verified
from uranus_photon_calibration import solar_equivalent_flam
from uranus_ring_orbit_reference import MANIFEST as ORBITS, read_fit


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/hst-wfpc2-sources.json"



def focal_coordinates(east, north, ra_deg, dec_deg, distance_km, j2000_to_ring):
    axis = j2000_to_ring @ unit_vectors(ra_deg, dec_deg)
    ra, dec = np.deg2rad([ra_deg, dec_deg])
    tangent_east = j2000_to_ring @ np.array([-np.sin(ra), np.cos(ra), 0])
    tangent_north = j2000_to_ring @ np.array([-np.sin(dec) * np.cos(ra), -np.sin(dec) * np.sin(ra), np.cos(dec)])
    if abs(axis[2]) < 0.02:
        raise ValueError("Obertura massa petita per a la reducció WFPC2 actual")
    rays = axis + east[..., None] * tangent_east + north[..., None] * tangent_north
    along = np.divide(axis[2] * distance_km, rays[..., 2],
                      out=np.full(east.shape, np.nan), where=np.abs(rays[..., 2]) > 1e-12)
    return (np.where(along > 0, along, np.nan)[..., None] * rays - axis * distance_km,
            np.abs(rays[..., 2]) / np.linalg.norm(rays, axis=-1))


def integrated_ansa(radius, mask, solid_angle, i_over_f, mu, radial_offset, half_sector_deg=14):
    """Desenvolupament: conserva els dos sectors focals i més d’una finestra de PSF."""
    edges = np.arange(-4500., 4501., 500.)
    selected = mask & (np.abs(radial_offset) < edges[-1]) & (np.abs(radius[..., 1]) <=
               np.tan(np.deg2rad(half_sector_deg)) * np.abs(radius[..., 0]))
    result = {}
    for key, sign in (("plus", 1), ("minus", -1)):
        in_ansa = selected & (sign * radius[..., 0] > 0)
        x, v, w = radial_offset[in_ansa], i_over_f[in_ansa] * mu[in_ansa], solid_angle[in_ansa]
        bin_id = np.searchsorted(edges, x, side="right") - 1
        area = np.bincount(bin_id, weights=w, minlength=len(edges) - 1)
        n_pixels = np.bincount(bin_id, minlength=len(edges) - 1)
        aggregates = np.bincount(bin_id, weights=v * w, minlength=len(edges) - 1)
        means = np.divide(aggregates, area, out=np.full_like(area, np.nan), where=area > 0)
        mid = (edges[:-1] + edges[1:]) / 2
        # Fons local en cada ansa, sense extrapolació de l'albedo ni la PSF.
        # L'interval intern evita l'anell λ i no entra a la banda central de l'ε.
        inner = (x > -2500) & (x < -1700)
        outer = (x > 1700) & (x < 2700)
        if min(np.count_nonzero(inner), np.count_nonzero(outer)) < 8:
            raise ValueError(f"{key}: no hi ha prou mostres de fons")
        k, intercept = np.polyfit(x[inner | outer], v[inner | outer], 1)
        residual = means - (k * mid + intercept)
        windows = {}
        for half in (1000, 1500):
            in_signal = np.abs(mid) < half
            if np.any(~np.isfinite(residual[in_signal])):
                raise ValueError(f"{key}: cobertura radial incompleta")
            windows[str(half)] = float(np.sum(residual[in_signal] * np.diff(edges)[in_signal]))
        result[key] = {"focalSectorSign": sign, "normalEquivalentWidthKmByHalfWindowKm": windows,
                       "nPixelsByRadiusBin": n_pixels.tolist(),
                       "halfSectorDeg": half_sector_deg, "radiusEdgesKmRelativeToEpsilon": edges.tolist(),
                       "normalIOverFResidual": [float(x) if np.isfinite(x) else None for x in residual]}
    return result


def psf_check(img, mask, center, wcs, coordinates, offset, geometry, moons):
    """Compara recuperació de l'ε amb les fonts verificades a la mateixa presa."""
    moon_results = {}
    view = [geometry["rightAscensionDeg"],geometry["declinationDeg"]]
    to_approximate = np.array(wcs.world_to_pixel(center))-wcs.world_to_pixel_values(*view)
    grad_y, grad_x = np.gradient(offset)
    for name, ray in moons.items():
        guess = np.array(wcs.world_to_pixel_values(*ray))+to_approximate
        try:
            stamp = moon_stamp(img,mask,guess)
        except ValueError as exc:
            moon_results[name] = {"rejected":str(exc)}
            continue
        by_side = {}
        for side, sign in (("plus",1),("minus",-1)):
            near = mask & (abs(offset)<500)&(sign*coordinates[...,0]>0)&(
                abs(coordinates[...,1])<.15*abs(coordinates[...,0]))
            py, px = np.nonzero(near)
            if len(px)<4:
                continue
            rng = (np.median(grad_x[py,px]),np.median(grad_y[py,px]))
            values = {str(half):slit_recovery(stamp,rng,half) for half in (1000,1500)}
            by_side[side] = {"radialGradientKmPerPixel":[float(x) for x in rng],
                            "fractionInExtractionByHalfWindowKm":values}
            if not (0 < values["1000"] <= values["1500"] <= 1):
                by_side[side]["rejected"] = "La recuperació no és compatible amb una fracció física"
        moon_results[name] = {"detectorXY":[float(x) for x in stamp["xy"]],"coreSnrApprox":stamp["coreSnr"],
                              "localNoiseDn":stamp["noisePerPixel"],"sectors":by_side}
    return moon_results


def background_controls(coordinates, mask, area, i_over_f, mu, offset):
    """Falses anses exteriors: mateix extracte, sense ajustar-lo als resultats."""
    output = {}
    # Les finestres i els intervals de fons no coincideixen amb els
    # anells estrets ni amb la vora interior de ν als radis d'aquest estudi.
    for shift in (6000,8000,10000):
        try:
            measured = integrated_ansa(coordinates,mask,area,i_over_f,mu,offset-shift)
        except ValueError as exc:
            output[str(shift)] = {"rejected":str(exc)}
            continue
        output[str(shift)] = {side:row["normalEquivalentWidthKmByHalfWindowKm"]
                              for side,row in measured.items()}
    return output


def transverse_controls(coordinates, mask, area, i_over_f, mu, offset):
    """Reté cada ansa falsa: entrenament en flancs a la mateixa distància."""
    result = {}
    for shift in (6000,8000,10000):
        try:
            normal, stats = transverse_residual(coordinates,offset-shift,mask,i_over_f*mu)
            measured = integrated_ansa(coordinates,mask,area,normal,np.ones_like(mu),offset-shift)
            result[str(shift)] = {"training":stats, "newKm":{
                side:row["normalEquivalentWidthKmByHalfWindowKm"] for side,row in measured.items()}}
        except ValueError as exc:
            result[str(shift)] = {"rejected":str(exc)}
    return result


def diffraction_controls(directory, root, img, valid, center_xy, east, north, projection,
                         focal_xy, area, i_over_f, mu, offset, counts_to_if, flagged_outer=None, transverse=False, nominal_callback=None):
    opening = np.deg2rad(projection.observer_opening_deg)
    equator_km, pole_km = 25559.,24973.
    polar_apparent_km = np.hypot(equator_km*np.sin(opening),pole_km*np.cos(opening))
    basis, r = disc_basis(east,north,equator_km/projection.distance_km,
                         polar_apparent_km/projection.distance_km,projection.pole_pa_deg)
    models = {}
    for focus in (-4,0,4):
        path = directory/f"{root}_{focus:+d}"/"model00.fits"
        if not path.is_file():
            continue
        with fits.open(path) as hd:
            h = hd[0].header
            if (h.get("INSTRUME")!="WFPC_II_PC" or h.get("FILTER")!="F547M"
                    or abs(h.get("PIXSCALE",0)-.04555)>.0001
                    or np.linalg.norm(np.array([h["X_PSF"],h["Y_PSF"]])-center_xy)>2):
                raise ValueError(f"{root}: PSF incompatible amb la presa WFPC2")
            kernel = centered_kernel(hd[0].data)
        predicted, stats = planet_prediction(img,valid,basis,r,kernel)
        if focus == 0 and nominal_callback is not None:
            nominal_callback(img-predicted)
        corrected = i_over_f-counts_to_if*predicted
        profiles = integrated_ansa(focal_xy,valid,area,corrected,mu,offset)
        models[str(focus)] = {**stats,
            "epsilonCandidateKm":{side:q["normalEquivalentWidthKmByHalfWindowKm"] for side,q in profiles.items()},
            "outerBackgroundControls":background_controls(focal_xy,valid,area,corrected,mu,offset)}
        if flagged_outer is not None:
            models[str(focus)]["outerControlsAfterFlagging"] = background_controls(
                focal_xy,valid & ~flagged_outer,area,corrected,mu,offset)
        if transverse:
            mask = valid if flagged_outer is None else valid & ~flagged_outer
            models[str(focus)]["transverseOuterControls"] = transverse_controls(
                focal_xy,mask,area,corrected,mu,offset)
    return models


def read_hst(directory, product, solar, orbit, transform, psf=False, diffraction_dir=None, outer_outliers=False, transverse=False, registrations=None):
    root = product["root"]
    def open_product(ext):
        return fits.open(BytesIO(verified(directory / f"{root}_{ext}.fits", product["files"][ext])), checksum=True)
    with open_product("c0m") as science, open_product("c1m") as quality, open_product("c3t") as response:
        hdr, img, dq = science[0].header, science["SCI", 1], quality["SCI", 1]
        if (hdr["PROPOSID"] != product["proposal"] or hdr["INSTRUME"] != "WFPC2"
                or hdr["FILTNAM1"] != product["filter"] or hdr["FILTNAM2"].strip()
                or img.header["DETECTOR"] != 1 or dq.header["DETECTOR"] != 1
                or img.header["BUNIT"].strip().upper() != "COUNTS"
                or hdr["DOPHOTOM"] != "COMPLETE" or hdr["FLATCORR"] != "COMPLETE"
                or hdr["PHOTTAB"] != f"{root}_c3t.fits"
                or quality[0].header["ROOTNAME"].lower() != root
                or f"{hdr['DATE-OBS']}T{hdr['TIME-OBS']}" != product["startUtc"]):
            raise ValueError(f"{root}: calibratge WFPC2 no compatible")
        exptime, photflam = float(hdr["EXPTIME"]), float(img.header["PHOTFLAM"])
        if not (np.isfinite(exptime) and np.isfinite(photflam) and exptime > 0 and photflam > 0):
            raise ValueError(f"{root}: metadades fotomètriques invàlides")
        passband = response[1].data
        waves, throughput = [passband[key].astype(float) for key in ("WAVELENGTH","THROUGHPUT_1")]
        solar_band = solar_equivalent_flam(waves,throughput,solar["WAVELENGTH"],solar["FLUX"])
        pivot = np.sqrt(np.trapezoid(waves * throughput,x=waves) / np.trapezoid(throughput / waves,x=waves))
        if abs(pivot - img.header["PHOTPLAM"]) > 1:
            raise ValueError(f"{root}: resposta c3t no concorda amb la longitud d’ona pivot de PC1")
        g = product["geocentricProjectionCheck"]
        opening = planetocentric_latitude(g["observerOpeningDeg"],{"equator":25559,"pole":24973}) if psf else g["observerOpeningDeg"]
        projection = Projection(g["observerDistanceAu"] * AU_KM, opening,
                                g["polePositionAngleDeg"])
        wcs = WCS(img.header, science)
        if wcs.sip is None:
            raise ValueError(f"{root}: falta la transformació geomètrica SIP")
        valid = (dq.data == 0) & np.isfinite(img.data)
        center, limb = fit_limb(img.data, wcs, projection, (25559., 24973.))
        if limb["limbMedianAbsoluteResidualArcsec"] > 0.04:
            raise ValueError(f"{root}: registre del limbe insuficient per separar l'ε")
        area = detector_solid_angles(wcs, img.data.shape)
        x0, y0 = (wcs.wcs.crpix - 1).astype(int)
        reference_area = float(area[y0, x0])
        if not np.isfinite(reference_area) or reference_area <= 0:
            raise ValueError(f"{root}: àrea de píxel invàlida")
        counts = img.data.astype(float)
        counts_to_if = photflam/exptime/reference_area*np.pi*g["solarDistanceAu"]**2/solar_band
        i_over_f = counts*counts_to_if
        east,north = tangent_axes(wcs, img.data.shape, center)
        xy, mu = focal_coordinates(east,north,
            g["rightAscensionDeg"],g["declinationDeg"],projection.distance_km,transform)
        e, axis = orbit["eccentricity"], orbit["semiMajorKm"]
        r = np.hypot(xy[...,0],xy[...,1])
        offset = r - axis * (1 - e*e) / (1 + e * xy[...,0] / r)
        result = {"root":root,"role":product["role"],"filter":product["filter"],"exposureS":exptime,
                "phaseAtCenterDeg":g["phaseDeg"],"solarBandEquivalentFlam":solar_band,"pivotAngstrom":float(pivot),
                "referenceSolidAngleSr":reference_area,"photflamPerDNPerSecond":photflam,
                "limb":limb,"ansae":integrated_ansa(xy,valid,area,i_over_f,mu,offset)}
        if psf:
            result["empiricalPsfDiagnostic"] = psf_check(img.data.astype(float), valid,center,wcs,xy,offset,g,
                                                       product.get("psfMoonICRFDeg",{}))
            result["outerBackgroundControls"] = background_controls(xy,valid,area,i_over_f,mu,offset)
        flagged = None
        if outer_outliers and product["filter"]=="F547M":
            outer_zone = (offset>4000) & (r<66000)
            flagged, audit = flag_outer_outliers(counts,valid,outer_zone,hdr["ATODGAIN"])
            audit["controlsBefore"] = background_controls(xy,valid,area,i_over_f,mu,offset)
            audit["controlsAfter"] = background_controls(xy,valid & ~flagged,area,i_over_f,mu,offset)
            result["outerOutlierDiagnostic"] = audit
        if diffraction_dir is not None and product["filter"]=="F547M":
            retained = None
            if registrations is not None:
                # Només banda de fons externa: cap anell conegut entra al contrast.
                # La mateixa qualitat es demana abans d'alinear en qualsevol marc.
                support = valid & (r >= 55000) & (r <= 63500)
                if flagged is not None:
                    support &= ~flagged

                def retained(residual):
                    registrations[root] = (residual,support,*limb["centerDetectorXY"],wcs,center)

            result["diffractionDiagnostic"] = diffraction_controls(diffraction_dir,root,counts,valid,
                limb["centerDetectorXY"],east,north,projection,xy,area,i_over_f,mu,offset,counts_to_if,flagged,transverse,retained)
        return result


def analyse(directory, psf=False, diffraction_dir=None, outer_outliers=False, transverse=False,
            registrations=None, roots=None):
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    references = json.loads(ORBITS.read_text(encoding="utf-8"))
    solar = manifest["solarSpectrum"]
    with fits.open(BytesIO(verified(directory / solar["file"],solar["sha256"]))) as h:
        spectrum = h["SCI"].data.copy()
    orbit_ref = references["files"]["fit"]
    frame_ref = references["files"]["frame"]
    orbit = read_fit(verified(directory / orbit_ref["file"],orbit_ref["sha256"]).decode())["epsilon"]
    verified(directory / frame_ref["file"],frame_ref["sha256"])
    lsk = manifest["lsk"]
    verified(directory / lsk["file"],lsk["sha256"])
    results = []
    try:
        spiceypy.furnsh([str(directory / lsk["file"]),str(directory / frame_ref["file"])])
        for product in manifest["products"]:
            if roots is not None and product["root"] not in roots:
                continue
            epoch = product["geocentricProjectionCheck"]
            et = spiceypy.str2et(epoch["utcMidExposure"]) - epoch["observerDistanceAu"] * AU_KM / 299792.458
            transform = spiceypy.pxform("J2000","URING_EPSILON",et)
            try:
                results.append(read_hst(directory,product,spectrum,orbit,transform,psf=psf,
                                        diffraction_dir=diffraction_dir,outer_outliers=outer_outliers,
                                        transverse=transverse,registrations=registrations))
            except ValueError as exc:
                results.append({"root":product["root"],"role":product["role"],"rejectedReason":str(exc)})
    finally:
        spiceypy.kclear()
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir",type=Path)
    parser.add_argument("--empirical-psf",action="store_true",help="Diagnòstic amb llunes dels FITS, sense aplicar correccions.")
    parser.add_argument("--tinytim-psf",type=Path,help="Carpeta local de models PC1/F547M per presa i focus.")
    parser.add_argument("--outer-outliers",action="store_true",help="Audita impulsos als controls, sense retocar l'anell.")
    parser.add_argument("--transverse-controls",action="store_true",help="Compara un fons quadràtic amb flancs exteriors.")
    args = parser.parse_args()
    if args.transverse_controls and args.tinytim_psf is None:
        parser.error("--transverse-controls necessita --tinytim-psf")
    print(json.dumps(analyse(args.archive_dir,psf=args.empirical_psf or args.tinytim_psf is not None
                             or args.outer_outliers,diffraction_dir=args.tinytim_psf,
                             outer_outliers=args.outer_outliers,transverse=args.transverse_controls),indent=2,allow_nan=False))


if __name__ == "__main__":
    main()
