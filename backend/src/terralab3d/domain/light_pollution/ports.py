"""Port de consulta geogràfica per a l'estimació zenital."""

from collections.abc import Callable
from typing import Protocol

from .models import LightPollutionEstimate


class LightPollutionEstimatePort(Protocol):
    def estimate(
        self, latitude_deg: float, longitude_deg: float, *, cancelled: Callable[[], bool],
    ) -> LightPollutionEstimate:
        ...
