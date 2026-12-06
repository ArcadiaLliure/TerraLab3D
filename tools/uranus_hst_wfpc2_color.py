"""Terme de color de l’ε: respostes PC1/F547M i Johnson V, ponderades en fotons."""
from __future__ import annotations

import argparse
from io import BytesIO
import json
from pathlib import Path

from astropy.io import fits
import numpy as np
from scipy.optimize import minimize_scalar

from uranus_hst_wfpc2 import MANIFEST
from uranus_photon_calibration import solar_equivalent_flam
from uranus_pps_profiles import verified


def continuum_moment(wave, response, solar, slope, verified_range):
    # La banda observada és el quocient entre els recomptes del cos i del Sol
    # amb la mateixa resposta a fotons. El flux solar no es cancel·la si
    # s'integren filtres diferents.
    solar_equivalent_flam(wave,response,solar["WAVELENGTH"],solar["FLUX"])
    weight = wave*response*np.interp(wave,solar["WAVELENGTH"],solar["FLUX"])
    integral = np.trapezoid(weight,x=wave)
    lo, hi = verified_range
    covered = (wave>=lo)&(wave<=hi)
    outside = float(np.trapezoid(np.where(covered,0,weight),x=wave)/integral)
    if outside > 1e-4:
        raise ValueError("El perfil espectral no cobreix prou resposta solar de la banda")
    # No extrapolem la llei de pendent fora del domini mesurat: es reporta
    # quina part del senyal s'ha apartat d'aquesta estimació.
    weight = np.where(covered,weight,0.)
    moment = np.trapezoid(weight*(wave/5500.)**slope,x=wave)/np.trapezoid(weight,x=wave)
    return float(moment), outside


def calculate(directory):
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    model = manifest["epsilonColorModel"]
    sol = manifest["solarSpectrum"]
    with fits.open(BytesIO(verified(directory/sol["file"],sol["sha256"]))) as h:
        spectrum = h["SCI"].data.copy()
    src = model["johnsonV"]
    with fits.open(BytesIO(verified(directory/src["file"],src["sha256"]))) as h:
        v = tuple(np.asarray(h[1].data[k],dtype=float) for k in ("WAVELENGTH","THROUGHPUT"))
    samples = []
    gamma, sigma = model["slope"], model["slopeSigma"]
    domain = model["continuumDomainAngstrom"]
    for entry in manifest["products"]:
        if entry["filter"] != "F547M":
            continue
        root = entry["root"]
        with fits.open(BytesIO(verified(directory/f"{root}_c3t.fits",entry["files"]["c3t"]))) as h:
            f547m = tuple(np.asarray(h[1].data[k],dtype=float) for k in ("WAVELENGTH","THROUGHPUT_1"))
        def factor(exponent):
            observed, _ = continuum_moment(*f547m,spectrum,exponent,domain)
            target, _ = continuum_moment(*v,spectrum,exponent,domain)
            return target/observed

        _, outside_f = continuum_moment(*f547m,spectrum,gamma,domain)
        _, outside_v = continuum_moment(*v,spectrum,gamma,domain)
        interval = (gamma-sigma,gamma+sigma)
        nominal = factor(gamma)
        extrema = [factor(interval[0]), nominal, factor(interval[1])]
        for sign in (-1,1):
            extremum = minimize_scalar(lambda g: sign*factor(g),bounds=interval,method="bounded")
            if not extremum.success:
                raise ValueError(f"{root}: no s'ha pogut avaluar la sensibilitat cromàtica")
            extrema.append(factor(extremum.x))
        samples.append({"root":root,"factorJohnsonVFromF547M": nominal,
                        "rangeFromSpectralSlopeOnly":[min(extrema),max(extrema)],
                        "solarWeightOutsideContinuumDomainF547M":outside_f,
                        "solarWeightOutsideContinuumDomainJohnsonV":outside_v})
    # El terme de color no substitueix ni valida la PSF, el fons, la fase o CTE.
    return {"scope":"continuum publicat dels anells densos, no paquet fotomètric",
            "modelDoi":model["doi"], "products":samples}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir",type=Path)
    args = parser.parse_args()
    print(json.dumps(calculate(args.archive_dir),indent=2,allow_nan=False))


if __name__ == "__main__":
    main()
