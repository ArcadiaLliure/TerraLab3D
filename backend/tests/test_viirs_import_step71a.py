from __future__ import annotations

import asyncio
import hashlib
import threading
import time
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

from terralab3d.domain.identifiers import ResourceId, VariantId
from terralab3d.infrastructure.adapters.light_pollution import viirs
from terralab3d.domain.resources.models import ResourceInstallState
from terralab3d.infrastructure.resources.download_manager import DownloadJobManager
from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
from terralab3d.infrastructure.resources.layer_database import LayerDatabase


class _Bridge:
    def __init__(self) -> None:
        self.snapshots: list[object] = []

    async def send_download_job_snapshot(self, snapshot: object) -> None:
        self.snapshots.append(snapshot)


def test_manual_import_to_custom_library_and_reuse(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path / "state"))
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path / "library"))
    source = tmp_path / "external" / viirs.VIIRS_FILENAME
    source.parent.mkdir()
    with rasterio.open(
        source, "w", driver="GTiff", width=2, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(0, 2, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.array([[0, 1], [-32768, 2]], dtype=np.int16), 1)
    source_bytes = source.read_bytes()
    monkeypatch.setattr(viirs, "VIIRS_BYTES", len(source_bytes))
    monkeypatch.setattr(viirs, "VIIRS_MD5", hashlib.md5(source_bytes).hexdigest())
    catalog = LayerDatabase()
    repository = ResourceInstallationRepository()
    legacy = tmp_path / "library" / "data" / "earth" / "light-pollution" / "dvnl" / "legacy-2020.tif"
    legacy.parent.mkdir(parents=True)
    legacy.write_bytes(b"fitxer EOG antic de l'usuari")
    corrupt_final = legacy.parent / viirs.VIIRS_FILENAME
    corrupt_final.write_bytes(b"font incompleta anterior")
    repository.set_resource_state(
        ResourceId(viirs.VIIRS_RESOURCE_ID), ResourceInstallState.READY, VariantId("legacy-local"),
        resolved_path=str(legacy), downloaded_bytes=legacy.stat().st_size,
    )
    bridge = _Bridge()
    resource_id = ResourceId(viirs.VIIRS_RESOURCE_ID)
    variant_id = VariantId(viirs.VIIRS_VARIANT_ID)
    manager = DownloadJobManager(
        catalog, repository, bridge,
        {resource_id: viirs.ViirsDerivativesPostProcessor(factors=(2,), verify_official=False)},
    )

    async def run() -> None:
        job = manager.start_import(resource_id, variant_id, source)
        await manager._active_tasks[job]
        assert repository.get_resource_state(resource_id, variant_id)["status"] == "READY"
        public_state = repository.snapshot()[f"{resource_id}::{variant_id}"]
        assert public_state["manifestData"]["sourceSha256"] == hashlib.sha256(source_bytes).hexdigest()
        installed = tmp_path / "library" / "data" / "earth" / "light-pollution" / "dvnl" / viirs.VIIRS_FILENAME
        assert installed.read_bytes() == source_bytes
        backups = list(installed.parent.glob(f"{viirs.VIIRS_FILENAME}.invalid-*.bak"))
        assert len(backups) == 1 and backups[0].read_bytes() == b"font incompleta anterior"
        assert source.read_bytes() == source_bytes
        manifest = tmp_path / "library" / "cache" / "resources" / "earth-light_pollution-dvnl" / "manifest.json"
        assert manifest.is_file()
        before = installed.stat().st_mtime_ns
        job = manager.start_import(resource_id, variant_id, source)
        await manager._active_tasks[job]
        assert installed.stat().st_mtime_ns == before
        assert repository.get_resource_state(resource_id, variant_id)["status"] == "READY"
        assert legacy.read_bytes() == b"fitxer EOG antic de l'usuari"
        assert repository.get_resource_state(resource_id, VariantId("legacy-local"))["status"] == "READY"
        assert len([d for d in LayerDatabase().get_all_descriptors() if d.id == resource_id]) == 1
        assert ResourceInstallationRepository().get_resource_state(resource_id, VariantId("legacy-local"))["resolvedPath"] == str(legacy)

    asyncio.run(run())


def test_import_rejects_wrong_md5_without_copying(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path / "state"))
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path / "library"))
    source = tmp_path / "external" / viirs.VIIRS_FILENAME
    source.parent.mkdir()
    with rasterio.open(
        source, "w", driver="GTiff", width=2, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(0, 2, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.ones((2, 2), dtype=np.int16), 1)
    original = source.read_bytes()
    monkeypatch.setattr(viirs, "VIIRS_BYTES", len(original))
    monkeypatch.setattr(viirs, "VIIRS_MD5", "0" * 32)
    repository = ResourceInstallationRepository()
    manager = DownloadJobManager(LayerDatabase(), repository, _Bridge())
    resource_id = ResourceId(viirs.VIIRS_RESOURCE_ID)
    variant_id = VariantId(viirs.VIIRS_VARIANT_ID)

    async def run() -> None:
        job = manager.start_import(resource_id, variant_id, source)
        await manager._active_tasks[job]

    asyncio.run(run())
    assert repository.get_resource_state(resource_id, variant_id)["status"] == "ERROR"
    assert source.read_bytes() == original
    assert not (tmp_path / "library" / "data" / "earth" / "light-pollution" / "dvnl" / viirs.VIIRS_FILENAME).exists()


def test_manager_cancellation_stops_preprocessing_without_manifest(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path / "state"))
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path / "library"))
    source = tmp_path / "external" / viirs.VIIRS_FILENAME
    source.parent.mkdir()
    with rasterio.open(
        source, "w", driver="GTiff", width=2, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(0, 2, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.ones((2, 2), dtype=np.int16), 1)
    original = source.read_bytes()
    monkeypatch.setattr(viirs, "VIIRS_BYTES", len(original))
    monkeypatch.setattr(viirs, "VIIRS_MD5", hashlib.md5(original).hexdigest())

    class _BlockingProcessor(viirs.ViirsDerivativesPostProcessor):
        def __init__(self) -> None:
            super().__init__(factors=(2,), verify_official=False)
            self.started = threading.Event()
            self.stopped = threading.Event()

        def _aggregate(self, dataset, factor, contract, *, cancel_check=None):
            self.started.set()
            try:
                while not cancel_check():
                    time.sleep(0.005)
                return super()._aggregate(dataset, factor, contract, cancel_check=cancel_check)
            finally:
                self.stopped.set()

    processor = _BlockingProcessor()
    repository = ResourceInstallationRepository()
    resource_id = ResourceId(viirs.VIIRS_RESOURCE_ID)
    variant_id = VariantId(viirs.VIIRS_VARIANT_ID)
    manager = DownloadJobManager(LayerDatabase(), repository, _Bridge(), {resource_id: processor})

    async def run() -> None:
        job = manager.start_import(resource_id, variant_id, source)
        assert await asyncio.to_thread(processor.started.wait, 2)
        manager.cancel_download(resource_id, variant_id)
        await manager._active_tasks[job]
        assert await asyncio.to_thread(processor.stopped.wait, 2)
        await asyncio.sleep(0)

    asyncio.run(run())
    assert repository.get_resource_state(resource_id, variant_id)["status"] == "PARTIAL"
    assert source.read_bytes() == original
    assert not (tmp_path / "library" / "cache" / "resources" / "earth-light_pollution-dvnl" / "manifest.json").exists()
