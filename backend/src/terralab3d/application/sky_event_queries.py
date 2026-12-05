"""Entrada compartida per als resums i directoris astronòmics del Cel."""
from __future__ import annotations

import threading
from collections.abc import Callable
from datetime import timedelta

from terralab3d.application.apparent_trajectory import VisibilityHorizon
from terralab3d.application.automatic_ephemerides import AutomaticEphemerides
from terralab3d.application.disc_events import DiscEvents, LUNAR_OCCULTATION, SOLAR_TRANSIT
from terralab3d.application.eclipse_directory import CATALOG_VERSION, list_eclipses
from terralab3d.application.ephemeris_events import EphemerisEvents, EventEphemeris, instant
from terralab3d.domain.eclipses.temporal import _check_cancel
from terralab3d.domain.horizon.calculations import geometric_horizon_elevation_deg
from terralab3d.domain.horizon.models import HorizonQuality
from terralab3d.domain.solar_system.models import ScientificObserver


class EphemerisResourcesUnavailable(RuntimeError):
    """No es pot calcular el resultat local amb els recursos actius."""


class SkyEventQueries:
    def __init__(self, provider: EventEphemeris | None, load_catalog, load_stars=None) -> None:
        self.provider = provider
        self.existing = EphemerisEvents(provider) if provider is not None else None
        self.discs = DiscEvents(provider, load_stars or (lambda: [])) if provider is not None else None
        self._merge_disc_highlights = load_stars is not None
        self.discovery = AutomaticEphemerides(provider, load_catalog) if provider is not None else None

    def query(
        self, data: dict, observer: ScientificObserver, generation: int, cancel: threading.Event,
        horizon_at: Callable[[float], float] | VisibilityHorizon | None = None,
    ) -> dict:
        mode = data.get("mode")
        if mode != "eclipse" and self.existing is None:
            raise EphemerisResourcesUnavailable(
                "Instal·la els nuclis SPICE del Sistema Solar per calcular les efemèrides."
            )
        visibility = horizon_at if isinstance(horizon_at, VisibilityHorizon) else VisibilityHorizon(
            None, geometric_horizon_elevation_deg(observer.elevation_m),
        )
        local_eclipses = mode == "eclipse" and data.get("visibleOnly") is True
        if (mode in ("discover", "pair") or local_eclipses) and visibility.require_terrain and (
            visibility.profile is None
            or visibility.profile.quality not in (HorizonQuality.REAL, HorizonQuality.PARTIAL_DEM)
            or not visibility.profile.valid_mask.any()
        ):
            raise EphemerisResourcesUnavailable(
                "El perfil de relleu d’aquest lloc encara no està disponible. "
                "No es mostren efemèrides locals fins que se’n pugui verificar la visibilitat."
            )
        if mode == "eclipse":
            result = self.eclipse_directory(data, observer, generation, cancel, horizon_at or visibility)
            return self._with_terrain_coverage(result, visibility)
        assert self.existing is not None
        if mode == "discover" and self.discovery is not None:
            kind = data.get("kind", "all")
            if self.discs is not None and kind in (SOLAR_TRANSIT, LUNAR_OCCULTATION):
                result = self.discs.query(data, observer, cancel, visibility)
                return self._with_terrain_coverage(result, visibility)
            additional = None
            if self.discs is not None and kind == "all" and self._merge_disc_highlights:
                discs = self.discs
                _check_cancel(cancel)
                stars = discs.capture_stars()
                lo, hi = (instant(data[key]).timestamp() for key in ("startUtc", "endUtc"))

                sources: tuple[bool, bool] | None = None

                def additional(a: float, b: float, actor: str) -> list[dict]:
                    nonlocal sources
                    if sources is None:
                        sources = discs.highlight_sources(actor, stars)
                    return discs.highlights(
                        observer, visibility, a, b, lo, hi, cancel, actor, stars, sources=sources,
                        include_daytime_lunar_occultations=(
                            data.get("includeDaytimeLunarOccultations") is True
                            and data.get("channel") != "overview-events"
                        ),
                    )
            result = self.discovery.query(data, observer, generation, cancel, visibility, additional)
            return self._with_terrain_coverage(result, visibility)
        return self.existing.query(data, observer, generation, cancel, visibility=visibility)

    @staticmethod
    def _with_terrain_coverage(result: dict, horizon: VisibilityHorizon) -> dict:
        if not horizon.require_terrain:
            return result
        profile = horizon.profile
        if profile is not None and profile.quality is HorizonQuality.PARTIAL_DEM:
            result["terrainCoverage"] = "partial"
        return result

    def eclipse_directory(
        self, data: dict, observer: ScientificObserver, generation: int,
        cancel: threading.Event, horizon_at: Callable[[float], float] | VisibilityHorizon,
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
