"""Atomic renderer-neutral state for one interactive simulation instant."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Literal


TemporalAuthority = Literal["preview", "authoritative"]


@dataclass(frozen=True, slots=True)
class TemporalSceneState:
    generation_id: int
    simulation_time: datetime
    observer_generation: int
    authority: TemporalAuthority
    solar_system: Any
    sky_environment: Any
    lighting_environment: Any
    astronomical_event: Any
    sidereal_time_deg: float | None = None
    celestial_transform: dict | None = None
    scrub_final: bool = False

    def to_dict(self) -> dict[str, Any]:
        timestamp = self.simulation_time.astimezone(timezone.utc).isoformat().replace(
            "+00:00", "Z"
        )
        payload = {
            "generationId": self.generation_id,
            "simulationTime": timestamp,
            "observerGeneration": self.observer_generation,
            "authority": self.authority,
            "solarSystem": self.solar_system.to_dict(),
            "skyEnvironment": self.sky_environment.to_dict(),
            "lightingEnvironment": self.lighting_environment.to_dict(),
            "astronomicalEvent": self.astronomical_event.to_dict(),
        }
        if self.sidereal_time_deg is not None:
            payload["siderealTimeDeg"] = self.sidereal_time_deg
        if self.celestial_transform is not None:
            payload["celestialTransform"] = self.celestial_transform
        if self.scrub_final:
            payload["scrubFinal"] = True
        return payload
