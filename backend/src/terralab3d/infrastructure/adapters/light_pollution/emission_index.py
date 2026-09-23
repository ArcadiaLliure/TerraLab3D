"""Índex emissiu relatiu derivat del GeoTIFF VIIRS i del manifest de 7.1-A."""

from __future__ import annotations

import json
import math
import os
import shutil
import uuid
from pathlib import Path
from typing import Any, Callable

import numpy as np
import rasterio
from pyproj import Geod
from rasterio.windows import Window

from terralab3d.domain.light_pollution.emission import (
    ANGULAR_HYPOTHESES, EMISSION_MODEL_VERSION, EMISSION_UNIT,
)
from terralab3d.infrastructure.adapters.light_pollution.viirs import (
    ViirsProcessingCancelled, ViirsRasterPort, _cell_area_m2, _sha256,
)


class ViirsEmissionIndexBuilder:
    """Una lectura ràster per blocs; nivells superiors per suma del nivell base."""

    def __init__(self, *, geod: Geod | None = None) -> None:
        self.geod = geod or Geod(ellps="WGS84")

    def build(
        self,
        source_path: Path,
        source_manifest_path: Path,
        output_dir: Path,
        *,
        cancel_check: Callable[[], bool] | None = None,
    ) -> Path:
        source_path = Path(source_path)
        source_manifest_path = Path(source_manifest_path)
        output_dir = Path(output_dir)
        source_manifest = json.loads(source_manifest_path.read_text(encoding="utf-8"))
        contract = ViirsRasterPort(source_path).inspect()
        if source_manifest.get("sourceSha256") != contract.source_sha256:
            raise ValueError("El hash de la font no coincideix amb el manifest de 7.1-A")
        if source_manifest.get("unit") != "relative_unknown_units":
            raise ValueError("La unitat VIIRS esperada no consta al manifest de 7.1-A")
        if source_manifest.get("geometry", {}).get("crs") != "EPSG:4326":
            raise ValueError("El CRS de la font A no és EPSG:4326")
        levels_a = sorted(source_manifest.get("levels", ()), key=lambda level: level["factor"])
        factors = tuple(int(level["factor"]) for level in levels_a)
        if not factors or any(factor <= 0 or factor % factors[0] for factor in factors):
            raise ValueError("Els nivells A no formen una piràmide agregable")
        source_root = source_manifest_path.parent.resolve(strict=True)
        for level in levels_a:
            for key, digest in level["assetSha256"].items():
                asset = (source_root / level[key]).resolve(strict=True)
                if not asset.is_relative_to(source_root) or _sha256(asset) != digest:
                    raise ValueError("Un actiu del manifest A no és íntegre")
        a_sha = _sha256(source_manifest_path)
        output_dir.mkdir(parents=True, exist_ok=True)
        manifest_path = output_dir / "manifest.json"
        if manifest_path.is_file():
            try:
                cached = json.loads(manifest_path.read_text(encoding="utf-8"))
                assets_valid = all(
                    (output_dir / level[key]).resolve(strict=False).is_relative_to(output_dir.resolve(strict=False))
                    and (output_dir / level[key]).is_file()
                    and _sha256(output_dir / level[key]) == digest
                    for level in cached["levels"] for key, digest in level["assetSha256"].items()
                )
                if (
                    cached["sourceSha256"] == contract.source_sha256
                    and cached["sourceManifestSha256"] == a_sha
                    and cached["emissionModelVersion"] == EMISSION_MODEL_VERSION
                    and tuple(level["factor"] for level in cached["levels"]) == factors
                    and assets_valid
                ):
                    return manifest_path
            except (KeyError, OSError, ValueError, TypeError):
                pass
        run_id = uuid.uuid4().hex
        stage = output_dir / f".building-{run_id}"
        run_dir = output_dir / "runs" / run_id
        stage.mkdir()
        try:
            with rasterio.Env(GDAL_CACHEMAX=128), rasterio.open(source_path) as dataset:
                positive, negative, minimum, maximum = self._base_level(
                    dataset, contract, factors[0], cancel_check
                )
            if _sha256(source_path) != contract.source_sha256:
                raise ValueError("La font VIIRS ha canviat durant la indexació")
            level_records: list[dict[str, Any]] = []
            for level_a in levels_a:
                if cancel_check is not None and cancel_check():
                    raise ViirsProcessingCancelled("Índex emissiu cancel·lat")
                ratio = level_a["factor"] // factors[0]
                arrays = {
                    "emissionProxyPath": self._reduce(positive, ratio, "sum"),
                    "negativeCellCountPath": self._reduce(negative, ratio, "sum"),
                    "minimumDecodedPath": self._reduce(minimum, ratio, "min"),
                    "maximumDecodedPath": self._reduce(maximum, ratio, "max"),
                }
                record: dict[str, Any] = {
                    "factor": int(level_a["factor"]),
                    "height": int(arrays["emissionProxyPath"].shape[0]),
                    "width": int(arrays["emissionProxyPath"].shape[1]),
                    "assetSha256": {},
                }
                for key, array in arrays.items():
                    name = f"level-{level_a['factor']}-{key}.npy"
                    path = stage / name
                    with path.open("xb") as handle:
                        np.save(handle, array, allow_pickle=False)
                        handle.flush()
                        os.fsync(handle.fileno())
                    record[key] = f"runs/{run_id}/{name}"
                    record["assetSha256"][key] = _sha256(path)
                level_records.append(record)
            if cancel_check is not None and cancel_check():
                raise ViirsProcessingCancelled("Índex emissiu cancel·lat abans de publicar")
            run_dir.parent.mkdir(exist_ok=True)
            os.replace(stage, run_dir)
        finally:
            if stage.exists():
                shutil.rmtree(stage)
        manifest = {
            "schemaVersion": 1,
            "sourceSha256": contract.source_sha256,
            "sourceManifestSha256": a_sha,
            "sourceManifestPath": str(source_manifest_path),
            "sourcePath": str(source_path),
            "decodeVersion": source_manifest["decoderVersion"],
            "emissionModelVersion": EMISSION_MODEL_VERSION,
            "unitStatus": "relative_unknown_units",
            "emissionUnit": EMISSION_UNIT,
            "negativePolicy": "decoded values below zero contribute zero proxy but remain valid coverage",
            "band": contract.band,
            "spectralContext": {
                "sensor": "VIIRS Day/Night Band",
                "nominalRangeNm": [500, 900],
                "source": "https://www.earthdata.nasa.gov/data/catalog/lancemodis-vj102dnb-nrt-2",
                "status": "sensor context only; derived product response and LED correction unverified",
            },
            "uncertaintyStatus": "source_and_angular_uncertainty_unquantified",
            "geometry": source_manifest["geometry"],
            "angularHypotheses": [hypothesis.model_version for hypothesis in ANGULAR_HYPOTHESES],
            "levels": level_records,
        }
        temporary = output_dir / f".manifest-{run_id}.tmp"
        published = False
        try:
            with temporary.open("x", encoding="utf-8") as handle:
                json.dump(manifest, handle, indent=2, ensure_ascii=False)
                handle.flush()
                os.fsync(handle.fileno())
            if cancel_check is not None and cancel_check():
                raise ViirsProcessingCancelled("Índex emissiu cancel·lat abans del manifest")
            os.replace(temporary, manifest_path)
            published = True
        finally:
            temporary.unlink(missing_ok=True)
            if not published and run_dir.exists():
                shutil.rmtree(run_dir)
        return manifest_path

    def _base_level(self, dataset, contract, factor: int, cancel_check):
        shape = (math.ceil(contract.height / factor), math.ceil(contract.width / factor))
        positive = np.zeros(shape, dtype=np.float64)
        negative = np.zeros(shape, dtype=np.int32)
        minimum = np.full(shape, np.inf, dtype=np.float64)
        maximum = np.full(shape, -np.inf, dtype=np.float64)
        row_area = np.array([
            _cell_area_m2(dataset.transform, row, 0, self.geod) for row in range(contract.height)
        ], dtype=np.float64)
        for row0 in range(0, contract.height, 512):
            for col0 in range(0, contract.width, 512):
                if cancel_check is not None and cancel_check():
                    raise ViirsProcessingCancelled("Índex emissiu cancel·lat durant la lectura")
                height = min(512, contract.height - row0)
                width = min(512, contract.width - col0)
                cells = dataset.read(1, window=Window(col0, row0, width, height), masked=True)
                valid = ~np.ma.getmaskarray(cells)
                decoded = cells.data.astype(np.float64) * contract.scale + contract.offset
                group_h, group_w = math.ceil(height / factor), math.ceil(width / factor)
                padded_shape = (group_h * factor, group_w * factor)

                def reduce(values: np.ndarray, operation: str) -> np.ndarray:
                    fill = np.inf if operation == "min" else -np.inf if operation == "max" else 0
                    padded = np.full(padded_shape, fill, dtype=values.dtype)
                    padded[:height, :width] = values
                    grouped = padded.reshape(group_h, factor, group_w, factor)
                    return getattr(grouped, operation)(axis=(1, 3))

                rows = slice(row0 // factor, row0 // factor + group_h)
                cols = slice(col0 // factor, col0 // factor + group_w)
                area = row_area[row0:row0 + height, None]
                weighted = np.where(valid, np.maximum(decoded, 0) * area, 0)
                positive[rows, cols] += reduce(weighted, "sum")
                negative[rows, cols] += reduce((valid & (decoded < 0)).astype(np.int32), "sum")
                minimum[rows, cols] = np.minimum(minimum[rows, cols], reduce(np.where(valid, decoded, np.inf), "min"))
                maximum[rows, cols] = np.maximum(maximum[rows, cols], reduce(np.where(valid, decoded, -np.inf), "max"))
        minimum[~np.isfinite(minimum)] = np.nan
        maximum[~np.isfinite(maximum)] = np.nan
        return positive, negative, minimum, maximum

    @staticmethod
    def _reduce(array: np.ndarray, ratio: int, operation: str) -> np.ndarray:
        if ratio == 1:
            return array
        height, width = array.shape
        target_h, target_w = math.ceil(height / ratio), math.ceil(width / ratio)
        fill = 0 if operation == "sum" else np.inf if operation == "min" else -np.inf
        source = np.where(np.isnan(array), fill, array) if array.dtype.kind == "f" else array
        padded = np.full((target_h * ratio, target_w * ratio), fill, dtype=array.dtype)
        padded[:height, :width] = source
        result = getattr(padded.reshape(target_h, ratio, target_w, ratio), operation)(axis=(1, 3))
        if operation in ("min", "max"):
            result[~np.isfinite(result)] = np.nan
        return result
