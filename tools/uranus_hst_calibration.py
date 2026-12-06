"""Lectura validada de les exposicions ACS/HRC MAST per a la reducció dels anells."""
from __future__ import annotations

import argparse
from io import BytesIO
import json
from pathlib import Path

from astropy.io import fits
import numpy as np

from uranus_pps_profiles import verified


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/hst-sources.json"


def load_calibrated_product(directory: Path, product: dict, manifest: dict):
    """Retorna metadades i plans en flux espectral equivalent, sense rectificar."""
    data = verified(directory / product["file"], product["sha256"])
    with fits.open(BytesIO(data), checksum=True) as hdus:
        primary = hdus[0].header
        science = hdus["SCI", 1]
        issues = hdus["DQ", 1].data
        sigma = hdus["ERR", 1].data
        if (
            primary["PROPOSID"] != product.get("proposal",manifest.get("proposal"))
            or f"{primary['INSTRUME']}/{primary['DETECTOR']}" != manifest["instrument"]
            or [primary["FILTER1"], primary["FILTER2"]] != manifest["filters"]
            or f"{primary['DATE-OBS']}T{primary['TIME-OBS']}" != product["utcStart"]
            or primary["PHOTCORR"] != "COMPLETE"
            or science.header["BUNIT"].strip().upper() != "ELECTRONS"
        ):
            raise ValueError(f"{product['file']}: metadades de calibratge no compatibles")
        exposure = float(primary["EXPTIME"])
        photflam = float(science.header["PHOTFLAM"])
        good = (issues == 0) & np.isfinite(science.data) & np.isfinite(sigma) & (sigma > 0)
        if not (np.isfinite(photflam) and np.isfinite(exposure) and photflam > 0 and exposure > 0):
            raise ValueError(f"{product['file']}: PHOTFLAM o exposició no vàlids")
        # FLT d'ACS en electrons; PHOTFLAM transforma electrons/s. No és I/F
        # i no inclou rectificació geomètrica ni correcció d'àrea de píxel.
        factor = photflam / exposure
        return ({
            **product, "exposureS": exposure, "photflam": photflam,
            "pivotWavelengthAngstrom": science.header["PHOTPLAM"],
            "bandwidthAngstrom": science.header["PHOTBW"], "photMode": science.header["PHOTMODE"],
            "validPixels": int(np.count_nonzero(good)), "totalPixels": int(good.size),
            "distortionReference": primary["IDCTAB"], "isRectified": False,
        }, np.where(good, science.data.astype(np.float64) * factor, np.nan),
            np.where(good, sigma.astype(np.float64) * factor, np.nan))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    results = [load_calibrated_product(args.archive_dir, p, manifest)[0] for p in manifest["products"]]
    print(json.dumps(results, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
