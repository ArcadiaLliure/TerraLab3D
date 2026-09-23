"""Coordinador d'aplicació per al càlcul de skyglow direccional (7.1-C).

Orquestra el solver de dispersió amb el camp emissiu B (compartit amb 7.3),
publicant el buffer angular com a recurs binari versionat. Segueix el patró
latest-wins de ``HorizonCoordinator``.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from typing import Any, Awaitable, Callable

from terralab3d.application.ports.ground_emission import GroundEmissionFieldPort
from terralab3d.application.ports.terrain import ElevationPort
from terralab3d.domain.light_pollution.angular_buffer import pack_skyglow_snapshot
from terralab3d.domain.light_pollution.emission import GroundEmissionCell
from terralab3d.domain.light_pollution.skyglow_models import (
    ClearAtmosphereProfile,
    DEFAULT_GRID,
    ObserverPhysicalPose,
    SkyglowGridSpec,
    VerticalDatum,
)
from terralab3d.domain.light_pollution.skyglow_solver import (
    DemElevationSampler,
    SkyglowSolverConfig,
    solve_skyglow_snapshot,
)
from terralab3d.domain.light_pollution.zenith_estimator import estimate_zenith_sqm
from terralab3d.domain.observer.models import GeoLocation

log = logging.getLogger("terralab3d.skyglow.coordinator")


class _PortDemSampler:
    """Adapta ``ElevationPort`` al protocol ``DemElevationSampler``."""

    def __init__(self, port: ElevationPort) -> None:
        self._port = port

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        sample = self._port.elevation(GeoLocation(latitude_deg, longitude_deg))
        if sample.available and sample.elevation_m is not None:
            return sample.elevation_m
        return None


class SkyglowCoordinator:
    """Gestiona el càlcul latest-wins de skyglow i la seva publicació binària."""

    def __init__(
        self,
        emission_field: GroundEmissionFieldPort,
        elevation_port: ElevationPort | None = None,
        binary_publisher: Callable[
            [str, str, dict[str, Any], bytes], Awaitable[int | None]
        ] | None = None,
        json_publisher: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
        *,
        grid: SkyglowGridSpec = DEFAULT_GRID,
        atmosphere: ClearAtmosphereProfile | None = None,
        config: SkyglowSolverConfig | None = None,
    ) -> None:
        self._field = emission_field
        self._elevation_port = elevation_port
        self._binary_publisher = binary_publisher
        self._json_publisher = json_publisher
        self._grid = grid
        self._atmosphere = atmosphere or ClearAtmosphereProfile()
        self._config = config or SkyglowSolverConfig()
        self._dem_sampler: DemElevationSampler | None = (
            _PortDemSampler(elevation_port) if elevation_port is not None else None
        )
        self._enabled = True
        self._generation = 0
        self._pending_request: tuple[float, float, float] | None = None
        self._task: asyncio.Task[None] | None = None
        self._cancel_event: threading.Event | None = None
        self._closed = False

    @property
    def enabled(self) -> bool:
        return self._enabled

    @enabled.setter
    def enabled(self, value: bool) -> None:
        self._enabled = bool(value)

    def set_binary_publisher(
        self,
        publisher: Callable[[str, str, dict[str, Any], bytes], Awaitable[int | None]],
    ) -> None:
        self._binary_publisher = publisher

    def set_json_publisher(
        self,
        publisher: Callable[[dict[str, Any]], Awaitable[None]],
    ) -> None:
        self._json_publisher = publisher

    async def request_for_observer(
        self,
        latitude_deg: float,
        longitude_deg: float,
        z_abs_m: float,
    ) -> None:
        """Sol·licita un càlcul de skyglow (latest-wins, no bloquejant)."""
        if not self._enabled or self._closed:
            return
        self._pending_request = (latitude_deg, longitude_deg, z_abs_m)
        if self._cancel_event is not None:
            self._cancel_event.set()
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._drain(), name="skyglow-latest-wins")

    async def cancel(self) -> None:
        self._pending_request = None
        if self._cancel_event is not None:
            self._cancel_event.set()

    async def close(self) -> None:
        self._closed = True
        await self.cancel()
        if self._task is not None:
            await self._task

    async def _drain(self) -> None:
        try:
            while self._pending_request is not None and not self._closed:
                req = self._pending_request
                self._pending_request = None
                self._cancel_event = threading.Event()
                lat, lon, z_abs = req

                self._generation += 1
                gen = self._generation

                # En l'arrencada inicial, donem temps a que l'UI i el backend carreguin l'escena principal
                if gen == 1:
                    await asyncio.sleep(2.0)

                # Publicar status d'inici
                await self._status("computing", 0.0, gen)

                try:
                    started = time.perf_counter()

                    # Obtenir fonts emissives
                    observer = ObserverPhysicalPose(
                        latitude_deg=lat,
                        longitude_deg=lon,
                        z_abs_m=z_abs,
                    )

                    loop = asyncio.get_running_loop()

                    # Obtenir cel·les B en background thread amb resolució adaptativa
                    cells = await asyncio.to_thread(
                        self._field.radius_adaptive,
                        lat, lon, self._config.source_radius_m,
                        max_cells=self._config.source_max_cells,
                    )

                    if self._pending_request is not None:
                        continue

                    # Convertir cel·les a tupla de fonts
                    sources = _cells_to_sources(cells)

                    # Obtenir hipòtesi angular
                    hypotheses = self._field.angular_hypotheses()
                    hypothesis = hypotheses[min(
                        self._config.angular_hypothesis_index,
                        len(hypotheses) - 1,
                    )]

                    await self._status("solving", 0.1, gen)

                    # Resoldre en background thread
                    snapshot = await asyncio.to_thread(
                        solve_skyglow_snapshot,
                        observer,
                        sources,
                        self._atmosphere,
                        hypothesis,
                        grid=self._grid,
                        config=self._config,
                        dem_sampler=self._dem_sampler,
                        emission_source_sha256=self._field.source_sha256,
                        emission_model_version=self._field.emission_model_version,
                        generation=gen,
                        cancel_event=self._cancel_event,
                    )

                    if self._pending_request is not None:
                        continue

                    elapsed_ms = (time.perf_counter() - started) * 1000.0

                    # Publicar
                    if self._binary_publisher is not None:
                        metadata, payload = pack_skyglow_snapshot(snapshot)
                        await self._binary_publisher(
                            "earth.skyglow.angular",
                            str(gen),
                            metadata,
                            payload,
                        )

                    # Estimar SQM Zenital i Bortle
                    zenith_est = estimate_zenith_sqm(snapshot)
                    zenith_data = {
                        "sqmZenithMagArcsec2": zenith_est.sqm_zenith_mag_arcsec2,
                        "bortleEquivalent": zenith_est.bortle_equivalent,
                        "uncalibrated": zenith_est.uncalibrated,
                    }

                    await self._status("completed", 1.0, gen, zenith_data=zenith_data)

                    log.info(
                        "Skyglow snapshot publicat: %d fonts, peak=%.4f, "
                        "cobertura=%.2f, temps=%.0f ms (lat=%.4f, lon=%.4f, z=%.0f m)",
                        snapshot.source_count,
                        snapshot.peak_radiance,
                        snapshot.coverage,
                        elapsed_ms,
                        lat, lon, z_abs,
                    )

                except Exception as exc:
                    log.warning("Error en càlcul de skyglow: %s", exc)
                    await self._status("error", None, gen, message=str(exc))

        finally:
            self._task = None
            self._cancel_event = None

    async def _status(
        self,
        phase: str,
        progress: float | None,
        generation: int,
        *,
        message: str | None = None,
        zenith_data: dict[str, Any] | None = None,
    ) -> None:
        if self._json_publisher is None:
            return
        try:
            payload = {
                "type": "skyglow_status",
                "phase": phase,
                "progress": progress,
                "generation": generation,
                "message": message,
            }
            if zenith_data is not None:
                payload["zenithEstimate"] = zenith_data
            await self._json_publisher(payload)
        except Exception:
            pass


def _cells_to_sources(
    cells: tuple[GroundEmissionCell, ...],
) -> list[tuple[float, float, float, float, float]]:
    """Converteix cel·les emissives a tupla de fonts per al solver."""
    import math
    sources: list[tuple[float, float, float, float, float]] = []
    for cell in cells:
        if not cell.valid or cell.emission_proxy <= 0:
            continue
        z = cell.elevation_m if cell.elevation_m is not None else 0.0
        # Avaluem la meitat de la diagonal assumint forma quadrada: sqrt(2*A)/2 = sqrt(A/2)
        half_diag = math.sqrt(cell.full_area_m2 / 2.0)
        sources.append((
            cell.centroid_lat_deg,
            cell.centroid_lon_deg,
            z,
            cell.emission_proxy,
            half_diag,
        ))
    return sources
