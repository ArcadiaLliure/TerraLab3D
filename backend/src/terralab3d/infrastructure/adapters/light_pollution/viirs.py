"""Lectura per finestres i preprocés versionat de la font VIIRS 2024.

La font conserva els valors originals. El preprocés només aplica la màscara
Rasterio i la transformació declarada al GeoTIFF (`scale`/`offset`); quan no hi
ha unitat física, el contracte ho publica com a índex relatiu desconegut.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

import numpy as np
import rasterio
from pyproj import Geod
from rasterio.windows import Window

from terralab3d.application.ports.resource_processing import ProcessedResource, ResourcePostProcessor


VIIRS_RESOURCE_ID = "earth.light_pollution.dvnl"
VIIRS_VARIANT_ID = "opengeohub-2024"
VIIRS_FILENAME = "nightlights.average_viirs.v21_m_500m_s_20240101_20241231_go_epsg4326_v20250904.tif"
VIIRS_MD5 = "0b976892d40c2d0d99177c727289eaf2"
VIIRS_BYTES = 63_713_625
DECODER_VERSION = "opengeohub-viirs-v3"


class ViirsProcessingCancelled(RuntimeError):
    """El preprocessat s'ha aturat abans de publicar un manifest nou."""


@dataclass(frozen=True, slots=True)
class ViirsSourceContract:
    source_path: Path
    source_sha256: str
    crs: str
    width: int
    height: int
    nodata: float | None
    scale: float
    offset: float
    unit: str
    band: int
    bounds: tuple[float, float, float, float]


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _md5(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class ViirsRasterPort:
    """Port Rasterio bounded: mai carrega el raster mundial sencer."""

    def __init__(self, path: Path, *, expected_md5: str | None = None) -> None:
        self.path = Path(path)
        self._expected_md5 = expected_md5

    def inspect(self) -> ViirsSourceContract:
        with rasterio.open(self.path) as dataset:
            if dataset.count != 1:
                raise ValueError(f"S'esperava una banda VIIRS, n'hi ha {dataset.count}")
            if str(dataset.crs) != "EPSG:4326" or dataset.transform.b or dataset.transform.d:
                raise ValueError("La font VIIRS ha de ser un raster EPSG:4326 sense rotació")
            if self._expected_md5:
                md5 = _md5(self.path)
                if md5 != self._expected_md5:
                    raise ValueError(f"MD5 VIIRS incorrecte: {md5}")
            return ViirsSourceContract(
                source_path=self.path,
                source_sha256=_sha256(self.path),
                crs=str(dataset.crs),
                width=dataset.width,
                height=dataset.height,
                nodata=dataset.nodata,
                scale=float(dataset.scales[0] if dataset.scales else 1.0),
                offset=float(dataset.offsets[0] if dataset.offsets else 0.0),
                unit=str(dataset.units[0] or "relative_unknown_units"),
                band=1,
                bounds=tuple(float(value) for value in dataset.bounds),
            )

    def read_window(self, window: Window) -> np.ma.MaskedArray:
        with rasterio.open(self.path) as dataset:
            return dataset.read(1, window=window, masked=True)

    def iter_windows(self, *, block_width: int = 512, block_height: int = 512) -> Iterator[Window]:
        with rasterio.open(self.path) as dataset:
            for row in range(0, dataset.height, block_height):
                for col in range(0, dataset.width, block_width):
                    yield Window(col, row, min(block_width, dataset.width - col), min(block_height, dataset.height - row))


def _cell_area_m2(transform: Any, row: int, col: int, geod: Geod) -> float:
    x0, y0 = transform * (col, row)
    x1, y1 = transform * (col + 1, row + 1)
    # EPSG:4326 north-up cells; polygon is robust at varying latitudes.
    area, _ = geod.polygon_area_perimeter([x0, x1, x1, x0], [y0, y0, y1, y1])
    return abs(float(area))


class ViirsDerivativesPostProcessor(ResourcePostProcessor):
    """Genera sumes proxy×àrea i cobertura per blocs/multiresolució."""

    def __init__(self, *, factors: tuple[int, ...] = (32, 128, 512), geod: Geod | None = None, verify_official: bool = True) -> None:
        if not factors or len(set(factors)) != len(factors) or any(factor <= 0 or 512 % factor for factor in factors):
            raise ValueError("Els factors VIIRS han de ser únics i dividir 512")
        self.factors = factors
        self.geod = geod or Geod(ellps="WGS84")
        self.verify_official = verify_official

    def process(self, source_path: Path, output_dir: Path, *, cancel_check: Any | None = None) -> ProcessedResource:
        source_path = Path(source_path)
        output_dir = Path(output_dir)
        if self.verify_official:
            if source_path.name != VIIRS_FILENAME or source_path.stat().st_size != VIIRS_BYTES:
                raise ValueError("La font no és el GeoTIFF OpenGeoHub/VIIRS 2024 exacte")
        output_dir.mkdir(parents=True, exist_ok=True)
        contract = ViirsRasterPort(source_path, expected_md5=VIIRS_MD5 if self.verify_official else None).inspect()
        existing_manifest = output_dir / "manifest.json"
        if existing_manifest.exists():
            try:
                cached = json.loads(existing_manifest.read_text(encoding="utf-8"))
                cached_levels = cached.get("levels", [])
                files_verified = all(
                    (output_dir / str(level[name])).resolve(strict=False).is_relative_to(output_dir.resolve(strict=False))
                    and (output_dir / str(level[name])).is_file()
                    and _sha256(output_dir / str(level[name])) == level["assetSha256"][name]
                    for level in cached_levels
                    for name in ("emissionAreaSumPath", "validAreaPath", "validCellCountPath", "fullAreaPath", "coveragePath")
                )
                if (
                    cached.get("sourceSha256") == contract.source_sha256
                    and cached.get("decoderVersion") == DECODER_VERSION
                    and {level["factor"] for level in cached_levels} == set(self.factors)
                    and files_verified
                ):
                    emission_manifest = self._ensure_emission_index(
                        source_path, existing_manifest, output_dir, cancel_check
                    )
                    return ProcessedResource(
                        render_path=existing_manifest,
                        metadata={
                            "sourceSha256": contract.source_sha256,
                            "decoderVersion": DECODER_VERSION,
                            "scientificStatus": cached.get("scientificStatus", "relative_uncalibrated"),
                            "manifestPath": str(existing_manifest),
                            "emissionManifestPath": str(emission_manifest),
                        },
                    )
            except (OSError, ValueError, KeyError, TypeError):
                pass
        run_id = uuid.uuid4().hex
        stage_dir = output_dir / f".building-{run_id}"
        run_dir = output_dir / "runs" / run_id
        stage_dir.mkdir()
        level_records: list[dict[str, Any]] = []
        try:
            with rasterio.Env(GDAL_CACHEMAX=128), rasterio.open(source_path) as dataset:
                for factor in self.factors:
                    if cancel_check is not None and cancel_check():
                        raise ViirsProcessingCancelled("Preprocessat VIIRS cancel·lat abans del nivell")
                    sums, areas, full_areas, counts = self._aggregate(dataset, factor, contract, cancel_check=cancel_check)
                    names_and_arrays = {
                        "emissionAreaSumPath": (f"level-{factor}-emission-area-sum.npy", sums),
                        "validAreaPath": (f"level-{factor}-valid-area-m2.npy", areas),
                        "validCellCountPath": (f"level-{factor}-valid-cell-count.npy", counts),
                        "fullAreaPath": (f"level-{factor}-full-area-m2.npy", full_areas),
                        "coveragePath": (
                            f"level-{factor}-coverage.npy",
                            np.divide(areas, full_areas, out=np.zeros_like(areas), where=full_areas > 0),
                        ),
                    }
                    level: dict[str, Any] = {
                        "factor": factor,
                        "width": int(sums.shape[1]),
                        "height": int(sums.shape[0]),
                        "coverageSemantics": "valid_area / full_cell_area",
                        "assetSha256": {},
                    }
                    for key, (name, array) in names_and_arrays.items():
                        staged_path = stage_dir / name
                        self._atomic_npy(staged_path, array)
                        level[key] = f"runs/{run_id}/{name}"
                        level["assetSha256"][key] = _sha256(staged_path)
                    level_records.append(level)
            if cancel_check is not None and cancel_check():
                raise ViirsProcessingCancelled("Preprocessat VIIRS cancel·lat abans de publicar")
            if _sha256(source_path) != contract.source_sha256:
                raise ValueError("La font VIIRS ha canviat durant el preprocessat")
            run_dir.parent.mkdir(exist_ok=True)
            os.replace(stage_dir, run_dir)
        finally:
            if stage_dir.exists():
                shutil.rmtree(stage_dir)
        manifest = {
            "schemaVersion": 1,
            "resourceId": VIIRS_RESOURCE_ID,
            "variantId": VIIRS_VARIANT_ID,
            "decoderVersion": DECODER_VERSION,
            "sourcePath": str(source_path),
            "sourceSha256": contract.source_sha256,
            "source": {
                "fileName": source_path.name,
                "bytes": source_path.stat().st_size,
                "md5": VIIRS_MD5 if self.verify_official else _md5(source_path),
                "license": "CC BY 4.0" if self.verify_official else "unverified_fixture",
                "doi": "10.5281/zenodo.17294744" if self.verify_official else None,
            },
            "geometry": {"crs": contract.crs, "width": contract.width, "height": contract.height, "bounds": contract.bounds},
            "band": contract.band,
            "unit": contract.unit,
            "nodata": contract.nodata,
            "scale": contract.scale,
            "offset": contract.offset,
            "scientificStatus": "relative_uncalibrated" if contract.unit == "relative_unknown_units" else "source_declared_unit",
            "aggregation": {
                "method": "windowed sum(value * exact WGS84 cell area)",
                "areaModel": "pyproj.Geod WGS84",
                "areaWeightedMean": "emissionAreaSum / validArea, undefined when validArea is zero",
                "negativeValues": "preserved from source; no physical emission clamp in 7.1-A",
            },
            "levels": level_records,
        }
        manifest_path = output_dir / "manifest.json"
        temporary = output_dir / f".manifest-{run_id}.tmp"
        published = False
        try:
            with temporary.open("x", encoding="utf-8") as handle:
                json.dump(manifest, handle, indent=2, ensure_ascii=False)
                handle.flush()
                os.fsync(handle.fileno())
            if cancel_check is not None and cancel_check():
                raise ViirsProcessingCancelled("Preprocessat VIIRS cancel·lat abans del manifest")
            os.replace(temporary, manifest_path)
            published = True
        finally:
            temporary.unlink(missing_ok=True)
            if not published and run_dir.exists():
                shutil.rmtree(run_dir)
        emission_manifest = self._ensure_emission_index(
            source_path, manifest_path, output_dir, cancel_check
        )
        return ProcessedResource(
            render_path=manifest_path,
            metadata={
                "sourceSha256": contract.source_sha256,
                "decoderVersion": DECODER_VERSION,
                "scientificStatus": manifest["scientificStatus"],
                "manifestPath": str(manifest_path),
                "emissionManifestPath": str(emission_manifest),
            },
        )

    def _ensure_emission_index(
        self, source_path: Path, source_manifest_path: Path, output_dir: Path, cancel_check: Any | None
    ) -> Path:
        from terralab3d.infrastructure.adapters.light_pollution.emission_index import ViirsEmissionIndexBuilder
        emission_dir = output_dir / "ground-emission"
        return ViirsEmissionIndexBuilder(geod=self.geod).build(
            source_path, source_manifest_path, emission_dir, cancel_check=cancel_check
        )

    def process_cancellable(self, source_path: Path, output_dir: Path, cancel_check: Any) -> ProcessedResource:
        """Punt explícit per al gestor asíncron, sense ampliar el protocol general."""
        return self.process(source_path, output_dir, cancel_check=cancel_check)

    def _aggregate(self, dataset: rasterio.DatasetReader, factor: int, contract: ViirsSourceContract, *, cancel_check: Any | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        if factor <= 0 or 512 % factor:
            raise ValueError("El factor de reducció ha de dividir el bloc de 512 cel·les")
        out_h = (contract.height + factor - 1) // factor
        out_w = (contract.width + factor - 1) // factor
        sums = np.zeros((out_h, out_w), dtype=np.float64)
        areas = np.zeros_like(sums)
        full_areas = np.zeros_like(sums)
        counts = np.zeros((out_h, out_w), dtype=np.int32)
        block = 512
        row_area_cache = np.array([
            _cell_area_m2(dataset.transform, row, 0, self.geod)
            for row in range(contract.height)
        ], dtype=np.float64)
        for row0 in range(0, contract.height, block):
            for col0 in range(0, contract.width, block):
                if cancel_check is not None and cancel_check():
                    raise ViirsProcessingCancelled("Preprocessat VIIRS cancel·lat durant la lectura per blocs")
                height = min(block, contract.height - row0)
                width = min(block, contract.width - col0)
                window = Window(col0, row0, width, height)
                values = dataset.read(1, window=window, masked=True).astype(np.float64)
                valid = ~np.ma.getmaskarray(values)
                grouped_height = (height + factor - 1) // factor
                grouped_width = (width + factor - 1) // factor
                padded_shape = (grouped_height * factor, grouped_width * factor)
                area_per_cell = row_area_cache[row0 : row0 + height, None]

                def reduce_cells(cells: np.ndarray) -> np.ndarray:
                    padded = np.zeros(padded_shape, dtype=cells.dtype)
                    padded[:height, :width] = cells
                    return padded.reshape(grouped_height, factor, grouped_width, factor).sum(axis=(1, 3))

                row_slice = slice(row0 // factor, row0 // factor + grouped_height)
                col_slice = slice(col0 // factor, col0 // factor + grouped_width)
                full_areas[row_slice, col_slice] += reduce_cells(np.broadcast_to(area_per_cell, (height, width)))
                if not np.any(valid):
                    continue
                valid_area = np.where(valid, area_per_cell, 0.0)
                decoded = values.data * contract.scale + contract.offset
                sums[row_slice, col_slice] += reduce_cells(np.where(valid, decoded * area_per_cell, 0.0))
                areas[row_slice, col_slice] += reduce_cells(valid_area)
                counts[row_slice, col_slice] += reduce_cells(valid.astype(np.int32))
        return sums, areas, full_areas, counts

    @staticmethod
    def _atomic_npy(path: Path, value: np.ndarray) -> None:
        temporary = path.with_suffix(path.suffix + ".tmp")
        with temporary.open("wb") as handle:
            np.save(handle, value, allow_pickle=False)
        os.replace(temporary, path)
