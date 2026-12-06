"""Contrast fora de línia entre una taula Horizons i el marc focal PDS4."""
from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path

import erfa
import numpy as np
import spiceypy as spice


def unit(vector: np.ndarray) -> np.ndarray:
    return vector / np.linalg.norm(vector)


def angle_atan(y: float, x: float) -> float:
    return math.degrees(math.atan2(y, x))


def planetocentric(latitude_deg: float) -> float:
    """El radi i la normal a l'el·lipsoide no donen la mateixa latitud."""
    latitude = math.radians(latitude_deg)
    return angle_atan(math.sin(latitude) * (24973 / 25559) ** 2, math.cos(latitude))


def compare(table: Path, kernels: Path) -> list[dict]:
    raw = table.read_text(encoding="utf-8")
    if not all(label in raw for label in (
        "Uranus (799)", "GEOCENTRIC", "ObsSub-LAT", "SunSub-LAT", "NP.ang",
        "delta", "S-T-O", "$$SOE", "$$EOE",
    )):
        raise ValueError("Cal la taula d'observador geocèntrica d’Urà (799)")
    for file in (
        "naif0012.tls", "pck00011.tpc", "de440s.bsp", "ura111.bsp",
        "uranus_ringframes_rfrench20201201_v1.tf",
    ):
        spice.furnsh(str(kernels / file))

    results = []
    for row in csv.reader(raw.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()):
        date = row[0].strip()
        earth_lat, solar_lat, pole_pa, phase = (float(row[i]) for i in (4, 6, 7, 11))
        reference = [planetocentric(earth_lat), planetocentric(solar_lat), pole_pa, phase]
        epoch = spice.str2et(date)
        relative, light_time = spice.spkpos("799", epoch, "J2000", "LT+S", "399")
        emission = epoch - light_time
        center = unit(relative)
        sun = unit(spice.spkpos("10", emission, "J2000", "LT+S", "799")[0])
        true_of_date = erfa.pnm06a(2451545.0, spice.unitim(epoch, "ET", "TDT") / 86400)
        sky = true_of_date @ center
        east = unit(np.cross([0, 0, 1], sky))
        north = np.cross(sky, east)

        def evaluate(frame: str) -> list[float]:
            pole = spice.pxform(frame, "J2000", emission)[:, 2]
            apparent_pole = true_of_date @ pole
            return [
                math.degrees(math.asin(np.clip(pole @ -center, -1, 1))),
                math.degrees(math.asin(np.clip(pole @ sun, -1, 1))),
                angle_atan(apparent_pole @ east, apparent_pole @ north) % 360,
                math.degrees(math.acos(np.clip(sun @ -center, -1, 1))),
            ]

        # El +Z focal PDS4 és contrari a l'IAU. Se'n conserva el signe original.
        results.append({"utc": date, "jplHorizons": reference,
                        "localIAU": evaluate("IAU_URANUS"), "pdsEpsilon": evaluate("URING_EPSILON")})
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("horizons", type=Path, help="Taula CSV 14,15,17,20,24")
    parser.add_argument("kernels", type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(args.horizons, args.kernels), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
