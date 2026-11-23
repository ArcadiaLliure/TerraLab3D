"""Executa consultes VIIRS fora del bucle i només publica la petició vigent."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from threading import Event

from terralab3d.domain.light_pollution.models import LightPollutionEstimate
from terralab3d.domain.light_pollution.ports import LightPollutionEstimatePort

log = logging.getLogger(__name__)


@dataclass
class _Request:
    latitude: float
    longitude: float
    cancelled: Event = field(default_factory=Event)


class LightPollutionCoordinator:
    def __init__(
        self, estimator: LightPollutionEstimatePort,
        publish: Callable[[LightPollutionEstimate], Awaitable[None]],
    ) -> None:
        self._estimator = estimator
        self._publish = publish
        self._request: _Request | None = None
        self._task: asyncio.Task[None] | None = None

    def cancel(self) -> None:
        if self._request is not None:
            self._request.cancelled.set()
            self._request = None

    def request(self, latitude: float, longitude: float) -> None:
        self.cancel()
        self._request = _Request(latitude, longitude)
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._drain(), name="viirs-contrast")

    async def _drain(self) -> None:
        while (request := self._request) is not None:
            try:
                estimate = await asyncio.to_thread(
                    self._estimator.estimate, request.latitude, request.longitude,
                    cancelled=request.cancelled.is_set,
                )
            except Exception:
                log.exception("Error inesperat a la consulta VIIRS")
                estimate = LightPollutionEstimate(cause="invalid_resource")
            if self._request is request:
                self._request = None
                await self._publish(estimate)

    async def close(self) -> None:
        self.cancel()
        if self._task is not None:
            await self._task
