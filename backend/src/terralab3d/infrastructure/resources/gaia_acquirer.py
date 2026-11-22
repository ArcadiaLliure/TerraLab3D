"""Adquisició via TAP del catàleg general brillant de Gaia DR3."""

import asyncio
import csv
import io
import json
import uuid
from pathlib import Path
from threading import Event

import aiohttp
import numpy as np

from terralab3d.domain.resources.models import DownloadJobSnapshot, ResourceInstallState
from terralab3d.infrastructure.adapters.star_catalog_adapter import GaiaStarCatalogAdapter
from terralab3d.infrastructure.app_paths import resolve_gaia_data_dir
from terralab3d.infrastructure.resources.acquirers import ResourceAcquirer, publish_verified_file

GAIA_TAP_URL = "https://gea.esac.esa.int/tap-server/tap/sync"
GAIA_QUERY = "SELECT source_id, ra, dec, phot_g_mean_mag, bp_rp FROM gaiadr3.gaia_source WHERE phot_g_mean_mag < 8"
MAX_ROWS = 100_000
MAX_BYTES = 16 * 1024 * 1024


def install_gaia_result(data: bytes, directory: Path, cancelled: Event) -> int:
    reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig")))
    required = {"source_id", "ra", "dec", "phot_g_mean_mag", "bp_rp"}
    if not required.issubset(reader.fieldnames or ()):
        raise ValueError("La resposta TAP de Gaia no conté les columnes esperades")
    rows = [(int(r["source_id"]), float(r["ra"]), float(r["dec"]),
             float(r["phot_g_mean_mag"]), float(r["bp_rp"] or "nan")) for r in reader]
    if not 0 < len(rows) < MAX_ROWS:
        raise ValueError("La resposta TAP de Gaia és buida o arriba al límit de files")
    values = np.array(rows, dtype=[("source_id", "i8"), ("ra", "f8"), ("dec", "f8"), ("mag", "f4"), ("bp_rp", "f4")])
    if not (np.all((values["ra"] >= 0) & (values["ra"] < 360))
            and np.all(abs(values["dec"]) <= 90)
            and np.all(np.isfinite(values["mag"]) & (values["mag"] < 8))
            and np.all(values["source_id"] > 0)
            and len(np.unique(values["source_id"])) == len(values)):
        raise ValueError("El catàleg TAP conté files no vàlides")
    name = f"tile_all-gaia-dr3-{uuid.uuid4().hex}.npz"
    tile = directory / name
    staged = directory / f".{name}.json"
    try:
        np.savez_compressed(tile, **{column: values[column] for column in values.dtype.names or ()})
        manifest_path = directory / "tile_manifest.json"
        manifest = {"version": 1, "deep_tiles": []}
        if manifest_path.is_file():
            try:
                saved = json.loads(manifest_path.read_text(encoding="utf-8"))
                if isinstance(saved, dict):
                    manifest.update(saved)
            except (OSError, ValueError):
                pass
        manifest["general_tile"] = {"file": name, "mag_limit": 8, "star_count": len(values)}
        staged.write_text(json.dumps(manifest), encoding="utf-8")
        if cancelled.is_set():
            raise InterruptedError("Descàrrega Gaia cancel·lada")
        publish_verified_file(staged, manifest_path)
    except Exception:
        staged.unlink(missing_ok=True)
        tile.unlink(missing_ok=True)
        raise
    return len(values)


class GaiaTapAcquirer(ResourceAcquirer):
    async def acquire(self, job_id, descriptor, variant, active_tasks) -> None:
        resource_id, variant_id = descriptor.id, variant.id
        downloaded = 0
        cancelled = Event()

        async def report(state, progress):
            await self._send_snapshot(DownloadJobSnapshot(
                job_id, resource_id, variant_id, state, downloaded, None, progress, None, None, None,
            ), force=True)

        try:
            if str(resource_id) != "sky.stars.full" or str(variant_id) != "dr3":
                raise ValueError("Consulta TAP no configurada per a aquesta variant")
            directory = resolve_gaia_data_dir()
            self.repository.set_resource_state(resource_id, ResourceInstallState.DOWNLOADING, variant_id)
            await report(ResourceInstallState.DOWNLOADING, None)
            local = await asyncio.to_thread(lambda: GaiaStarCatalogAdapter(directory).load_general_catalog())
            if local is not None and len(local):
                count = len(local)
            else:
                async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=120)) as session:
                    params = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "MAXREC": str(MAX_ROWS), "QUERY": GAIA_QUERY}
                    async with session.get(GAIA_TAP_URL, params=params) as response:
                        response.raise_for_status()
                        data = bytearray()
                        async for block in response.content.iter_chunked(64 * 1024):
                            data.extend(block)
                            if len(data) > MAX_BYTES:
                                raise ValueError("La resposta TAP supera el límit de mida")
                downloaded = len(data)
                count = await asyncio.to_thread(install_gaia_result, bytes(data), directory, cancelled)
            self.repository.set_resource_state(resource_id, ResourceInstallState.READY, variant_id,
                                               resolved_path=str(directory), downloaded_bytes=downloaded,
                                               manifest_data={"starCount": count, "localReuse": downloaded == 0})
            await report(ResourceInstallState.READY, 1)
        except asyncio.CancelledError:
            cancelled.set()
            raise
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError, TypeError, OverflowError) as exc:
            await self._fail_job(job_id, resource_id, variant_id, "GAIA_TAP", str(exc))
        finally:
            if active_tasks.get(job_id) is asyncio.current_task():
                active_tasks.pop(job_id)
