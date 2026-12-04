"""Entrada compartida per als resums i directoris astronòmics del Cel."""
from __future__ import annotations

import threading
from collections.abc import Callable
from datetime import timedelta

from terralab3d.application.automatic_ephemerides import AutomaticEphemerides
from terralab3d.application.eclipse_directory import CATALOG_VERSION, list_eclipses
from terralab3d.application.ephemeris_events import EphemerisEvents, EventEphemeris, instant
from terralab3d.domain.eclipses.temporal import _check_cancel
from terralab3d.domain.solar_system.models import ScientificObserver


class EphemerisResourcesUnavailable(RuntimeError):
    """No es pot calcular el resultat local amb els recursos actius."""


class SkyEventQueries:
    def __init__(self, provider: EventEphemeris | None, load_catalog) -> None:
        self.provider = provider
        self.existing = EphemerisEvents(provider) if provider is not None else None
        self.discovery = AutomaticEphemerides(provider, load_catalog) if provider is not None else None

    def query(
        self, data: dict, observer: ScientificObserver, generation: int, cancel: threading.Event,
        horizon_at: Callable[[float], float] | None = None,
    ) -> dict:
        mode = data.get("mode")
        if mode == "eclipse":
            return self.eclipse_directory(data, observer, generation, cancel, horizon_at)
        if self.existing is None:
            raise EphemerisResourcesUnavailable(
                "Instal·la els nuclis SPICE del Sistema Solar per calcular les efemèrides."
            )
        if mode == "discover" and self.discovery is not None:
            return self.discovery.query(data, observer, generation, cancel, horizon_at)
        return self.existing.query(data, observer, generation, cancel, horizon_at)

    def eclipse_directory(
        self, data: dict, observer: ScientificObserver, generation: int,
        cancel: threading.Event, horizon_at: Callable[[float], float] | None,
    ) -> dict:
        start, end = instant(data["startUtc"]), instant(data["endUtc"])
        if not timedelta(0) < end - start <= timedelta(days=1827):
            raise ValueError("Tria un interval positiu de fins a cinc anys per als eclipsis.")
        offset, limit = data.get("offset", 0), data.get("limit", 16)
        if type(offset) is not int or type(limit) is not int or not 0 <= offset <= 1000 or not 1 <= limit <= 50:
            raise ValueError("Pàgina d'eclipsis no vàlida.")
        if data.get("visibleOnly") is True and self.existing is None:
            raise EphemerisResourcesUnavailable("Cal SPICE per filtrar els eclipsis visibles des d'aquí.")
        version = self.provider.kernel_generation if self.provider else CATALOG_VERSION
        events = list_eclipses(
            self.existing.eclipse_search if self.existing else None, self.provider, data,
            start, end, observer, generation, cancel, horizon_at,
        )
        _check_cancel(cancel)
        if self.provider and version != self.provider.kernel_generation:
            raise EphemerisResourcesUnavailable("Els nuclis han canviat. Torna a cercar els eclipsis.")
        last = offset + limit
        return {
            "rows": events[offset:last], "nextOffset": last if last < len(events) else None,
            "kernelGeneration": version, "reference": f"{CATALOG_VERSION}+local-SPICE" if self.provider else CATALOG_VERSION,
        }
