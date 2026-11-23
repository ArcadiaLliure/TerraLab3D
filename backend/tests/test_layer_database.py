from __future__ import annotations

import json
from pathlib import Path

import pytest

from terralab3d.domain.identifiers import ResourceId
from terralab3d.infrastructure.resources.layer_database import LayerDatabase


def _descriptor() -> dict[str, object]:
    return {
        "id": "sky.test",
        "name": "Test layer",
        "description": "Fixture",
        "domain": "sky",
        "category": "deep_sky",
        "provider": "TerraLab3D",
        "acquisitionKind": "STATIC_FILE",
        "citation": "Fixture",
        "license": "Test",
        "variants": [{"id": "default", "title": "Default"}],
    }


def _write_catalog(appdata: Path, catalog: object) -> Path:
    path = appdata / "TerraLab3D" / "layers.json"
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps(catalog), encoding="utf-8")
    return path


def test_loads_versioned_catalog(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    _write_catalog(tmp_path, {"schemaVersion": 2, "layers": [_descriptor()]})

    database = LayerDatabase()

    assert database.get_descriptor(ResourceId("sky.test")) is not None


def test_loads_legacy_list_catalog(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    _write_catalog(tmp_path, [_descriptor()])

    database = LayerDatabase()

    assert database.get_descriptor(ResourceId("sky.test")) is not None


def test_save_writes_versioned_catalog(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    path = _write_catalog(tmp_path, [_descriptor()])
    database = LayerDatabase()

    database.save()

    catalog = json.loads(path.read_text(encoding="utf-8"))
    assert catalog["schemaVersion"] == 2
    assert [item["id"] for item in catalog["layers"]] == ["sky.test"]


def test_migrates_iau_reference_to_downloadable_variant(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    legacy = {**_descriptor(), "id": "sky.stars.iau_csn", "acquisitionKind": "GENERATED_DATASET", "variants": []}
    path = _write_catalog(tmp_path, [legacy])

    database = LayerDatabase()
    descriptor = database.get_descriptor(ResourceId("sky.stars.iau_csn"))
    assert descriptor is not None
    assert descriptor.acquisition_kind.value == "STATIC_FILE"
    variant, = descriptor.variants
    assert str(variant.id) == "wgsn-2022-04-04"
    assert variant.checksum is not None and variant.checksum.algorithm == "sha256"
    migrated = path.read_bytes()
    LayerDatabase()
    assert path.read_bytes() == migrated


def test_public_snapshot_omits_backend_only_parametric_plan(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    descriptor = _descriptor()
    descriptor["acquisitionKind"] = "PARAMETRIC_DOWNLOAD"
    descriptor["variants"] = [{
        "id": "default",
        "title": "Default",
        "sourceUrls": ["https://example.test/internal-part-1"],
        "metadata": {"parametricPlan": "x" * 10_000, "publicFlag": True},
    }]
    monkeypatch.setenv("APPDATA", str(tmp_path))
    _write_catalog(tmp_path, {"schemaVersion": 2, "layers": [descriptor]})

    database = LayerDatabase()

    internal_metadata = database.get_all_descriptors()[0].to_dict()["variants"][0]["metadata"]
    public_metadata = database.public_snapshot()[0]["variants"][0]["metadata"]
    assert internal_metadata["parametricPlan"] == "x" * 10_000
    assert public_metadata == {"publicFlag": True}
    assert database.public_snapshot()[0]["variants"][0]["sourceUrls"] == []


@pytest.mark.parametrize("catalog", [{"schemaVersion": 2}, ["not-an-object"]])
def test_rejects_malformed_catalog(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    catalog: object,
) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    _write_catalog(tmp_path, catalog)

    with pytest.raises(ValueError, match="catàleg de capes"):
        LayerDatabase()


def test_migrates_legacy_light_pollution_catalog_idempotently(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    legacy = _descriptor()
    legacy.update({
        "id": "earth.light_pollution.dvnl",
        "name": "EOG antic",
        "domain": "earth",
        "category": "light_pollution",
        "variants": [{"id": "2020", "title": "EOG 2020"}],
    })
    path = _write_catalog(tmp_path, {"schemaVersion": 2, "layers": [legacy]})
    first = LayerDatabase()
    assert path.with_suffix(".json.bak").exists()
    assert json.loads(path.with_suffix(".json.bak").read_text(encoding="utf-8"))["layers"][0]["variants"][0]["id"] == "2020"
    first_bytes = path.read_bytes()
    second = LayerDatabase()
    assert path.read_bytes() == first_bytes
    variants = second.get_descriptor(ResourceId("earth.light_pollution.dvnl")).variants
    assert [str(item.id) for item in variants].count("opengeohub-2024") == 1
    assert [str(item.id) for item in variants].count("2020") == 1
    assert variants[0].checksum is not None
    assert variants[0].checksum.value == "0b976892d40c2d0d99177c727289eaf2"
    assert dict(variants[0].metadata)["license"] == "CC BY 4.0"
    assert dict(variants[1].metadata)["license"] == "Test"
    assert dict(variants[1].metadata)["citation"] == "Fixture"
    second.save()
    assert path.read_bytes() == first_bytes
    persisted = json.loads(path.read_text(encoding="utf-8"))
    persisted_variants = [item["id"] for item in persisted["layers"][0]["variants"]]
    assert persisted_variants.count("opengeohub-2024") == 1


def test_new_catalog_contains_official_2024_variant_once(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    first = LayerDatabase()
    first_variants = first.get_descriptor(ResourceId("earth.light_pollution.dvnl")).variants
    assert [str(item.id) for item in first_variants].count("opengeohub-2024") == 1
    public = next(item for item in first.public_snapshot() if item["id"] == "earth.light_pollution.dvnl")
    official = next(item for item in public["variants"] if item["id"] == "opengeohub-2024")
    assert official["metadata"]["license"] == "CC BY 4.0"
    assert "10.5281/zenodo.17294744" in official["metadata"]["citation"]
    assert official["checksum"] == {"algorithm": "md5", "value": "0b976892d40c2d0d99177c727289eaf2"}
    second = LayerDatabase()
    second_variants = second.get_descriptor(ResourceId("earth.light_pollution.dvnl")).variants
    assert [str(item.id) for item in second_variants].count("opengeohub-2024") == 1


def test_repairs_existing_2024_variant_without_losing_custom_metadata(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path))
    old = _descriptor()
    old.update({
        "id": "earth.light_pollution.dvnl", "domain": "earth", "category": "light_pollution",
        "variants": [
            {"id": "opengeohub-2024", "title": "variant errònia", "sourceUrl": "https://invalid.test/other-year.tif",
             "checksum": {"algorithm": "md5", "value": "0" * 32}, "metadata": {"userNote": "conservar"}},
            {"id": "custom", "title": "Recurs de l'usuari", "metadata": {"userNote": "propi"}},
        ],
    })
    path = _write_catalog(tmp_path, {"schemaVersion": 2, "layers": [old]})
    original_bytes = path.read_bytes()
    path.with_suffix(".json.bak").write_bytes(b"copia anterior")
    migrated = LayerDatabase()
    assert path.with_suffix(".json.bak").read_bytes() == b"copia anterior"
    snapshots = list(path.parent.glob("layers.json.pre-migration-*.bak"))
    assert len(snapshots) == 1
    assert snapshots[0].read_bytes() == original_bytes
    variant = migrated.get_descriptor(ResourceId("earth.light_pollution.dvnl")).variants[0]
    assert variant.source_url.endswith("v20250904.tif?download=1")
    assert variant.checksum.value == "0b976892d40c2d0d99177c727289eaf2"
    assert dict(variant.metadata)["userNote"] == "conservar"
    assert dict(variant.metadata)["license"] == "CC BY 4.0"
    assert migrated.get_descriptor(ResourceId("earth.light_pollution.dvnl")).variants[1].id == "custom"
    migrated_bytes = path.read_bytes()
    LayerDatabase()
    assert path.read_bytes() == migrated_bytes
