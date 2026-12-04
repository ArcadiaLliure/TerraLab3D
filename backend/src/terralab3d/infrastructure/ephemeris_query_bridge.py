"""Orquestra peticions d'efemèrides fora del bucle WebSocket."""
from __future__ import annotations

import asyncio
import logging
import time
import threading
from collections.abc import Callable
from typing import Protocol

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.sky_event_queries import EphemerisResourcesUnavailable
from terralab3d.domain.eclipses.temporal import EventSearchCancelled
from terralab3d.domain.horizon.models import HorizonProfile
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.infrastructure.websocket_bridge import WebSocketBridge

log = logging.getLogger(__name__)


class EphemerisQueryPort(Protocol):
    def query(
        self, data: dict, observer: ScientificObserver, generation: int, cancel: threading.Event,
        horizon_at: Callable[[float], float] | VisibilityHorizon | None,
    ) -> dict: ...


class EphemerisQueryBridge:
    def __init__(
        self, bridge: WebSocketBridge, service: EphemerisQueryPort,
        observer: Callable[[], ScientificObserver], generation: Callable[[], int],
        horizon: Callable[[], HorizonProfile | None],
        visibility_horizon: Callable[[ScientificObserver, int], VisibilityHorizon] | None = None,
    ) -> None:
        self.bridge, self.service = bridge, service
        self.observer, self.generation, self.horizon = observer, generation, horizon
        self.visibility_horizon = visibility_horizon
        self.active: dict[tuple[str, str], tuple[str, threading.Event]] = {}
        self.tasks: set[asyncio.Task] = set()
        self.slots = asyncio.Semaphore(2)
        bridge.on("query_ephemeris_events", self.request)
        bridge.on("cancel_ephemeris_query", self.cancel)
        bridge.on_disconnect(self.disconnect)

    async def request(self, data: dict) -> None:
        client = self.bridge.current_client_id
        request = data.get("requestId")
        channel = data.get("channel")
        if not client or not isinstance(request, str) or not 1 <= len(request) <= 80:
            return
        if channel not in ("search", "inspection", "preview", "overview-events", "overview-eclipses"):
            return
        key = (client, channel)
        self.stop(key)
        cancel = threading.Event()
        self.active[key] = (request, cancel)
        observer, generation, profile = self.observer(), self.generation(), self.horizon()
        if profile and (
            profile.observer_generation != generation
            or abs(profile.latitude_deg - observer.latitude_deg) >= 0.009
            or abs((profile.longitude_deg - observer.longitude_deg + 180) % 360 - 180) >= 0.009
            or (profile.eye_elevation_m is not None and abs(profile.eye_elevation_m - observer.elevation_m) >= 5)
        ):
            profile = None
        visibility = (
            self.visibility_horizon(observer, generation)
            if self.visibility_horizon is not None and data.get("mode") in ("discover", "pair", "eclipse") else None
        )
        task = asyncio.create_task(self.run(data, key, request, cancel, observer, generation, profile, visibility))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    def stop(self, key: tuple[str, str]) -> None:
        previous = self.active.pop(key, None)
        if previous:
            previous[1].set()

    async def cancel(self, data: dict) -> None:
        key = (self.bridge.current_client_id, str(data.get("channel")))
        previous = self.active.get(key)
        if previous and previous[0] == data.get("requestId"):
            self.stop(key)

    async def disconnect(self, client: str) -> None:
        for key in tuple(self.active):
            if key[0] == client:
                self.stop(key)

    async def close(self) -> None:
        for key in tuple(self.active):
            self.stop(key)
        if self.tasks:
            await asyncio.gather(*tuple(self.tasks), return_exceptions=True)

    async def run(self, data, key, request, cancel, observer, generation, profile, visibility=None) -> None:
        async def send(status, **extra):
            if not cancel.is_set():
                await self.bridge.send_view({
                    "type": "ephemeris_query_result", "requestId": request, "status": status, **extra,
                })

        started = time.perf_counter()
        try:
            async with self.slots:
                if cancel.is_set():
                    return
                result = await asyncio.to_thread(
                    self.service.query, data, observer, generation, cancel,
                    visibility if visibility is not None else (profile.elevation_at_azimuth if profile else None),
                )
            if data.get("mode") != "body" and (generation != self.generation() or observer != self.observer()):
                await send("stale", message="Ha canviat el lloc d'observació. Torna a fer la consulta.")
            elif (visibility is not None and self.visibility_horizon is not None
                  and visibility.revision != self.visibility_horizon(observer, generation).revision):
                await send("stale", message="Ha canviat l'horitzó. Torna a fer la consulta.")
            else:
                log.debug("Efemèrides consulta=%s files=%s ms=%.1f", request, len(result["rows"]), (time.perf_counter()-started)*1000)
                await send("ok", **result)
        except EventSearchCancelled:
            pass
        except EphemerisResourcesUnavailable as exc:
            await send("unavailable", message=str(exc))
        except (ValueError, KeyError, TypeError) as exc:
            await send("invalid", message=str(exc))
        except Exception:
            log.exception("Error de consulta d'efemèrides request=%s", request)
            await send("error", message="No s'ha pogut calcular amb els nuclis i l'interval seleccionats.")
        finally:
            if self.active.get(key) == (request, cancel):
                self.active.pop(key, None)
