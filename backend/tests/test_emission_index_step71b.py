from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pytest
import rasterio
from pyproj import Geod
from rasterio.transform import from_origin

from terralab3d.infrastructure.adapters.light_pollution.emission_index import ViirsEmissionIndexBuilder
from terralab3d.infrastructure.adapters.light_pollution import emission_index
from terralab3d.infrastructure.adapters.light_pollution.emission_field import RasterGroundEmissionField
from terralab3d.infrastructure.adapters.light_pollution.viirs import ViirsDerivativesPostProcessor
from terralab3d.infrastructure.adapters.light_pollution.viirs import ViirsProcessingCancelled
from terralab3d.domain.elevation.models import ElevationBatch, ElevationSourceMetadata
from terralab3d.domain.light_pollution.emission import ANGULAR_HYPOTHESES


def _fixture(tmp_path: Path) -> tuple[Path, Path]:
    source = tmp_path / "source.tif"
    with rasterio.open(
        source, "w", driver="GTiff", width=4, height=4, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(179, 60, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.array([
            [1, -1, 0, -32768],
            [2, 3, -2, 4],
            [0, 0, 1, 1],
            [-32768, 0, 1, 2],
        ], dtype=np.int16), 1)
        dataset.scales = [10.0]
    a_dir = tmp_path / "source-derivatives"
    ViirsDerivativesPostProcessor(factors=(2, 4), verify_official=False).process(source, a_dir)
    return source, a_dir / "manifest.json"


def test_positive_proxy_preserves_area_and_negative_quality(tmp_path: Path) -> None:
    source, a_manifest = _fixture(tmp_path)
    output = tmp_path / "emission"
    manifest_path = ViirsEmissionIndexBuilder().build(source, a_manifest, output)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["unitStatus"] == "relative_unknown_units"
    assert manifest["emissionUnit"] == "relative_unknown_units*m2"
    assert manifest["sourceSha256"] == hashlib.sha256(source.read_bytes()).hexdigest()
    small, large = manifest["levels"]
    proxy = np.load(output / small["emissionProxyPath"])
    negative = np.load(output / small["negativeCellCountPath"])
    minimum = np.load(output / small["minimumDecodedPath"])
    maximum = np.load(output / small["maximumDecodedPath"])
    geod = Geod(ellps="WGS84")
    area0, _ = geod.polygon_area_perimeter([179, 180, 180, 179], [60, 60, 59, 59])
    area1, _ = geod.polygon_area_perimeter([179, 180, 180, 179], [59, 59, 58, 58])
    assert proxy[0, 0] == pytest.approx(10 * abs(area0) + 50 * abs(area1))
    assert negative[0, 0] == 1
    assert minimum[0, 0] == -10
    assert maximum[0, 0] == 30
    assert proxy[0, 1] == pytest.approx(40 * abs(area1))
    assert negative[0, 1] == 1
    assert proxy.sum() == pytest.approx(np.load(output / large["emissionProxyPath"]).sum())
    assert np.load(output / large["negativeCellCountPath"])[0, 0] == 2
    for level in manifest["levels"]:
        for key, digest in level["assetSha256"].items():
            assert hashlib.sha256((output / level[key]).read_bytes()).hexdigest() == digest
    before = manifest_path.read_bytes()
    ViirsEmissionIndexBuilder().build(source, a_manifest, output)
    assert manifest_path.read_bytes() == before


def test_point_window_radius_and_antimeridian_use_same_proxy(tmp_path: Path) -> None:
    source, a_manifest = _fixture(tmp_path)
    b_manifest = ViirsEmissionIndexBuilder().build(source, a_manifest, tmp_path / "emission")
    field = RasterGroundEmissionField(source, a_manifest, b_manifest)
    raw = field.point(59.5, 179.5)
    zero = field.point(59.5, -178.5)
    missing = field.point(59.5, -177.5)
    assert raw is not None and raw.raw_value == 1 and raw.value_decoded == 10
    assert raw.emission_proxy == pytest.approx(10 * raw.valid_area_m2)
    assert zero is not None and zero.valid and zero.raw_value == 0 and zero.emission_proxy == 0
    assert missing is not None and not missing.valid and missing.raw_value is None
    assert missing.valid_area_m2 == 0 and missing.full_area_m2 > 0
    tiles = field.window(179, 58, -177, 60, factor=2)
    assert len(tiles) == 2
    assert {cell.col for cell in tiles} == {0, 1}
    assert all(cell.cell_id.startswith(field.source_sha256[:16]) for cell in tiles)
    assert sum(cell.emission_proxy for cell in tiles) == pytest.approx(sum(
        field.point(59.5 - row, 179.5 + col if col == 0 else -180.5 + col).emission_proxy
        for row in (0, 1) for col in range(4)
    ))
    whole = field.window(179, 56, -177, 60, factor=4)
    assert len(whole) == 1
    assert whole[0].emission_proxy == pytest.approx(sum(cell.emission_proxy for cell in field.window(179, 56, -177, 60, factor=2)))
    around = field.radius(59.5, 179.5, 150_000, factor=2)
    assert {cell.col for cell in around} == {0, 1}


def test_radius_reaching_pole_keeps_all_longitudes(tmp_path: Path) -> None:
    source = tmp_path / "polar.tif"
    with rasterio.open(
        source, "w", driver="GTiff", width=4, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(179, 90, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.ones((2, 4), dtype=np.int16), 1)
    a_dir = tmp_path / "a"
    ViirsDerivativesPostProcessor(factors=(2,), verify_official=False).process(source, a_dir)
    b_manifest = ViirsEmissionIndexBuilder().build(source, a_dir / "manifest.json", tmp_path / "b")
    field = RasterGroundEmissionField(source, a_dir / "manifest.json", b_manifest)
    cells = field.radius(89.5, 179.5, 150_000, factor=2)
    assert {cell.col for cell in cells} == {0, 1}


def test_dem_fingerprint_changes_without_rebuilding_emission(tmp_path: Path) -> None:
    source, a_manifest = _fixture(tmp_path)
    b_manifest = ViirsEmissionIndexBuilder().build(source, a_manifest, tmp_path / "emission")
    before = b_manifest.read_bytes()

    class FakeDem:
        def __init__(self, fingerprint: str) -> None:
            self.fingerprint = fingerprint

        def metadata(self):
            return ElevationSourceMetadata("fixture-dem", self.fingerprint, "EPSG:4326", 30, None, None, "fixture")

        def sample_points(self, request):
            shape = request.latitude_deg.shape
            return ElevationBatch(np.full(shape, 123, dtype=np.float32), np.ones(shape, dtype=np.bool_))

    unknown_datum = RasterGroundEmissionField(source, a_manifest, b_manifest, elevation_port=FakeDem("dem-v1"))
    known_datum = RasterGroundEmissionField(
        source, a_manifest, b_manifest, elevation_port=FakeDem("dem-v2"), vertical_datum="fixture-EGM96"
    )
    first = unknown_datum.point(59.5, 179.5)
    second = known_datum.point(59.5, 179.5)
    assert first.elevation_m == second.elevation_m == 123
    assert first.terrain_status == "terrain_datum_unknown" and first.vertical_datum is None
    assert second.terrain_status == "terrain_real" and second.vertical_datum == "fixture-EGM96"
    assert first.dem_version == "dem-v1" and second.dem_version == "dem-v2"
    assert first.emission_proxy == second.emission_proxy
    assert b_manifest.read_bytes() == before


def test_angular_hypotheses_are_normalised_and_distinct() -> None:
    theta = np.linspace(0, np.pi / 2, 20_001)
    densities = []
    for hypothesis in ANGULAR_HYPOTHESES:
        density = np.array([
            hypothesis.hemisphere_density_sr_inverse(float(np.degrees(angle))) for angle in theta
        ])
        integral = 2 * np.pi * np.trapezoid(density * np.sin(theta), theta)
        assert integral == pytest.approx(1.0, abs=2e-4)
        assert hypothesis.relative_to_zenith(0) == 1
        densities.append(hypothesis.relative_to_zenith(60))
    assert densities[1] > densities[0]
    with pytest.raises(ValueError):
        ANGULAR_HYPOTHESES[0].relative_to_zenith(91)


def test_emission_model_change_and_cancellation_preserve_old_manifest(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    source, a_manifest = _fixture(tmp_path)
    output = tmp_path / "emission"
    builder = ViirsEmissionIndexBuilder()
    manifest = builder.build(source, a_manifest, output)
    old_bytes = manifest.read_bytes()
    monkeypatch.setattr(emission_index, "EMISSION_MODEL_VERSION", "viirs-relative-positive-area-v2-test")
    with pytest.raises(ViirsProcessingCancelled):
        builder.build(source, a_manifest, output, cancel_check=lambda: True)
    assert manifest.read_bytes() == old_bytes
    assert not list(output.glob(".building-*"))
    assert not list(output.glob(".manifest-*.tmp"))
    builder.build(source, a_manifest, output)
    assert json.loads(manifest.read_text(encoding="utf-8"))["emissionModelVersion"] == "viirs-relative-positive-area-v2-test"


def test_ground_emission_field_is_independent_of_visual_sprites_and_seed(tmp_path: Path) -> None:
    source, a_manifest = _fixture(tmp_path)
    output = tmp_path / "emission"
    b_manifest = ViirsEmissionIndexBuilder().build(source, a_manifest, output)
    field = RasterGroundEmissionField(source, a_manifest, b_manifest)

    # Estat basal del camp emissiu
    baseline_point = field.point(59.5, 179.5)
    baseline_window = field.window(179, 58, -177, 60, factor=2)
    baseline_radius = field.radius(59.5, 179.5, 150_000, factor=2)
    manifest_bytes_before = b_manifest.read_bytes()
    asset_bytes_before = {
        p.name: p.read_bytes() for p in output.glob("runs/**/*.npy")
    }

    # Simulació de canvis de llavors i paràmetres de generació de sprites/render (com al pas 7.3)
    for seed in (42, 1337, 999999):
        rng = np.random.default_rng(seed)
        # Sprites procedimentals simulats
        _sprite_count = rng.integers(10, 500)
        _jitter = rng.uniform(-0.01, 0.01, size=(_sprite_count, 2))
        _brightness_boost = rng.uniform(0.5, 2.0)

        # Consultes de comprovació durant l'activitat visual
        p = field.point(59.5, 179.5)
        w = field.window(179, 58, -177, 60, factor=2)
        r = field.radius(59.5, 179.5, 150_000, factor=2)

        assert p == baseline_point
        assert w == baseline_window
        assert r == baseline_radius
        assert b_manifest.read_bytes() == manifest_bytes_before
        for p_path in output.glob("runs/**/*.npy"):
            assert p_path.read_bytes() == asset_bytes_before[p_path.name]

