from __future__ import annotations

import asyncio
import hashlib
from dataclasses import replace
from pathlib import Path

from aiohttp import web
import numpy as np
import rasterio
from rasterio.transform import from_origin

from terralab3d.domain.identifiers import ResourceId, VariantId
from terralab3d.domain.resources.models import ChecksumSpec, ResourceInstallState
from terralab3d.infrastructure.adapters.light_pollution.viirs import (
    VIIRS_FILENAME, VIIRS_RESOURCE_ID, VIIRS_VARIANT_ID, ViirsDerivativesPostProcessor,
)
from terralab3d.infrastructure.app_paths import resolve_download_temp_dir, resolve_resource_install_dir
from terralab3d.infrastructure.resources.download_manager import DownloadJobManager
from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
from terralab3d.infrastructure.resources.layer_database import LayerDatabase


class _Bridge:
    def __init__(self) -> None:
        self.snapshots: list[object] = []
        self.on_snapshot = None

    async def send_download_job_snapshot(self, snapshot: object) -> None:
        self.snapshots.append(snapshot)
        if self.on_snapshot is not None:
            self.on_snapshot(snapshot)


def _source_bytes(path: Path) -> bytes:
    with rasterio.open(
        path, "w", driver="GTiff", width=2, height=2, count=1,
        dtype="int16", crs="EPSG:4326", transform=from_origin(0, 2, 1, 1), nodata=-32768,
    ) as dataset:
        dataset.write(np.array([[0, 1], [-32768, 2]], dtype=np.int16), 1)
    return path.read_bytes()


def _manager(monkeypatch, tmp_path: Path, url: str, content: bytes, *, wrong_hash: bool = False):
    monkeypatch.setenv("APPDATA", str(tmp_path / "state"))
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path / "library"))
    catalog = LayerDatabase()
    resource_id = ResourceId(VIIRS_RESOURCE_ID)
    variant_id = VariantId(VIIRS_VARIANT_ID)
    descriptor = catalog.get_descriptor(resource_id)
    variant = next(item for item in descriptor.variants if item.id == variant_id)
    digest = hashlib.md5(content).hexdigest()
    if wrong_hash:
        digest = "0" * 32
    catalog._descriptors[resource_id] = replace(descriptor, variants=(replace(
        variant, source_url=url, expected_bytes=len(content),
        checksum=ChecksumSpec(algorithm="md5", value=digest),
    ), *tuple(item for item in descriptor.variants if item.id != variant_id)))
    repository = ResourceInstallationRepository()
    bridge = _Bridge()
    manager = DownloadJobManager(
        catalog, repository, bridge,
        {resource_id: ViirsDerivativesPostProcessor(factors=(2,), verify_official=False)},
    )
    return manager, repository, bridge, resource_id, variant_id


def test_partial_download_resumes_and_reuses_verified_source(monkeypatch, tmp_path: Path) -> None:
    payload = _source_bytes(tmp_path / VIIRS_FILENAME)

    async def scenario() -> None:
        requests: list[str | None] = []

        async def serve(request: web.Request) -> web.Response:
            header = request.headers.get("Range")
            requests.append(header)
            if header:
                start = int(header.removeprefix("bytes=").removesuffix("-"))
                return web.Response(
                    status=206, body=payload[start:],
                    headers={"Content-Range": f"bytes {start}-{len(payload) - 1}/{len(payload)}"},
                )
            return web.Response(body=payload)

        app = web.Application()
        app.router.add_get("/" + VIIRS_FILENAME, serve)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        try:
            port = site._server.sockets[0].getsockname()[1]
            url = f"http://127.0.0.1:{port}/{VIIRS_FILENAME}?download=1"
            manager, repository, _, resource_id, variant_id = _manager(monkeypatch, tmp_path, url, payload)
            partial = resolve_download_temp_dir() / f"{VIIRS_FILENAME}.part"
            partial.write_bytes(payload[:100])
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert requests == ["bytes=100-"]
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.READY.value
            installed = resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME
            assert installed.read_bytes() == payload
            assert not partial.exists()
            before = installed.stat().st_mtime_ns
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert requests == ["bytes=100-"]
            assert installed.stat().st_mtime_ns == before
        finally:
            await runner.cleanup()

    asyncio.run(scenario())


def test_bad_hash_never_installs_download(monkeypatch, tmp_path: Path) -> None:
    payload = _source_bytes(tmp_path / VIIRS_FILENAME)

    async def scenario() -> None:
        app = web.Application()
        async def serve(_request: web.Request) -> web.Response:
            return web.Response(body=payload)
        app.router.add_get("/" + VIIRS_FILENAME, serve)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        try:
            port = site._server.sockets[0].getsockname()[1]
            manager, repository, _, resource_id, variant_id = _manager(
                monkeypatch, tmp_path, f"http://127.0.0.1:{port}/{VIIRS_FILENAME}?download=1",
                payload, wrong_hash=True,
            )
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.ERROR.value
            assert not (resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME).exists()
            assert not (resolve_download_temp_dir() / f"{VIIRS_FILENAME}.part").exists()
        finally:
            await runner.cleanup()

    asyncio.run(scenario())


def test_incompatible_content_range_preserves_partial(monkeypatch, tmp_path: Path) -> None:
    payload = _source_bytes(tmp_path / VIIRS_FILENAME)

    async def scenario() -> None:
        app = web.Application()
        async def serve(_request: web.Request) -> web.Response:
            return web.Response(
                status=206, body=payload,
                headers={"Content-Range": f"bytes 0-{len(payload) - 1}/{len(payload)}"},
            )
        app.router.add_get("/" + VIIRS_FILENAME, serve)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        try:
            port = site._server.sockets[0].getsockname()[1]
            manager, repository, _, resource_id, variant_id = _manager(
                monkeypatch, tmp_path, f"http://127.0.0.1:{port}/{VIIRS_FILENAME}?download=1", payload,
            )
            partial = resolve_download_temp_dir() / f"{VIIRS_FILENAME}.part"
            partial.write_bytes(payload[:100])
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.ERROR.value
            assert partial.read_bytes() == payload[:100]
            assert not (resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME).exists()
        finally:
            await runner.cleanup()

    asyncio.run(scenario())


def test_cancelled_download_keeps_partial_and_can_resume(monkeypatch, tmp_path: Path) -> None:
    payload = _source_bytes(tmp_path / VIIRS_FILENAME)

    async def scenario() -> None:
        requests: list[str | None] = []

        async def serve(request: web.Request) -> web.StreamResponse:
            header = request.headers.get("Range")
            requests.append(header)
            if header:
                start = int(header.removeprefix("bytes=").removesuffix("-"))
                return web.Response(
                    status=206, body=payload[start:],
                    headers={"Content-Range": f"bytes {start}-{len(payload) - 1}/{len(payload)}"},
                )
            response = web.StreamResponse(status=200)
            await response.prepare(request)
            await response.write(payload[:64])
            await asyncio.sleep(0.2)
            try:
                await response.write(payload[64:])
                await response.write_eof()
            except ConnectionResetError:
                pass
            return response

        app = web.Application()
        app.router.add_get("/" + VIIRS_FILENAME, serve)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        try:
            port = site._server.sockets[0].getsockname()[1]
            manager, repository, bridge, resource_id, variant_id = _manager(
                monkeypatch, tmp_path, f"http://127.0.0.1:{port}/{VIIRS_FILENAME}?download=1", payload,
            )
            cancelled = False

            def cancel_first_chunk(snapshot: object) -> None:
                nonlocal cancelled
                if snapshot.state == ResourceInstallState.DOWNLOADING and snapshot.downloaded_bytes and not cancelled:
                    cancelled = True
                    manager.cancel_download(resource_id, variant_id)

            bridge.on_snapshot = cancel_first_chunk
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert cancelled
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.PARTIAL.value
            partial = resolve_download_temp_dir() / f"{VIIRS_FILENAME}.part"
            partial_bytes = partial.read_bytes()
            assert 0 < len(partial_bytes) < len(payload)
            bridge.on_snapshot = None
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert requests == [None, f"bytes={len(partial_bytes)}-"]
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.READY.value
            assert (resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME).read_bytes() == payload
        finally:
            await runner.cleanup()

    asyncio.run(scenario())


def test_corrupt_installed_source_is_backed_up_before_recovery(monkeypatch, tmp_path: Path) -> None:
    payload = _source_bytes(tmp_path / VIIRS_FILENAME)

    async def scenario() -> None:
        requests = 0

        async def serve(_request: web.Request) -> web.Response:
            nonlocal requests
            requests += 1
            return web.Response(body=payload)

        app = web.Application()
        app.router.add_get("/" + VIIRS_FILENAME, serve)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        try:
            port = site._server.sockets[0].getsockname()[1]
            manager, repository, _, resource_id, variant_id = _manager(
                monkeypatch, tmp_path, f"http://127.0.0.1:{port}/{VIIRS_FILENAME}?download=1", payload,
            )
            installed = resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME
            corrupt = b"x" * len(payload)
            installed.write_bytes(corrupt)
            job = manager.start_download(resource_id, variant_id)
            await manager._active_tasks[job]
            assert repository.get_resource_state(resource_id, variant_id)["status"] == ResourceInstallState.READY.value
            assert installed.read_bytes() == payload
            backups = list(installed.parent.glob(f"{VIIRS_FILENAME}.invalid-*.bak"))
            assert len(backups) == 1 and backups[0].read_bytes() == corrupt
            assert requests == 1
        finally:
            await runner.cleanup()

    asyncio.run(scenario())
