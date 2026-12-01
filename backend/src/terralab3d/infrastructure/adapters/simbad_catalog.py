"""Snapshot local de SIMBAD. El contenidor conté el manifest i la selecció normalitzada."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import tempfile
import zipfile
from pathlib import Path

from terralab3d.infrastructure.app_paths import resolve_data_root

RESOURCE_ID = "sky.stars.simbad"
VARIANT = "johnson-v65"
ENDPOINT = "https://simbad.cfa.harvard.edu/simbad/sim-tap/sync"
MAX_BYTES = 32 * 1024 * 1024


def snapshot_path() -> Path:
    return resolve_data_root() / "data" / "sky" / "simbad" / "catalog.zip"


def canonical(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def read_snapshot(path: Path):
    with zipfile.ZipFile(path) as archive:
        if sorted(archive.namelist()) != ["manifest.json", "stars.json"]:
            raise ValueError("Contingut inesperat del snapshot SIMBAD")
        if any(entry.file_size > MAX_BYTES for entry in archive.infolist()):
            raise ValueError("Snapshot SIMBAD massa gran")
        manifest = json.loads(archive.read("manifest.json"))
        payload = archive.read("stars.json")
    if manifest["schema"] != 1 or manifest["sha256"] != hashlib.sha256(payload).hexdigest():
        raise ValueError("Versió o checksum SIMBAD incorrectes")
    rows = json.loads(payload)
    if not 0 < len(rows) == manifest["count"] < 50000:
        raise ValueError("Cardinalitat SIMBAD incorrecta")
    validate_rows(rows)
    return manifest, rows


def validate_rows(rows, magnitude_limit=6.5):
    """Valida els mateixos camps científics als snapshots i als lots incrementals."""
    def finite(value):
        return type(value) in (int, float) and math.isfinite(value)

    def gaia_alias(value):
        return re.fullmatch(r"Gaia DR3 [1-9][0-9]{0,18}", value) and int(value[9:]) < 2**63

    def valid_child(child):
        return (isinstance(child, dict) and isinstance(child.get("name"), str) and child["name"].strip()
                and (child["gaia"] is None or isinstance(child["gaia"], str) and gaia_alias(child["gaia"]))
                and all(child[k] is None or finite(child[k]) for k in ("ra", "dec", "pmra", "pmdec"))
                and (child["ra"] is None or 0 <= child["ra"] < 360)
                and (child["dec"] is None or -90 <= child["dec"] <= 90))

    seen = set()
    for row in rows:
        key = row["key"]
        if (not isinstance(key, str) or not key.startswith("simbad:") or key in seen
                or not all(isinstance(row.get(k), str) and row[k].strip() for k in ("main_id", "path", "otype"))
                or not all(finite(row[k]) for k in ("ra", "dec", "v"))
                or not 0 <= row["ra"] < 360 or not -90 <= row["dec"] <= 90
                or not finite(row["v"]) or row["v"] > magnitude_limit
                or any(value is not None and not finite(value) for value in
                       (row[k] for k in ("b", "pmra", "pmdec", "coo_err_maj", "pm_err_maj", "plx_value")))
                or not isinstance(row["aliases"], list) or not all(isinstance(a, str) and
                    (not a.startswith("Gaia DR3 ") or gaia_alias(a)) for a in row["aliases"])
                or not isinstance(row["children"], list) or not all(valid_child(c) for c in row["children"])
                or any(row.get(k) is not None and not isinstance(row[k], str)
                       for k in ("vqual","bqual","vref","bref","coo_bibcode","pm_bibcode","sp_type"))):
            raise ValueError("Fila SIMBAD invàlida o repetida")
        seen.add(key)


def publish_snapshot(path, rows, manifest, cancelled):
    rows.sort(key=lambda row: row["key"])
    payload = canonical(rows)
    manifest = dict(manifest, schema=1, count=len(rows), sha256=hashlib.sha256(payload).hexdigest())
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as staged:
        temporary = Path(staged.name)
    try:
        with zipfile.ZipFile(temporary, "w") as archive:
            for name, data in (("manifest.json", canonical(manifest)), ("stars.json", payload)):
                archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
        read_snapshot(temporary)
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    return manifest
