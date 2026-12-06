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
from uranus_hst_ansae import AU_KM, Projection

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


def measure(paths, geometry):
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
        # Preselecció, no registre de precisió: un centre geocèntric no és
        # el centre vist per Hubble. El mostreig ±20 px en mostra la sensibilitat.
        y, x = np.indices(rate.shape, dtype=float)
        roi = np.s_[max(0, round(xy[1]) - 195):round(xy[1]) + 196,
                    max(0, round(xy[0]) - 195):round(xy[0]) + 196]
        def sectors(cx, cy):
            major, minor = projection.ring_plane(*relative_tangent(
                wcs, x[roi], y[roi], wcs.pixel_to_world(cx, cy),
            ))
            radius = np.hypot(major, minor)
            search = (radius >= EPSILON_WINDOW_KM[0]) & (radius < EPSILON_WINDOW_KM[1])
            search &= np.abs(minor) <= np.tan(np.deg2rad(22)) * np.abs(major)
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
            return output

        nominal = sectors(*xy)
        scenarios = [sectors(xy[0] + dx, xy[1] + dy)
                     for dx in (-20, 0, 20) for dy in (-20, 0, 20)]
        for i, sector in enumerate(nominal):
            sector["fraccio_util_min_mostrejada"] = min(
                1 - case[i]["exclosos"] / case[i]["total"] for case in scenarios
            )
        results.append({
            "fitxer": path.name, "utc": utc, "exposicio_s": exposure, "centre_nominal_xy": xy,
            "centre_disc_curt_xy": center_xy if path == paths[0] else None,
            "finestres_epsilon": nominal,
        })
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geometria", type=Path, help="Geometria Horizons per UTC a mitja exposició")
    parser.add_argument("fits", nargs="+", type=Path, help="FLT: primer la presa curta")
    args = parser.parse_args()
    print(json.dumps(measure(args.fits, json.loads(args.geometria.read_text())), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
