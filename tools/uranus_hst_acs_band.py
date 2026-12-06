"""Resposta total ACS/HRC reconstruïda amb les taules STScI de synphot."""
from __future__ import annotations

import argparse
from io import BytesIO
import json
from pathlib import Path

from astropy.io import fits
import numpy as np

from uranus_hst_calibration import MANIFEST as ACS_MANIFEST, load_calibrated_product
from uranus_photon_calibration import solar_equivalent_flam
from uranus_pps_profiles import verified


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/hst-acs-throughput-sources.json"


def evaluate_band(root: Path, product: dict, calibration: dict) -> dict:
    # L'estat global stsynphot només es fa servir al CLI de reducció. No s'instal·la
    # cap dependència al backend ni es modifiquen les taules del simulador.
    import stsynphot

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for source in manifest["references"]:
        verified(root / source["path"],source["sha256"])
    source = manifest["solarSpectrum"]
    with fits.open(BytesIO(verified(root / source["path"],source["sha256"]))) as h:
        spectrum = h["SCI"].data.copy()
    exposure_mjd = f'{product["photmodeMjd"]:.4f}'
    if str(calibration["photMode"]).strip().upper() != f"ACS HRC MJD#{exposure_mjd}":
        raise ValueError(f"{product['file']}: PHOTMODE al FITS no coincideix amb el manifest")
    with stsynphot.conf.set_temp("rootdir",str(root)):
        # Tria explícita dels fitxers verificats, no del més nou del directori.
        with stsynphot.conf.set_temp("graphtable",str(root / manifest["graph"])):
            with stsynphot.conf.set_temp("comptable",str(root / manifest["components"])):
                band = stsynphot.band(f"acs,hrc,mjd#{exposure_mjd}")
                pivot = float(band.pivot().value)
                response = float(band.unit_response(stsynphot.conf.area).value)
    if (abs(pivot-calibration["pivotWavelengthAngstrom"]) > .2
            or abs(response/calibration["photflam"] - 1) > .001):
        raise ValueError(f"{product['file']}: resposta sintètica no concorda amb el FITS")
    wave = band.waveset.value
    transmission = band(band.waveset).value
    positive = np.flatnonzero(transmission>0)
    if positive.size < 2:
        raise ValueError("Resposta ACS/HRC buida")
    lo, hi = max(0,positive[0]-1), min(len(wave),positive[-1]+2)
    return {
        "band": "ACS/HRC CLEAR1S+CLEAR2S", "pivotAngstrom": pivot,
        "photflamSynthetic": response, "photflamFractionalDifference": response/calibration["photflam"] - 1,
        "solarEquivalentFlamAtOneAu": solar_equivalent_flam(wave[lo:hi],transmission[lo:hi],
                                                            spectrum["WAVELENGTH"],spectrum["FLUX"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir",type=Path)
    parser.add_argument("throughput_dir",type=Path)
    args = parser.parse_args()
    manifest = json.loads(ACS_MANIFEST.read_text(encoding="utf-8"))
    values = []
    for p in manifest["products"]:
        calibration = load_calibrated_product(args.archive_dir,p,manifest)[0]
        values.append({"fits":p["file"],**evaluate_band(args.throughput_dir,p,calibration)})
    print(json.dumps(values,indent=2,allow_nan=False))


if __name__ == "__main__":
    main()
