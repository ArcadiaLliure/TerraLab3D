"""Diagnòstic de cobertura i saturació d'exposicions ACS/HRC F606W d'Urà."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from astropy.coordinates import SkyCoord
from astropy.io import fits
from astropy.time import Time
from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import binary_dilation

from uranus_hst_acs_stack import planetocentric_latitude, relative_tangent
from uranus_hst_ansae import AU_KM, Projection, fit_limb, register_moons

SATURATION = 256 | 2048
EPSILON_WINDOW_KM = (49_500, 52_800)


def read_exposure(path):
    with fits.open(path) as hdus:
        p = hdus[0].header
        sci = hdus["SCI", 1]
        if (p["INSTRUME"], p["DETECTOR"], p["FILTER1"], p["FILTER2"], sci.header["BUNIT"]) != (
            "ACS", "HRC", "F606W", "CLEAR2S", "ELECTRONS",
        ):
            raise ValueError(f"{path.name}: cal ACS/HRC F606W FLT en electrons.")
        utc = Time((p["EXPSTART"] + p["EXPEND"]) / 2, format="mjd", scale="utc").isot
        exposure = float(p["EXPTIME"])
        dq = hdus["DQ", 1].data.copy()
        wcs = WCS(sci.header, hdus)
        rate = sci.data.astype(float) / exposure
    return utc, exposure, dq, wcs, rate


def measure(paths, geometry, *, register=False):
    frames = [read_exposure(path) for path in paths]
    anchor = frames[0]
    if not all(anchor[1] < frame[1] for frame in frames[1:]):
        raise ValueError("La presa curta precedeix totes les llargues.")
    ybright, xbright = np.nonzero(anchor[4] > 0.45 * np.nanmax(anchor[4]))
    center_xy = [float(np.median(xbright)), float(np.median(ybright))]
    results = []
    for path, (utc, exposure, dq, wcs, rate) in zip(paths, frames, strict=True):
        saturated = (dq & SATURATION) != 0
        # Aquesta dilatació només estima cobertura; no elimina les ales òptiques.
        guard = binary_dilation(saturated, iterations=4)
        usable = (dq == 0) & ~guard & np.isfinite(rate)
        g = geometry[utc]
        xy = [float(v) for v in wcs.world_to_pixel(SkyCoord(g["ra"], g["dec"], unit="deg"))]
        projection = Projection(
            g["observerAu"] * AU_KM,
            planetocentric_latitude(g["latitude"], {"pole": 24973, "equator": 25559}),
            g["polePa"],
        )
        registration = None
        limb_difference = None
        if register:
            if "moons" not in g:
                raise ValueError(f"{path.name}: no té dues llunes de referència.")
            center, registration = register_moons(
                rate * exposure, dq, wcs, {"uranusICRFDeg": [g["ra"], g["dec"]], "moons": g["moons"]},
            )
            xy = registration["centerDetectorXY"]
            if path == paths[0]:
                _, limb = fit_limb(rate, wcs, projection, (25559., 24973.))
                limb_difference = float(np.linalg.norm(np.asarray(xy) - limb["centerDetectorXY"]))
                if limb_difference > 1:
                    raise ValueError("El registre amb llunes no supera el control del limbe curt.")
        # Sense llunes només és una preselecció, no registre de precisió: un centre geocèntric no és
        # el centre vist per Hubble. El mostreig ±20 px en mostra la sensibilitat.
        y, x = np.indices(rate.shape, dtype=float)
        roi = np.s_[max(0, round(xy[1]) - 225):round(xy[1]) + 226,
                    max(0, round(xy[0]) - 225):round(xy[0]) + 226]
        def sectors(cx, cy, *, profile=False):
            major, minor = projection.ring_plane(*relative_tangent(
                wcs, x[roi], y[roi], wcs.pixel_to_world(cx, cy),
            ))
            radius = np.hypot(major, minor)
            wedge = np.abs(minor) <= np.tan(np.deg2rad(22)) * np.abs(major)
            search = (radius >= EPSILON_WINDOW_KM[0]) & (radius < EPSILON_WINDOW_KM[1])
            search &= wedge
            output = []
            for sign in (-1, 1):
                sector = search & (sign * major > 0)
                count = int(sector.sum())
                if not count:
                    raise ValueError(f"{path.name}: sense cobertura d’una ansa")
                output.append({
                    "signe": sign, "total": count,
                    "saturats": int((sector & saturated[roi]).sum()),
                    "exclosos": int((sector & ~usable[roi]).sum()),
                })
                if profile:
                    bins = []
                    for low in range(48_000, 61_000, 1_000):
                        good = (wedge & (sign * major > 0) & (radius >= low)
                                & (radius < low + 1000) & usable[roi])
                        v = rate[roi][good]
                        bins.append({
                            "radi_km": [low, low + 1000], "n": int(v.size),
                            "mediana_e_s": float(np.median(v)) if v.size else None,
                        })
                    output[-1]["perfil_sense_restar_fons"] = bins
            return output

        nominal = sectors(*xy, profile=register)
        offsets = (-1, 0, 1) if register else (-20, 0, 20)
        scenarios = [sectors(xy[0] + dx, xy[1] + dy)
                     for dx in offsets for dy in offsets]
        for i, sector in enumerate(nominal):
            sector["fraccio_util_min_mostrejada"] = min(
                1 - case[i]["exclosos"] / case[i]["total"] for case in scenarios
            )
        results.append({
            "fitxer": path.name, "utc": utc, "exposicio_s": exposure, "centre_nominal_xy": xy,
            "centre_disc_curt_xy": center_xy if path == paths[0] else None,
            "finestres_epsilon": nominal,
            "registre": registration, "diferencia_centre_limbe_curt_px": limb_difference,
        })
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geometria", type=Path, help="Geometria Horizons per UTC a mitja exposició")
    parser.add_argument("fits", nargs="+", type=Path, help="FLT: primer la presa curta")
    parser.add_argument("--registre-llunes", action="store_true")
    args = parser.parse_args()
    print(json.dumps(measure(args.fits, json.loads(args.geometria.read_text()), register=args.registre_llunes), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
