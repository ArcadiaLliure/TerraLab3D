"""Reducció reproduïble de perfils radials primaris d'ocultació Voyager PPS.

ED = integral de la profunditat òptica normal. No és I/F ni una mida
geomètrica. Es conserva el signe del soroll fora de les vores del senyal.
"""
from __future__ import annotations

import argparse
import csv
from hashlib import sha256
import json
from math import isclose, isfinite
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import Request, urlopen


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/sources.json"


def verified(path: Path, checksum: str) -> bytes:
    data = path.read_bytes()
    if sha256(data).hexdigest() != checksum:
        raise ValueError(f"{path.name}: suma SHA-256 incorrecta")
    return data


def product_property(label: str, name: str) -> str:
    match = re.search(rf"^\s*{name}\s*=\s*(\S+)", label, flags=re.MULTILINE)
    if match is None:
        raise ValueError(f"Falta {name} a l'etiqueta PDS")
    return match.group(1).strip('"')


def summarize(table: str, step: float, lower: float, upper: float) -> dict:
    if not (isfinite(step) and step > 0 and isfinite(lower) and isfinite(upper) and lower < upper):
        raise ValueError("Graella o finestra radial incorrecta")
    samples = []
    previous_radius = None
    for row in csv.reader(table.splitlines()):
        radius, count, count_error, depth, depth_low, depth_high = map(float, row)
        if not all(map(isfinite, (radius, count, count_error, depth, depth_low, depth_high))):
            raise ValueError("Valor no finit al perfil")
        if previous_radius is not None and not isclose(radius - previous_radius, step, rel_tol=0, abs_tol=1e-6):
            raise ValueError("Perfil desordenat o amb una llacuna")
        previous_radius = radius
        weight = min(upper, radius + step / 2) - max(lower, radius - step / 2)
        if weight <= 1e-8:
            continue
        if count <= 0 or count_error == 99 or depth_low <= -9:
            raise ValueError(f"Mostra sense mesura a {radius} km")
        if not depth_low <= depth <= depth_high:
            raise ValueError(f"Límits d'opacitat incoherents a {radius} km")
        samples.append((radius, weight, depth, depth_low, depth_high))
    if not isclose(sum(row[1] for row in samples), upper - lower, rel_tol=0, abs_tol=1e-6):
        raise ValueError("La finestra no queda coberta pel perfil")
    # 99 no és τ=99: l'etiqueta el reserva per a opacitat no resolta.
    finite = [row for row in samples if row[2] != 99]
    ed = sum(weight * depth for _, weight, depth, _, _ in finite)
    if ed <= 0:
        raise ValueError("No s'ha detectat profunditat equivalent positiva")
    return {
        "sampleCount": len(samples),
        "censoredDepthCount": len(samples) - len(finite),
        "censoredUpperCount": sum(row[4] == 99 for row in samples),
        "uncensoredEquivalentDepthSubtotalKm": round(ed, 6),
        "uncensoredDepthWeightedRadiusKm": round(sum(r * w * tau for r, w, tau, _, _ in finite) / ed, 6),
    }


def reduce_archive(directory: Path, download: bool = False) -> dict:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    results = []
    for profile in manifest["profiles"]:
        key = profile["id"]
        payloads = {}
        for ext, digest in [("LBL", "labelSha256"), ("TAB", "tableSha256")]:
            name = f"{key}.{ext}"
            path = directory / name
            if download and not path.exists():
                request = Request(manifest["baseUrl"] + name, headers={
                    "User-Agent": "TerraLab3D/0.1 (NASA PDS profile retrieval)",
                })
                try:
                    with urlopen(request, timeout=30) as response:
                        data = response.read()
                except URLError as error:
                    raise ValueError(f"{name}: no s'ha pogut baixar; "
                                     "descarregueu el producte i l'etiqueta del PDS i torneu-ho a provar") from error
                if sha256(data).hexdigest() != profile[digest]:
                    raise ValueError(f"{name}: suma SHA-256 incorrecta")
                path.write_bytes(data)
            payloads[ext] = verified(path, profile[digest]).decode("ascii")
        label = payloads["LBL"]
        if (product_property(label, "PRODUCT_ID") != f"KM000_1/{key}.TAB"
                or product_property(label, "RING_OCCULTATION_DIRECTION") != profile["direction"]
                or product_property(label, "RING_EVENT_START_TIME") != profile["utcStart"]):
            raise ValueError(f"{key}: l'etiqueta no identifica el producte i la passada esperats")
        results.append({
            **profile,
            "wavelengthMicron": float(product_property(label, "WAVELENGTH")),
            "incidenceAngleDeg": float(product_property(label, "INCIDENCE_ANGLE")),
            **summarize(payloads["TAB"], float(product_property(label, "SAMPLING_PARAMETER_INTERVAL")),
                        *profile["integrationWindowKm"]),
        })
    return {"quantity": "normal_optical_depth", "volume": manifest["volume"], "profiles": results}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    parser.add_argument("--download", action="store_true", help="Desa les taules i etiquetes fora del Git.")
    args = parser.parse_args()
    if args.download:
        args.archive_dir.mkdir(parents=True, exist_ok=True)
    print(json.dumps(reduce_archive(args.archive_dir, args.download), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
