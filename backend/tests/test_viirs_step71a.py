from __future__ import annotations

import json
import hashlib
from pathlib import Path

import numpy as np
import pytest
import rasterio
from pyproj import Geod
from rasterio.transform import from_origin

from terralab3d.infrastructure.adapters.light_pollution.viirs import (
    DECODER_VERSION,
    ViirsProcessingCancelled,
    ViirsDerivativesPostProcessor,
    ViirsRasterPort,
)


def _fixture(path: Path) -> None:
    with rasterio.open(path, "w", driver="GTiff", width=3, height=4, count=1, dtype="int16", crs="EPSG:4326", transform=from_origin(0, 60, 1, 1), nodata=-32768, tiled=False) as dst:
        dst.write(np.array([[1, 0, -32768], [2, 3, 4], [1, 1, 1], [2, 2, 2]], dtype=np.int16), 1)
        dst.scales = [10.0]
        dst.offsets = [0.0]


def test_window_port_preserves_zero_and_masks_nodata(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    _fixture(source)
    port = ViirsRasterPort(source)
    contract = port.inspect()
    values = port.read_window(next(port.iter_windows(block_width=3, block_height=4)))
    assert contract.crs == "EPSG:4326"
    assert contract.nodata == -32768
    assert contract.scale == 10
    assert int(np.count_nonzero(~np.ma.getmaskarray(values))) == 11
    assert float(values[0, 1]) == 0


def test_derivative_is_atomic_versioned_and_area_weighted(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    output = tmp_path / "derived"
    _fixture(source)
    result = ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, output)
    manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
    level = manifest["levels"][0]
    sums = np.load(output / level["emissionAreaSumPath"])
    areas = np.load(output / level["validAreaPath"])
    counts = np.load(output / level["validCellCountPath"])
    coverage = np.load(output / level["coveragePath"])
    assert result.render_path == output / "manifest.json"
    assert manifest["decoderVersion"] == DECODER_VERSION
    assert manifest["unit"] == "relative_unknown_units"
    assert manifest["nodata"] == -32768
    assert counts.tolist() == [[4, 1], [4, 2]]
    assert areas[0, 0] < areas[1, 0]  # les cel·les més properes a l'equador cobreixen més superfície
    geod = Geod(ellps="WGS84")
    def reference_area(row: int) -> float:
        north = 60 - row
        area, _ = geod.polygon_area_perimeter([0, 1, 1, 0], [north, north, north - 1, north - 1])
        return abs(area)
    first_area, second_area = reference_area(0), reference_area(1)
    assert sums[0, 0] == pytest.approx(10 * first_area + 50 * second_area)
    assert areas[0, 0] == pytest.approx(2 * first_area + 2 * second_area)
    assert sums[0, 1] == pytest.approx(40 * second_area)
    assert coverage[0, 1] == pytest.approx(second_area / (first_area + second_area))
    for key, digest in level["assetSha256"].items():
        assert hashlib.sha256((output / level[key]).read_bytes()).hexdigest() == digest
    assert not list(output.glob("*.tmp"))
    manifest_bytes = (output / "manifest.json").read_bytes()
    reused = ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, output)
    assert reused.render_path == output / "manifest.json"
    assert (output / "manifest.json").read_bytes() == manifest_bytes


def test_derivative_cancellation_does_not_publish_manifest(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    output = tmp_path / "derived"
    _fixture(source)
    try:
        ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, output, cancel_check=lambda: True)
    except ViirsProcessingCancelled:
        pass
    else:
        raise AssertionError("S'esperava una cancel·lació cooperativa")
    assert not (output / "manifest.json").exists()


def test_interrupted_rebuild_keeps_previous_manifest_and_recovers(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    output = tmp_path / "derived"
    _fixture(source)
    ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, output)
    previous = (output / "manifest.json").read_bytes()
    checks = iter((False, False, True))
    with pytest.raises(ViirsProcessingCancelled):
        ViirsDerivativesPostProcessor(factors=(2, 4), verify_official=False).process(
            source, output, cancel_check=lambda: next(checks, True)
        )
    assert (output / "manifest.json").read_bytes() == previous
    assert not list(output.glob(".building-*"))
    ViirsDerivativesPostProcessor(factors=(2, 4), verify_official=False).process(source, output)
    assert [level["factor"] for level in json.loads((output / "manifest.json").read_text(encoding="utf-8"))["levels"]] == [2, 4]


def test_official_mode_rejects_fixture(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    _fixture(source)
    with pytest.raises(ValueError, match="GeoTIFF OpenGeoHub/VIIRS 2024 exacte"):
        ViirsDerivativesPostProcessor(factors=(2,)).process(source, tmp_path / "derived")


def test_polar_and_antimeridian_cells_keep_geodesic_area(tmp_path: Path) -> None:
    source = tmp_path / "polar-seam.tif"
    with rasterio.open(
        source, "w", driver="GTiff", width=4, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(179, 90, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.array([[1, 2, 3, 4], [0, -32768, -32768, 0]], dtype=np.int16), 1)
    output = tmp_path / "derived"
    ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, output)
    level = json.loads((output / "manifest.json").read_text(encoding="utf-8"))["levels"][0]
    sums = np.load(output / level["emissionAreaSumPath"])
    areas = np.load(output / level["validAreaPath"])
    full = np.load(output / level["fullAreaPath"])
    counts = np.load(output / level["validCellCountPath"])
    geod = Geod(ellps="WGS84")
    polar, _ = geod.polygon_area_perimeter([179, 180, 180, 179], [90, 90, 89, 89])
    lower, _ = geod.polygon_area_perimeter([180, 181, 181, 180], [89, 89, 88, 88])
    polar, lower = abs(polar), abs(lower)
    assert polar < lower
    assert counts.tolist() == [[3, 3]]
    assert sums[0, 0] == pytest.approx(3 * polar)
    assert sums[0, 1] == pytest.approx(7 * polar)
    assert areas[0, 0] == pytest.approx(2 * polar + lower)
    assert areas[0, 1] == pytest.approx(2 * polar + lower)
    assert full[0, 0] == pytest.approx(2 * polar + 2 * lower)
    assert full[0, 1] == pytest.approx(full[0, 0])


def test_cancellation_at_manifest_publication_removes_new_run(tmp_path: Path) -> None:
    source = tmp_path / "fixture.tif"
    output = tmp_path / "derived"
    _fixture(source)
    checks = iter((False, False, False, True))
    with pytest.raises(ViirsProcessingCancelled):
        ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(
            source, output, cancel_check=lambda: next(checks, True)
        )
    assert not (output / "manifest.json").exists()
    assert not list(output.glob(".manifest-*.tmp"))
    assert not list(output.glob(".building-*"))
    assert not list((output / "runs").glob("*"))
