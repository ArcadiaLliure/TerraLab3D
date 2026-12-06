"""Construcció d'una referència de geometria orbital a partir de dos productes PDS4."""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from xml.etree import ElementTree

import spiceypy

from uranus_pps_profiles import verified


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/orbit-sources.json"
RING_NAMES = {"six": "6", "five": "5", "four": "4", **{
    key: key for key in ("alpha", "beta", "eta", "gamma", "delta", "epsilon")
}}


def read_fit(table: str) -> dict:
    rings = {}
    for row in csv.DictReader(table.splitlines(), skipinitialspace=True):
        ring_id = RING_NAMES[row["Ring name"].strip()]
        axis = float(row["Semimajor axis"])
        eccentricity = float(row["Eccentricity"])
        if not (0 < axis and 0 <= eccentricity < 1):
            raise ValueError(f"{ring_id}: el·lipse no vàlida")
        descriptor = rings.setdefault(ring_id, {
            "semiMajorKm": axis,
            "semiMajorUncertaintyKm": float(row["Semimajor axis uncertainty"]),
            "eccentricity": eccentricity,
            "eccentricityUncertainty": float(row["Eccentricity uncertainty"]),
            "normalModes": [],
        })
        if (descriptor["semiMajorKm"], descriptor["eccentricity"]) != (axis, eccentricity):
            raise ValueError(f"{ring_id}: paràmetres orbitaris diferents entre files de modes")
        m = int(row["Wavenumber"])
        if m != -999:
            # Els modes m<=0 també tenen significat físic: no truncar-los.
            descriptor["normalModes"].append({
                "wavenumber": m, "amplitudeKm": float(row["Normal mode amplitude"]),
                "longitudeAtEpochDeg": float(row["Normal mode phase"]),
                "patternSpeedDegPerDay": float(row["Normal mode pattern speed"]),
            })
    if set(rings) != set(RING_NAMES.values()):
        raise ValueError("Faltes o duplicats inesperats al catàleg orbital")
    return rings


def export_reference(archive_dir: Path, lsk: Path, utc: str) -> dict:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    data = {}
    for key, record in manifest["files"].items():
        path = archive_dir / record["file"]
        label = ElementTree.fromstring(verified(path.with_suffix(".xml"), record["labelSha256"]))
        ns = {"p": "http://pds.nasa.gov/pds4/pds/v1"}
        if (label.findtext("p:Identification_Area/p:logical_identifier", namespaces=ns) != record["lid"]
                or label.findtext("p:Identification_Area/p:version_id", namespaces=ns) != manifest["version"]):
            raise ValueError(f"{path.name}: identificador/versionat PDS inesperat")
        data[key] = verified(path, record["sha256"])
    rings = read_fit(data["fit"].decode("utf-8"))
    frame_file = archive_dir / manifest["files"]["frame"]["file"]
    # CLI autònoma: el pool global no es toca al procés del simulador.
    spiceypy.furnsh([str(lsk), str(frame_file)])
    try:
        et = spiceypy.str2et(utc)
        epoch_et = spiceypy.str2et(manifest["epochTdb"])
        for ring_id, ring in rings.items():
            body_frame = f"URING_{ring_id.upper()}"
            ring["frameToJ2000"] = spiceypy.pxform(body_frame, "J2000", et).tolist()
        return {
            "observationUtc": utc, "et": et, "fitEpochEt": epoch_et,
            "referenceFrame": manifest["baseFrame"], "rings": rings,
            "equatorToJ2000": spiceypy.pxform(manifest["baseFrame"], "J2000", et).tolist(),
        }
    finally:
        spiceypy.kclear()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    parser.add_argument("lsk", type=Path, help="Nucli NAIF de segons intercalars.")
    parser.add_argument("utc")
    args = parser.parse_args()
    print(json.dumps(export_reference(args.archive_dir, args.lsk, args.utc), indent=2))


if __name__ == "__main__":
    main()
