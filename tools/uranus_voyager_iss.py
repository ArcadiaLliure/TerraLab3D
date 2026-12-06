"""Llegeix els productes Voyager ISS GEOMED i conserva l’I/F de l’arxiu PDS."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re

import numpy as np

from uranus_pps_profiles import verified


MANIFEST = Path(__file__).resolve().parents[1] / "assets/uranus-rings/voyager-iss-sources.json"


def keyword(label: str, key: str) -> str:
    fields = re.findall(rf"^[ \t]*{re.escape(key)}[ \t]*=[ \t]*([^\r\n]+)", label, flags=re.MULTILINE)
    if len(fields) != 1:
        raise ValueError(f"{key}: camp PDS absent o ambigu")
    return fields[0].split("/*", 1)[0].strip()


def decode_geomed(label: str, image: bytes, product: dict):
    """Valida la disposició PDS3/VICAR i converteix DN signat a I/F."""
    expected = {
        "PDS_VERSION_ID": "PDS3",
        "RECORD_TYPE": "FIXED_LENGTH",
        "DATA_SET_ID": "VG2-U-ISS-2/3/4/6-PROCESSED-V1.0",
        "PRODUCT_TYPE": "GEOMETRICALLY_CORRECTED_IMAGE",
        "INSTRUMENT_HOST_NAME": "VOYAGER 2",
        "INSTRUMENT_ID": product["instrument"],
        "PRODUCT_ID": product["image"],
        "FILTER_NAME": "CLEAR",
        "IMAGE_TIME": product["endUtc"],
        "SAMPLE_TYPE": "LSB_INTEGER",
        "SAMPLE_BITS": "16",
    }
    for key, value in expected.items():
        if keyword(label, key).strip('"') != value:
            raise ValueError(f"{product['image']}: {key} no concorda amb el producte esperat")
    rows = int(keyword(label, "LINES"))
    columns = int(keyword(label, "LINE_SAMPLES"))
    stride = int(keyword(label, "RECORD_BYTES"))
    n_records = int(keyword(label, "FILE_RECORDS"))
    scale = float(keyword(label, "REFLECTANCE_SCALING_FACTOR"))
    exposure = float(keyword(label, "EXPOSURE_DURATION").split()[0])
    pixel_fov = [float(keyword(label, key).split()[0]) for key in ("HORIZONTAL_PIXEL_FOV", "VERTICAL_PIXEL_FOV")]
    file_pattern = rf'\("{re.escape(product["image"])}",\s*2\)'
    if not (re.fullmatch(file_pattern, keyword(label, "^IMAGE"))
            and rows > 0 and columns > 0 and stride == 2 * columns and n_records == rows + 1
            and len(image) == n_records * stride and np.isfinite(scale) and scale > 0
            and np.isfinite(exposure) and exposure > 0 and all(np.isfinite(v) and v > 0 for v in pixel_fov)):
        raise ValueError("Disposició del fitxer o calibratge inesperat")
    prefix = image[:stride].decode("ascii", errors="strict")
    vicar = dict(re.findall(r"(?:^|\s)(LBLSIZE|FORMAT|RECSIZE|ORG|NL|NS|NB|NBB|NLB|INTFMT|EOL)=('?[^\s']+'?)", prefix))
    expected_vicar = {
        "LBLSIZE": str(stride), "FORMAT": "'HALF'", "RECSIZE": str(stride), "ORG": "'BSQ'",
        "NL": str(rows), "NS": str(columns), "NB": "1", "NBB": "0", "NLB": "0", "INTFMT": "'LOW'", "EOL": "0",
    }
    if vicar != expected_vicar:
        raise ValueError("La capçalera interna VICAR discrepa de l'etiqueta PDS3")
    signed_dn = np.frombuffer(image, dtype="<i2", count=rows * columns, offset=stride).reshape(rows, columns)
    # No normalitzem l'angle del pla ni apliquem un nou guany d'exposició:
    # el PDS ja calibra I/F. Fons, píxels de vora i ghosting no estan retirats.
    return ({
        **product, "shape": [rows, columns], "exposureSeconds": exposure, "pixelFovDeg": pixel_fov,
        "reflectanceScale": scale, "radiometricUnit": "I/F (no corregit per angle d'emissió)",
        "containsInstrumentalBackground": True,
        "negativeSamples": int(np.count_nonzero(signed_dn < 0)),
        "zeroSamples": int(np.count_nonzero(signed_dn == 0)),
        "positiveSamples": int(np.count_nonzero(signed_dn > 0)),
    }, signed_dn.astype(np.float64) * scale)


def read_product(directory: Path, product: dict):
    label = verified(directory / product["label"], product["labelSha256"]).decode("ascii")
    payload = verified(directory / product["image"], product["imageSha256"])
    return decode_geomed(label, payload, product)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    print(json.dumps([read_product(args.archive_dir, p)[0] for p in manifest["products"]], indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
