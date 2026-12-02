"""Adquisició Gaia per lots, amb reutilització de la biblioteca local."""

import asyncio
import csv
import io
import json
import uuid
from pathlib import Path
from threading import Event
from xml.etree import ElementTree as ET

import aiohttp
import numpy as np

from terralab3d.domain.resources.models import DownloadJobSnapshot, ResourceInstallState
from terralab3d.infrastructure.app_paths import resolve_gaia_data_dir
from terralab3d.infrastructure.resources.acquirers import ResourceAcquirer, publish_verified_file

MAX_ROWS = 100_000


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
            and np.all(np.isfinite(values["mag"]))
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
        manifest["general_tile"] = {"file": name, "mag_limit": float(values["mag"].max()), "star_count": len(values)}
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
        from .gaia_batches import acquire, magnitude
        resource_id, variant_id = descriptor.id, variant.id
        cancelled = Event()
        previous = (self.repository.get_resource_state(resource_id,variant_id) or {}).get("manifestData") or {}
        async def report(state, progress, detail=None):
            await self._send_snapshot(DownloadJobSnapshot(
                job_id, resource_id, variant_id, state, 0, None, progress, detail, None, None,
            ), force=True)

        try:
            if str(resource_id) != "sky.stars.full" or str(variant_id) != "dr3":
                raise ValueError("Consulta TAP no configurada per a aquesta variant")
            limit = magnitude(dict(variant.metadata).get("magnitudeLimit",15.0))
            directory = resolve_gaia_data_dir()
            self.repository.set_resource_state(resource_id, ResourceInstallState.DOWNLOADING, variant_id,
                manifest_data=dict(previous,requestedMagnitudeLimit=limit))
            await report(ResourceInstallState.DOWNLOADING, None)
            loop = asyncio.get_running_loop()
            def progress(completed,remaining,detail):
                if cancelled.is_set():
                    raise InterruptedError("Adquisició Gaia cancel·lada")
                loop.call_soon_threadsafe(lambda: asyncio.create_task(report(ResourceInstallState.DOWNLOADING,None,
                    f"{completed} lots verificats · {detail}")))
            metadata = await asyncio.to_thread(acquire,limit,cancelled,progress,directory=directory)
            self.repository.set_resource_state(resource_id, ResourceInstallState.READY, variant_id,
                                               resolved_path=str(directory), manifest_data=metadata)
            await report(ResourceInstallState.READY, 1)
        except asyncio.CancelledError:
            cancelled.set()
            raise
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError, TypeError, OverflowError, KeyError, ET.ParseError) as exc:
            await self._fail_job(job_id, resource_id, variant_id, "GAIA_TAP", str(exc))
        finally:
            if active_tasks.get(job_id) is asyncio.current_task():
                active_tasks.pop(job_id)
