"""Conversió de l'edició 2022-04-04 del catàleg IAU-CSN per a la cerca."""

import json
import os
import uuid
from pathlib import Path
from typing import Any

from terralab3d.application.ports.resource_processing import ProcessedResource
from terralab3d.domain.identifiers import ResourceId, VariantId


IAU_STAR_NAMES = ResourceId("sky.stars.iau_csn")
IAU_STAR_NAMES_2022 = VariantId("wgsn-2022-04-04")
IAU_STAR_NAMES_URL = "https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt"
IAU_STAR_NAMES_SHA256 = "84fac0c90f1b19abc491c2793469e0caa7b003ad1bc93a790ca41147010d0eb0"


class IauStarNamesPostProcessor:
    def process(self, source_path: Path, output_dir: Path) -> ProcessedResource:
        records: list[dict[str, Any]] = []
        for line in source_path.read_text(encoding="utf-8-sig").splitlines():
            if not line.strip() or line.startswith(("#", "$")):
                continue
            name_ascii = line[:18].strip()
            name = line[18:36].strip()
            designation = line[36:49].strip()
            magnitude, band, hip, hd, ra, dec, *_ = line[80:].split()
            if band != "V" or float(magnitude) > 6.5:
                continue
            ra_deg, dec_deg = float(ra), float(dec)
            if not name or not name_ascii or not (0 <= ra_deg < 360 and -90 <= dec_deg <= 90):
                raise ValueError(f"Registre IAU-CSN invàlid: {name_ascii}")
            identifiers = [f"{prefix} {number}" for prefix, number in (("HIP", hip), ("HD", hd)) if number != "_"]
            records.append({
                "name": name,
                "source_id": f"IAU-CSN:{name_ascii}",
                "resource_id": IAU_STAR_NAMES,
                "aliases": list(dict.fromkeys(value for value in (name_ascii, designation, *identifiers)
                                              if value and value not in (name, "_"))),
                "ra": ra_deg,
                "dec": dec_deg,
                "visual_magnitude": float(magnitude),
            })
        if len(records) != 339 or len({r["source_id"] for r in records}) != len(records):
            raise ValueError("L'edició IAU-CSN 2022-04-04 ha de contenir 339 noms únics amb V ≤ 6,5")

        output_dir.mkdir(parents=True, exist_ok=True)
        target = output_dir / "wgsn-2022-04-04.json"
        staged = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
        try:
            staged.write_text(json.dumps(records, ensure_ascii=False), encoding="utf-8")
            os.replace(staged, target)
        finally:
            staged.unlink(missing_ok=True)
        return ProcessedResource(target, {"edition": "2022-04-04", "starCount": len(records)})
