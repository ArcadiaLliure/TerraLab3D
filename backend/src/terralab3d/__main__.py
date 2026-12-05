"""Punt d'entrada de l'aplicació TerraLab3D.

Ús::

    python -m terralab3d

Seqüència:
  1. Compilar el frontend TypeScript (esbuild, una sola vegada).
  2. Iniciar el servidor aiohttp (HTTP estàtic + pont WebSocket).
  3. Obrir el navegador del sistema.
  4. Esperar el dóna-m'hi-l'anotació (handshake) del pont.
  5. Escoltar esdeveniments camera_changed, viewport_resized, etc.
  6. En Ctrl-C o tancament del navegador → demanar tancament del frontend → sortir netaient.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import signal
import sys
import threading
import uuid
import webbrowser
from dataclasses import replace
from pathlib import Path
from typing import Any
from datetime import datetime, timedelta, timezone

from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.time.models import ClockMode, SimulationInstant, ClockState
from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer
from terralab3d.domain.light_pollution.models import LightPollutionEstimate, LightPollutionMode
from terralab3d.domain.geometry import HorizontalCoordinate
from terralab3d.domain.solar_system.models import (
    ApparentBodyState,
    EphemerisQuality,
    ScientificObserver,
    SolarSystemSnapshot,
)
from terralab3d.domain.star_trails.models import (
    StarTrailPlaybackConfig,
    clamped_exposure_seconds,
)
from terralab3d.domain.lighting.environment import LightingEnvironmentComposer
from terralab3d.application.ephemeris_coordinator import EphemerisCoordinator
from terralab3d.application.solar_system_preview import (
    SolarSystemPreviewBody,
    SolarSystemPreviewService,
    SolarSystemPreviewSnapshot,
)
from terralab3d.application.temporal_scene import TemporalSceneState
from terralab3d.application.orbit_sampler import OrbitSampler
from terralab3d.application.apparent_trajectory import (
    ApparentTrajectoryCoordinator,
    ApparentTrajectorySampler,
    observable_from_message,
)
from terralab3d.application.sky_event_queries import SkyEventQueries
from terralab3d.infrastructure.ephemeris_query_bridge import EphemerisQueryBridge
from terralab3d.application.astronomical_events import (
    AstronomicalEventSearcher,
    AstronomicalEventService,
    EventSearchCoordinator,
)
from terralab3d.application.search_coordinator import AstronomicalSearchCoordinator
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery
from terralab3d.application.tonight_recommendations import TonightRecommendations, SECTORS

from terralab3d.domain.eclipses.models import (
    AstronomicalEventEphemeris,
    EclipseKind,
    GeometryQuality,
)
from terralab3d.domain.eclipses.services import AstronomicalEventCalculator
from terralab3d.domain.visibility.models import TrajectoryResolution
from terralab3d.infrastructure.adapters.ephemeris.adapter import SkyfieldEphemerisAdapter
from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("terralab3d")

SIMULATION_TICK_INTERVAL_SEC = 1.0  # 1 update per second for stable base ephemeris

async def run() -> int:
    """Punt d'entrada asíncron principal."""
    from terralab3d.infrastructure.bundler import bundle_frontend
    from terralab3d.infrastructure.server import TerraLabServer
    from terralab3d.infrastructure.websocket_bridge import WebSocketBridge
    from terralab3d.infrastructure.adapters.file_assets.moon_surface import ManagedMoonSurfaceAssets
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets
    from terralab3d.infrastructure.adapters.file_assets.lunar_limb import LroLolaLimbProfileProvider
    from terralab3d.infrastructure.adapters.file_assets.galactic import ManagedGalacticAssets
    from terralab3d.infrastructure.adapters.planck.adapter import PlanckDustAdapter
    from terralab3d.infrastructure.adapters.file_assets.diffuse_sky import DiffuseSkyPostProcessor
    from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogPostProcessor, NgcCatalogAdapter
    from terralab3d.infrastructure.adapters.iau_star_names import (
        IAU_STAR_NAMES, IAU_STAR_NAMES_2022, IauStarNamesPostProcessor,
    )
    from terralab3d.infrastructure.adapters.light_pollution.viirs import (
        VIIRS_RESOURCE_ID, VIIRS_VARIANT_ID, ViirsDerivativesPostProcessor,
    )
    from terralab3d.domain.resources.models import DownloadJobSnapshot, ResourceInstallState
    from terralab3d.infrastructure.resources.layer_database import LayerDatabase
    from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
    from terralab3d.infrastructure.resources.download_manager import DownloadJobManager
    from terralab3d.domain.identifiers import ResourceId, VariantId

    # ── 1. Compilar frontend i inicialitzar assets de dades ───────────
    try:
        dist_dir = bundle_frontend()
    except Exception as exc:
        log.error("La meva construcció del frontend ha fallat: %s", exc)
        return 1

    # ── 2. Crear pont i servidor ──────────────────────────────────────
    bridge = WebSocketBridge()
    from terralab3d.application.observation_coordinator import ObservationCoordinator
    from terralab3d.application.measurement_coordinator import MeasurementCoordinator
    from terralab3d.domain.optics.calculations import OpticalValidationError
    from terralab3d.domain.measurements.calculations import MeasurementValidationError
    from terralab3d.domain.optics.models import DeepCatalogStatus
    from terralab3d.infrastructure.adapters.persistence.adapter import AtomicTextPreferencesAdapter

    observation_coordinator = ObservationCoordinator(
        AtomicTextPreferencesAdapter(), bridge.send,
    )
    measurement_coordinator = MeasurementCoordinator(
        AtomicTextPreferencesAdapter(), bridge.send,
    )
    moon_surface_assets = ManagedMoonSurfaceAssets()
    solar_system_assets = ManagedSolarSystemAssets()
    resource_catalog = LayerDatabase()
    resource_repo = ResourceInstallationRepository()
    resource_repo.discover_existing_resources()
    galactic_assets = ManagedGalacticAssets(resource_repo)

    def on_resource_snapshot(snapshot: DownloadJobSnapshot) -> None:
        if snapshot.resource_id in {"sky.stars.simbad", "sky.stars.full"} and snapshot.state in {
            ResourceInstallState.READY, ResourceInstallState.NOT_INSTALLED,
        }:
            asyncio.create_task(star_coordinator.refresh_catalog(), name="activate-star-catalog")
        if snapshot.resource_id == IAU_STAR_NAMES and snapshot.state in {
            ResourceInstallState.READY, ResourceInstallState.NOT_INSTALLED,
        }:
            search_coordinator.invalidate_index()
        if (
            snapshot.resource_id == VIIRS_RESOURCE_ID
            and snapshot.variant_id == VIIRS_VARIANT_ID
            and snapshot.state in {
                ResourceInstallState.PROCESSING, ResourceInstallState.READY,
                ResourceInstallState.ERROR, ResourceInstallState.NOT_INSTALLED,
            }
        ):
            request_light_pollution()

    download_manager = DownloadJobManager(
        resource_catalog,
        resource_repo,
        bridge,
        post_processors={
            ResourceId("sky.planck_dust"): PlanckDustAdapter(),
            ResourceId("sky.milky_way.diffuse"): DiffuseSkyPostProcessor(),
            ResourceId("sky.ngc"): NgcCatalogPostProcessor(),
            IAU_STAR_NAMES: IauStarNamesPostProcessor(),
            ResourceId("earth.light_pollution.dvnl"): ViirsDerivativesPostProcessor(),
        },
        on_installation_changed=on_resource_snapshot,
    )
    server = TerraLabServer(
        dist_dir,
        bridge,
        moon_surface_assets,
        solar_system_assets,
        galactic_assets,
    )

    from terralab3d.application.deep_sky_coordinator import DeepSkyCoordinator
    deep_sky_adapter = NgcCatalogAdapter(resource_repo)
    deep_sky_coordinator = DeepSkyCoordinator(deep_sky_adapter)
    deep_sky_coordinator.set_publishers(bridge.send_binary_resource)

    loop = asyncio.get_running_loop()
    shutdown_requested = asyncio.Event()

    # Registrar manegadors de missatges del pont
    bridge.on("camera_changed", _on_camera_changed)
    bridge.on("viewport_resized", _on_viewport_resized)
    bridge.on("bridge_error", _on_bridge_error)
    bridge.on("frontend_performance_metrics", _on_frontend_performance_metrics)

    # ── 2.5. Gestor Unificat de Recursos ──────────────────────────────
    async def _handle_request_catalog_snapshot(data: dict[str, Any]) -> None:
        if data.get("refreshLocal") is True:
            await asyncio.to_thread(resource_repo.discover_existing_resources)
            await star_coordinator.refresh_catalog()
        payload = {
            "descriptors": resource_catalog.public_snapshot(),
            "installedStates": resource_repo.snapshot(),
        }
        await bridge.send_resource_catalog_snapshot(payload)

    def _handle_request_resource_download(data: dict[str, Any]) -> None:
        resource_id = data.get("resourceId")
        variant_id = data.get("variantId")
        if resource_id and variant_id:
            download_manager.start_download(ResourceId(resource_id), VariantId(variant_id), data.get("magnitudeLimit"))

    def _handle_import_local_resource(data: dict[str, Any]) -> None:
        resource_id = data.get("resourceId")
        variant_id = data.get("variantId")
        source_path = data.get("sourcePath")
        if isinstance(resource_id, str) and isinstance(variant_id, str) and isinstance(source_path, str) and source_path.strip():
            download_manager.start_import(ResourceId(resource_id), VariantId(variant_id), Path(source_path.strip()))

    def _handle_pause_download(data: dict[str, Any]) -> None:
        resource_id = data.get("resourceId")
        variant_id = data.get("variantId")
        if resource_id and variant_id:
            download_manager.pause_download(ResourceId(resource_id), VariantId(variant_id))

    def _handle_cancel_download(data: dict[str, Any]) -> None:
        resource_id = data.get("resourceId")
        variant_id = data.get("variantId")
        if resource_id and variant_id:
            download_manager.cancel_download(ResourceId(resource_id), VariantId(variant_id))

    def _handle_delete_resource(data: dict[str, Any]) -> None:
        resource_id = data.get("resourceId")
        variant_id = data.get("variantId")
        if resource_id and variant_id:
            download_manager.delete_resource(ResourceId(resource_id), VariantId(variant_id))

    bridge.on("request_catalog_snapshot", _handle_request_catalog_snapshot)
    bridge.on("request_resource_download", _handle_request_resource_download)
    bridge.on("import_local_resource", _handle_import_local_resource)
    bridge.on("pause_download", _handle_pause_download)
    bridge.on("cancel_download", _handle_cancel_download)
    bridge.on("delete_resource", _handle_delete_resource)

    # ── 3. Lògica d'Ubicació (Fase 2) ─────────────────────────────────
    from terralab3d.domain.observer.models import GeoLocation, ObserverProfile
    from terralab3d.domain.identifiers import ObserverId
    from terralab3d.domain.horizon.models import (
        EARTH_RADIUS_M,
        OBSERVER_EYE_HEIGHT_M,
        HorizonProfileSettings,
        HorizonRangeMode,
        HorizonRequest,
    )
    from terralab3d.domain.horizon.calculations import geometric_horizon_elevation_deg, resolve_visible_radius_m
    from terralab3d.application.elevation_coordinator import ElevationCoordinator
    from terralab3d.application.flight_terrain_refresh import (
        decide_flight_profile_refresh,
    )
    from terralab3d.application.horizon_coordinator import HorizonCoordinator
    from terralab3d.application.terrain_mesh_builder import TerrainMeshBuilder
    from terralab3d.infrastructure.adapters.dem import (
        PyprojAeqdProjector,
        RasterioElevationAdapter,
    )
    from terralab3d.infrastructure.adapters.dem.adapter import DemSamplingCancelled

    current_observer = ObserverProfile(
        observer_id=ObserverId("default"),
        location=GeoLocation(latitude_deg=41.21240330896238, longitude_deg=0.8072721734579367),
        height_offset_m=0.0
    )
    observer_generation = 1
    elevation_source = "no disponible — horitzó pla fallback"
    elevation_adapter = RasterioElevationAdapter.from_configured_library()
    elevation_coordinator = ElevationCoordinator(elevation_adapter)
    horizon_settings = HorizonProfileSettings()
    horizon_enabled = True
    horizon_request_generation = 0
    horizon_settings_generation = 1
    elevation_task: asyncio.Task[None] | None = None
    terrain_horizon_view: ObserverProfile | None = None
    navigation_hud_view: ObserverProfile | None = None
    navigation_location: GeoLocation | None = None
    terrain_horizon_generation = observer_generation
    camera_horizon_projector = PyprojAeqdProjector()
    # Global ENU origin of the wide resident mesh. Flight moves the camera in
    # this world; it does not silently redefine the terrain coordinate frame.
    terrain_world_observer = current_observer

    def observer_distance_m(first: ObserverProfile, second: ObserverProfile) -> float:
        latitude_delta_m = (first.location.latitude_deg - second.location.latitude_deg) * 111_320.0
        longitude_delta_m = (
            (first.location.longitude_deg - second.location.longitude_deg)
            * 111_320.0
            * math.cos(math.radians(first.location.latitude_deg))
        )
        return math.hypot(latitude_delta_m, longitude_delta_m)

    async def publish_horizon_profile(metadata: dict[str, object], payload: bytes) -> int:
        if metadata.get("role") == "terrain_mesh" and metadata.get("cleared"):
            metadata = {**metadata, "observerGeneration": observer_generation}
        await bridge.send_binary_resource(
            str(metadata["resourceId"]),
            str(metadata["version"]),
            metadata,
            payload,
        )
        return len(payload)

    horizon_coordinator = HorizonCoordinator(
        elevation_adapter,
        PyprojAeqdProjector(),
        publish_horizon_profile,
        bridge.send_horizon_status,
    )

    from terralab3d.infrastructure.adapters.surface.adapter import ConfiguredSurfaceSampler
    from terralab3d.infrastructure.adapters.surface.land_cover_port import RasterioLandCoverPort
    from terralab3d.application.land_cover_coordinator import LandCoverCoordinator

    land_cover_sampler = ConfiguredSurfaceSampler()
    land_cover_port = RasterioLandCoverPort(land_cover_sampler)
    land_cover_coordinator = LandCoverCoordinator(land_cover_port)

    async def _publish_land_cover_tile(tile) -> None:
        log.info("MGP: __main__._publish_land_cover_tile [INICI]")
        metadata = {
            "role": "land_cover_tile",
            "resourceId": tile.resource_id,
            "version": tile.provenance.version,
            "bounds": [tile.min_x, tile.min_y, tile.max_x, tile.max_y],
            "width": tile.width,
            "height": tile.height,
            "resolution": tile.resolution,
            "sourceId": tile.provenance.source_id,
            "legendId": tile.legend_id,
            "nodataValue": 0,
            "dtype": "uint16",
            "validPixels": tile.valid_pixels,
        }
        await bridge.send_binary_resource(tile.resource_id, str(tile.provenance.version), metadata, tile.class_buffer)
        log.info("MGP: __main__._publish_land_cover_tile [FI]")

    async def _publish_land_cover_legend(legend) -> None:
        log.info("MGP: __main__._publish_land_cover_legend [INICI]")
        await bridge.send({
            "type": "land_cover_legend",
            "legendId": legend.legend_id,
            "entries": [
                {"classId": entry.class_id, "label": entry.name, "colorRgba": entry.color_rgba}
                for entry in legend.entries
            ],
        })
        log.info("MGP: __main__._publish_land_cover_legend [FI]")

    async def _publish_land_cover_status(status) -> None:
        log.info("MGP: __main__._publish_land_cover_status [INICI]")
        status["type"] = "surface_progress"
        await bridge.send(status)
        log.info("MGP: __main__._publish_land_cover_status [FI]")

    def _sync_publish_land_cover_tile(tile) -> None:
        if not bridge.shutdown_event.is_set():
            asyncio.run_coroutine_threadsafe(_publish_land_cover_tile(tile), loop)

    def _sync_publish_land_cover_legend(legend) -> None:
        if not bridge.shutdown_event.is_set():
            asyncio.run_coroutine_threadsafe(_publish_land_cover_legend(legend), loop)

    def _sync_publish_land_cover_status(status) -> None:
        if not bridge.shutdown_event.is_set():
            asyncio.run_coroutine_threadsafe(_publish_land_cover_status(status), loop)

    land_cover_coordinator.set_callbacks(
        progress_callback=_sync_publish_land_cover_status,
        tile_callback=_sync_publish_land_cover_tile,
        legend_callback=_sync_publish_land_cover_legend,
    )

    current_surface_mode = "terrain-fallback"

    async def _handle_set_surface_mode(data: dict[str, Any]) -> None:
        log.info("MGP: __main__._handle_set_surface_mode [INICI]")
        nonlocal current_surface_mode
        mode = data.get("mode", "terrain-fallback")
        current_surface_mode = mode
        if mode == "terrain-fallback":
            land_cover_coordinator.cancel()
            await bridge.send({"type": "surface_progress", "cleared": True})
        elif mode == "categorical":
            aeqd_crs = (
                f"+proj=aeqd +lat_0={terrain_world_observer.location.latitude_deg} "
                f"+lon_0={terrain_world_observer.location.longitude_deg} "
                f"+x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
            )
            land_cover_coordinator.request_coverage(
                center_x=navigation_pose_east_m,
                center_y=navigation_pose_north_m,
                radius_m=resolve_visible_radius_m(horizon_settings, current_observer.effective_height_m),
                resolution_m=10.0,
                crs=aeqd_crs,
                mode="categorical",
            )
        log.info("MGP: __main__._handle_set_surface_mode [FI]")
            
    bridge.on("set_surface_mode", _handle_set_surface_mode)

    # ── 2.8. Llums nocturns procedimentals terrestres (Pas 7.3) ────────
    from terralab3d.infrastructure.adapters.light_pollution import RasterGroundEmissionField
    from terralab3d.application.ground_lights_coordinator import GroundLightsCoordinator
    from terralab3d.application.skyglow_coordinator import SkyglowCoordinator

    ground_emission_field = None
    ground_lights_coordinator = None
    skyglow_coordinator = None
    try:
        ground_emission_field = RasterGroundEmissionField.from_configured_library(
            elevation_port=elevation_adapter
        )
        ground_lights_coordinator = GroundLightsCoordinator(ground_emission_field, bridge.send)
        skyglow_coordinator = SkyglowCoordinator(
            ground_emission_field,
            elevation_port=elevation_adapter,
            binary_publisher=bridge.send_binary_resource,
            json_publisher=bridge.send,
        )
        log.info("Camp emissiu VIIRS carregat amb èxit per a llums nocturns i skyglow (Pas 7.1/7.3)")
    except Exception as exc:
        log.warning("Camp emissiu VIIRS no disponible per a llums nocturns/skyglow: %s", exc)

    async def _handle_request_ground_lights(data: dict[str, Any]) -> None:
        if ground_lights_coordinator is None:
            return
        lat = float(data.get("lat", current_observer.location.latitude_deg))
        lon = float(data.get("lon", current_observer.location.longitude_deg))
        radius_m = float(data.get("radiusM", 18_000.0))
        factor = int(data.get("factor", 1))
        await ground_lights_coordinator.publish_for_location(lat, lon, radius_m=radius_m, factor=factor)

    async def _handle_set_ground_lights_config(data: dict[str, Any]) -> None:
        if ground_lights_coordinator is None:
            return
        
        is_diagnostic = bool(data.get("diagnosticOnly", ground_lights_coordinator.diagnostic_only))
        wants_enabled = bool(data.get("enabled", ground_lights_coordinator.enabled))
        
        if wants_enabled and not is_diagnostic:
            log.warning("Intent d'activar llums terrestres ordinàries rebutjat (funcionalitat suspesa).")
            ground_lights_coordinator.enabled = False
        else:
            if "enabled" in data:
                ground_lights_coordinator.enabled = wants_enabled
                
        if "diagnosticOnly" in data:
            ground_lights_coordinator.diagnostic_only = bool(data["diagnosticOnly"])

    async def _handle_request_skyglow_snapshot(data: dict[str, Any]) -> None:
        if skyglow_coordinator is None:
            return
        lat = float(data.get("lat", current_observer.location.latitude_deg))
        lon = float(data.get("lon", current_observer.location.longitude_deg))
        # Ens assegurem que enviem l'elevació absoluta de l'ull
        z_abs = float(data.get("elevationM", current_observer.effective_height_m + OBSERVER_EYE_HEIGHT_M if current_observer.location.elevation_m is not None else 0.0))
        await skyglow_coordinator.request_for_observer(lat, lon, z_abs)

    bridge.on("request_ground_lights", _handle_request_ground_lights)
    bridge.on("set_ground_lights_config", _handle_set_ground_lights_config)
    bridge.on("request_skyglow_snapshot", _handle_request_skyglow_snapshot)

    from terralab3d.application.terrain_tiles import TerrainTileStream

    terrain_tiles = TerrainTileStream(
        TerrainMeshBuilder(elevation_adapter, camera_horizon_projector),
        bridge.send_binary_resource, bridge.send,
    )
    terrain_surface_center: tuple[float, float] | None = None
    navigation_fov_deg = 60.0
    navigation_landing_requested = False
    navigation_pose_east_m = 0.0
    navigation_pose_north_m = 0.0
    navigation_velocity_east_mps = 0.0
    navigation_velocity_north_mps = 0.0
    navigation_speed_mps = 0.0
    navigation_horizon_task: asyncio.Task[None] | None = None
    navigation_dem_task: asyncio.Task[None] | None = None
    last_navigation_dem: ObserverProfile | None = None

    def has_resident_terrain() -> bool:
        return bool(terrain_tiles.layout and terrain_tiles.layout["keys"]) or horizon_coordinator.has_active_terrain

    def new_horizon_request(
        *,
        force_recalculate: bool = False,
        build_terrain_mesh: bool = True,
        observer: ObserverProfile | None = None,
    ) -> HorizonRequest:
        nonlocal horizon_request_generation
        horizon_request_generation += 1
        profile_observer = (
            observer
            or (
                terrain_world_observer
                if build_terrain_mesh
                else terrain_horizon_view or navigation_hud_view or current_observer
            )
        )
        profile_generation = (
            observer_generation
            if build_terrain_mesh
            else terrain_horizon_generation
            if terrain_horizon_view is not None
            else observer_generation
        )
        return HorizonRequest(
            request_id=f"horizon-{horizon_request_generation}-{uuid.uuid4().hex[:8]}",
            generation=horizon_request_generation,
            observer_generation=profile_generation,
            settings_generation=horizon_settings_generation,
            latitude_deg=profile_observer.location.latitude_deg,
            longitude_deg=profile_observer.location.longitude_deg,
            terrain_elevation_m=profile_observer.location.elevation_m,
            height_offset_m=profile_observer.height_offset_m,
            settings=horizon_settings,
            force_recalculate=force_recalculate,
            build_terrain_mesh=build_terrain_mesh,
        )

    def cancel_visual_stream(*, reset_center: bool) -> None:
        nonlocal terrain_surface_center
        terrain_tiles.stop(reset=reset_center)
        land_cover_coordinator.cancel()
        if reset_center:
            terrain_surface_center = None

    async def request_visual_stream_chunk(
        east_m: float, north_m: float, observer: ObserverProfile, *, force: bool = False,
    ) -> None:
        nonlocal terrain_surface_center
        if not horizon_enabled:
            return
        eye = observer.effective_height_m + OBSERVER_EYE_HEIGHT_M
        ground = observer.location.elevation_m
        if ground is None:
            reference = last_navigation_dem or terrain_world_observer
            ground = reference.location.elevation_m
        clearance = 0.0 if navigation_landing_requested else max(0.0, eye - (ground or 0.0))
        radius = resolve_visible_radius_m(horizon_settings, eye)
        request = HorizonRequest(
            request_id="terrain-tiles",
            generation=0,
            observer_generation=observer_generation,
            settings_generation=horizon_settings_generation,
            latitude_deg=terrain_world_observer.location.latitude_deg,
            longitude_deg=terrain_world_observer.location.longitude_deg,
            terrain_elevation_m=terrain_world_observer.location.elevation_m,
            height_offset_m=terrain_world_observer.height_offset_m,
            settings=horizon_settings,
            build_terrain_mesh=True,
        )
        terrain_tiles.update(request, east_m, north_m, clearance, radius, navigation_fov_deg)
        if current_surface_mode == "categorical" and (
            force or terrain_surface_center is None
            or math.hypot(east_m - terrain_surface_center[0], north_m - terrain_surface_center[1]) >= 4_000.0
        ):
            terrain_surface_center = east_m, north_m
            aeqd_crs = (
                f"+proj=aeqd +lat_0={request.latitude_deg} +lon_0={request.longitude_deg} "
                f"+x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
            )
            land_cover_coordinator.request_coverage(
                center_x=east_m, center_y=north_m, radius_m=radius, resolution_m=10.0,
                crs=aeqd_crs, mode="categorical",
            )

    async def broadcast_location(
        observer: ObserverProfile | None = None,
        *,
        source: str | None = None,
        navigation: bool = False,
    ) -> None:
        visible_observer = observer or current_observer
        await bridge.send_observer_location_changed(
            lat=visible_observer.location.latitude_deg,
            lon=visible_observer.location.longitude_deg,
            elevation=visible_observer.location.elevation_m,
            effective_height=(
                visible_observer.effective_height_m + OBSERVER_EYE_HEIGHT_M
                if visible_observer.location.elevation_m is not None
                else None
            ),
            source=source or elevation_source,
            height_offset=visible_observer.height_offset_m,
            navigation=navigation,
            geometric_horizon_deg=geometric_horizon(
                visible_observer.effective_height_m + OBSERVER_EYE_HEIGHT_M,
            ),
        )

    def horizon_earth_radius_m() -> float:
        return EARTH_RADIUS_M * (
            horizon_settings.effective_earth_radius_factor
            if horizon_settings.atmospheric_refraction_enabled else 1.0
        )

    def geometric_horizon(eye_height_m: float) -> float:
        return geometric_horizon_elevation_deg(eye_height_m, horizon_earth_radius_m())

    async def resolve_current_elevation(expected: ObserverProfile) -> None:
        nonlocal current_observer, observer_generation, elevation_source
        nonlocal terrain_horizon_view, navigation_hud_view, terrain_horizon_generation
        nonlocal terrain_world_observer
        result = await elevation_coordinator.resolve(expected.location)
        if result is None or current_observer != expected:
            return
        sample = result.sample
        if not sample.available:
            elevation_source = "DEM no disponible"
            await broadcast_location()
            if current_observer != expected:
                return
            request = new_horizon_request(build_terrain_mesh=False)
            await bridge.send_horizon_status({
                "type": "horizon_status", "phase": "fallback", "progress": None,
                "generation": request.generation, "observerGeneration": request.observer_generation,
                "settingsGeneration": request.settings_generation,
            })
            await request_visual_stream_chunk(0.0, 0.0, expected, force=True)
            return
        current_observer = ObserverProfile(
            observer_id=expected.observer_id,
            location=GeoLocation(
                expected.location.latitude_deg,
                expected.location.longitude_deg,
                sample.elevation_m,
            ),
            height_offset_m=expected.height_offset_m,
        )
        elevation_source = sample.source_id or "DEM"
        observer_generation += 1
        # This is the profile/mesh anchor. Camera motion updates HUD state, but
        # must never turn a stopped walking observer into a terrain request.
        terrain_world_observer = current_observer
        terrain_horizon_view = current_observer
        navigation_hud_view = None
        terrain_horizon_generation = observer_generation
        await horizon_coordinator.activate_observer_fallback(new_horizon_request())
        await broadcast_location()
        if horizon_enabled:
            await request_visual_stream_chunk(0.0, 0.0, current_observer, force=True)
            # La malla inicial té prioritat d'E/S sobre els milions de punts del perfil fi.
            mesh_task = terrain_tiles.task
            initial_profile = new_horizon_request(build_terrain_mesh=False)
            if mesh_task is not None:
                await asyncio.shield(mesh_task)
            if horizon_enabled and initial_profile.generation == horizon_request_generation:
                horizon_coordinator.request(initial_profile)
        await broadcast_time(force_celestial_transform=True)
        log.debug(
            "MGP: [__main__.py] [resolve_current_elevation] "
            "[Elevació DEM real elevation_m=%.2f source=%s observer_generation=%d duration_ms=%.2f]",
            sample.elevation_m,
            elevation_source,
            observer_generation,
            result.duration_ms,
        )
        # Pas 7.3 suspès (2026-09-22): la publicació automàtica de llums terrestres
        # procedimentals queda desactivada fins a disposar de vectorització geogràfica.
        # El camp B i el skyglow coordinator (7.1-C) continuen operatius.
        # if ground_lights_coordinator is not None:
        #     asyncio.create_task(
        #         ground_lights_coordinator.publish_for_location(
        #             current_observer.location.latitude_deg,
        #             current_observer.location.longitude_deg,
        #             radius_m=25_000.0,
        #             factor=1,
        #         )
        #     )

    async def _handle_set_location(data: dict[str, Any]) -> None:
        nonlocal current_observer, observer_generation, elevation_source, elevation_task
        nonlocal terrain_horizon_view, navigation_hud_view, terrain_horizon_generation, terrain_world_observer
        nonlocal navigation_horizon_task, navigation_dem_task, last_navigation_dem
        nonlocal navigation_location
        nonlocal navigation_pose_east_m, navigation_pose_north_m, navigation_speed_mps
        nonlocal navigation_landing_requested
        nonlocal navigation_velocity_east_mps, navigation_velocity_north_mps
        try:
            lat = float(data.get("lat", 0.0))
            lon = float(data.get("lon", 0.0))
            height = float(data.get("extraHeight", 0.0))
            if not math.isfinite(height):
                raise ValueError("L'alçada addicional ha de ser un nombre finit")

            loc = GeoLocation(latitude_deg=lat, longitude_deg=lon)
            current_observer = ObserverProfile(
                observer_id=current_observer.observer_id,
                location=loc,
                height_offset_m=height
            )
            observer_generation += 1
            terrain_world_observer = current_observer
            terrain_horizon_view = None
            navigation_hud_view = None
            navigation_location = None
            last_navigation_dem = None
            navigation_pose_east_m = navigation_pose_north_m = navigation_speed_mps = 0.0
            navigation_landing_requested = False
            navigation_velocity_east_mps = navigation_velocity_north_mps = 0.0
            request_light_pollution(loc)
            terrain_horizon_generation = observer_generation
            elevation_source = "consultant DEM…"
            elevation_coordinator.cancel()
            horizon_coordinator.cancel()
            if navigation_horizon_task is not None:
                navigation_horizon_task.cancel()
                navigation_horizon_task = None
            if navigation_dem_task is not None:
                navigation_dem_task.cancel()
                navigation_dem_task = None
            cancel_visual_stream(reset_center=True)
            await horizon_coordinator.activate_observer_fallback(new_horizon_request())
            await broadcast_location()
            await broadcast_time()
            elevation_task = asyncio.create_task(
                resolve_current_elevation(current_observer),
                name="bare-elevation-latest-wins",
            )
            log.debug(
                "Ubicació de l'observador actualitzada a: %.4f, %.4f (alt: %.1f)",
                current_observer.location.latitude_deg,
                current_observer.location.longitude_deg,
                height,
            )
        except Exception as e:
            await bridge.send_location_error(str(e))
            log.warning("Error a l'actualitzar la ubicació: %s", e)

    async def request_horizon_for_live_observer(*, force_recalculate: bool) -> None:
        """Capture one immutable live centre for the next scientific sweep."""

        nonlocal terrain_horizon_view, terrain_horizon_generation
        live_observer = navigation_hud_view or terrain_horizon_view or current_observer
        if live_observer.location.elevation_m is not None:
            terrain_horizon_view = live_observer
            terrain_horizon_generation += 1
            horizon_coordinator.request(new_horizon_request(
                force_recalculate=force_recalculate,
                build_terrain_mesh=False,
                observer=live_observer,
            ))
        await request_visual_stream_chunk(
            navigation_pose_east_m, navigation_pose_north_m, live_observer, force=True,
        )

    # ── 3.1. Lògica d'Estrelles (Fase 5 i Pas 6) ─────────────────────
    async def _handle_set_horizon_settings(data: dict[str, Any]) -> None:
        nonlocal horizon_settings, horizon_settings_generation, horizon_enabled
        try:
            horizon_enabled = bool(data.get("enabled", horizon_enabled))
            horizon_settings = HorizonProfileSettings(
                range_mode=HorizonRangeMode(str(data.get("rangeMode", horizon_settings.range_mode.value))),
                visible_radius_km=float(data.get("visibleRadiusKm", horizon_settings.visible_radius_km)),
                angular_step_deg=float(data.get("angularStepDeg", horizon_settings.angular_step_deg)),
                atmospheric_refraction_enabled=bool(
                    data.get("atmosphericRefractionEnabled", horizon_settings.atmospheric_refraction_enabled)
                ),
                effective_earth_radius_factor=float(
                    data.get("effectiveEarthRadiusFactor", horizon_settings.effective_earth_radius_factor)
                ),
                max_samples_per_ray=int(data.get("maxSamplesPerRay", horizon_settings.max_samples_per_ray)),
                memory_budget_bytes=int(data.get("memoryBudgetBytes", horizon_settings.memory_budget_bytes)),
            ).validated()
            horizon_settings_generation += 1
            await broadcast_location(navigation_hud_view, navigation=navigation_hud_view is not None)
            live_observer = navigation_hud_view or current_observer
            if horizon_enabled and (has_resident_terrain() or live_observer.location.elevation_m is not None):
                await request_horizon_for_live_observer(force_recalculate=False)
            else:
                cancel_visual_stream(reset_center=True)
                horizon_coordinator.cancel()
                await horizon_coordinator.activate_observer_fallback(new_horizon_request())
        except (TypeError, ValueError) as exc:
            await bridge.send_horizon_status({
                "type": "horizon_status",
                "phase": "error",
                "message": str(exc),
                "generation": horizon_request_generation,
                "observerGeneration": observer_generation,
                "settingsGeneration": horizon_settings_generation,
                "progress": None,
            })

    async def _handle_recalculate_horizon(data: dict[str, Any]) -> None:
        live_observer = navigation_hud_view or current_observer
        if horizon_enabled and (has_resident_terrain() or live_observer.location.elevation_m is not None):
            await request_horizon_for_live_observer(force_recalculate=True)
        else:
            await horizon_coordinator.activate_observer_fallback(new_horizon_request())

    async def _handle_cancel_horizon(data: dict[str, Any]) -> None:
        nonlocal navigation_horizon_task
        status = terrain_tiles.status
        cancel_visual_stream(reset_center=False)
        if status and status["phase"] == "loading":
            terrain_tiles.status = {**status, "phase": "cancelled", "progress": None}
            await bridge.send(terrain_tiles.status)
        if navigation_horizon_task is not None:
            navigation_horizon_task.cancel()
            navigation_horizon_task = None
        horizon_coordinator.cancel()

    async def _handle_camera_pose_changed(data: dict[str, Any]) -> None:
        """Refresh observer-centred visibility after meaningful navigation.

        The navigation camera remains local to the already uploaded world mesh.
        Movement nevertheless changes the eye point used by the horizon and
        celestial visibility calculations. New configured-radius chunks are
        added predictively; the last position still gets a detailed profile.
        """

        nonlocal navigation_hud_view
        nonlocal navigation_pose_east_m, navigation_pose_north_m
        nonlocal navigation_velocity_east_mps, navigation_velocity_north_mps
        nonlocal navigation_speed_mps, navigation_fov_deg, navigation_landing_requested
        nonlocal navigation_location, navigation_dem_task
        anchor_generation = observer_generation
        try:
            east_m = float(data.get("positionEastM", 0.0))
            north_m = float(data.get("positionNorthM", 0.0))
            up_m = float(data.get("positionUpM", 0.0))
            requested_speed_mps = max(0.0, float(data.get("speedMps", 0.0)))
            fov_deg = float(data.get("fovDeg", 60.0))
            velocity_east_mps = float(data.get("velocityEastMps", 0.0))
            velocity_north_mps = float(data.get("velocityNorthMps", 0.0))
        except (TypeError, ValueError):
            return
        if not all(math.isfinite(value) for value in (
            east_m, north_m, up_m, requested_speed_mps,
            velocity_east_mps, velocity_north_mps, fov_deg,
        )):
            return
        navigation_pose_east_m = east_m
        navigation_pose_north_m = north_m
        navigation_velocity_east_mps = velocity_east_mps
        navigation_velocity_north_mps = velocity_north_mps
        navigation_speed_mps = requested_speed_mps
        navigation_fov_deg = fov_deg
        navigation_landing_requested = data.get("landingRequested") is True
        horizontal_m = math.hypot(east_m, north_m)
        base_ground_m = float(current_observer.location.elevation_m or 0.0)
        azimuth_deg = math.degrees(math.atan2(east_m, north_m)) % 360.0
        latitude, longitude = camera_horizon_projector.project(
            current_observer.location.latitude_deg,
            current_observer.location.longitude_deg,
            azimuth_deg,
            horizontal_m,
        )
        flight_location = GeoLocation(float(latitude), float(longitude))
        navigation_location = flight_location
        radius_m = horizon_earth_radius_m()
        theta = min(horizontal_m / radius_m, math.pi * 0.49)
        eye_height_m = (radius_m + base_ground_m + up_m) / math.cos(theta) - radius_m
        provisional_view = ObserverProfile(
            current_observer.observer_id, flight_location, eye_height_m - OBSERVER_EYE_HEIGHT_M,
        )
        navigation_hud_view = provisional_view
        request_light_pollution(flight_location, navigation=True)
        # GPS position is cheap to derive from the local ENU pose. Publish it
        # immediately; the slower DEM elevation lookup below must not freeze
        # the observer coordinates shown in the HUD.
        await bridge.send_navigation_coordinates_changed(
            flight_location.latitude_deg,
            flight_location.longitude_deg,
            eye_height_m,
            geometric_horizon(eye_height_m),
        )
        if anchor_generation != observer_generation:
            return
        if navigation_dem_task is None or navigation_dem_task.done():
            navigation_dem_task = asyncio.create_task(update_navigation_dem(anchor_generation))
        if horizon_enabled and (terrain_tiles.request is not None or terrain_world_observer.location.elevation_m is not None):
            await request_visual_stream_chunk(east_m, north_m, provisional_view)

    async def update_navigation_dem(anchor_generation: int) -> None:
        nonlocal navigation_hud_view, last_navigation_dem, navigation_horizon_task
        while anchor_generation == observer_generation and navigation_hud_view is not None:
            sampled_view = navigation_hud_view
            sample = await asyncio.to_thread(elevation_adapter.elevation, sampled_view.location)
            latest = navigation_hud_view
            if anchor_generation != observer_generation or latest is None:
                return
            if observer_distance_m(sampled_view, latest) > 5.0:
                continue
            ground_m = sample.elevation_m if sample.available else None
            next_view = ObserverProfile(
                latest.observer_id,
                GeoLocation(latest.location.latitude_deg, latest.location.longitude_deg, ground_m),
                latest.effective_height_m - (ground_m or 0.0),
            )
            navigation_hud_view = next_view
            previous = last_navigation_dem
            if (previous is None or observer_distance_m(next_view, previous) >= 10.0
                    or abs(next_view.effective_height_m - previous.effective_height_m) >= 2.0
                    or (previous.location.elevation_m is None) != (ground_m is None)):
                last_navigation_dem = next_view
                await broadcast_location(
                    next_view, source=sample.source_id or "DEM no disponible", navigation=True,
                )
                if anchor_generation != observer_generation:
                    return
            if ground_m is not None and (navigation_horizon_task is None or navigation_horizon_task.done()):
                navigation_horizon_task = asyncio.create_task(refresh_navigation_horizon(anchor_generation))
            if horizon_enabled and ground_m is not None:
                await request_visual_stream_chunk(
                    navigation_pose_east_m, navigation_pose_north_m, next_view,
                )
            if navigation_hud_view is next_view:
                return

    async def refresh_navigation_horizon(anchor_generation: int) -> None:
        nonlocal terrain_horizon_view, terrain_horizon_generation
        while horizon_enabled and anchor_generation == observer_generation:
            await horizon_coordinator.wait_idle()
            if anchor_generation != observer_generation or not horizon_enabled:
                return
            next_view = navigation_hud_view
            previous = terrain_horizon_view or current_observer
            if next_view is None or next_view.location.elevation_m is None:
                return
            await request_visual_stream_chunk(
                navigation_pose_east_m, navigation_pose_north_m, next_view,
            )
            metrics = horizon_coordinator.metrics()
            decision = decide_flight_profile_refresh(
                distance_since_profile_m=observer_distance_m(next_view, previous),
                eye_delta_m=abs(next_view.effective_height_m - previous.effective_height_m),
                speed_mps=navigation_speed_mps,
                measured_prepare_ms=max(float(metrics.get("horizonBakeP50Ms", 0.0)),
                                        float(metrics.get("terrainMeshBuildP50Ms", 0.0))),
            )
            if not decision.should_refresh:
                return
            terrain_horizon_view = next_view
            terrain_horizon_generation += 1
            horizon_coordinator.request(new_horizon_request(build_terrain_mesh=False))
            await broadcast_time(force_celestial_transform=True)

    bridge.on("set_horizon_settings", _handle_set_horizon_settings)
    bridge.on("recalculate_horizon", _handle_recalculate_horizon)
    bridge.on("cancel_horizon", _handle_cancel_horizon)
    bridge.on("camera_pose_changed", _handle_camera_pose_changed)

    from terralab3d.application.star_coordinator import StarCoordinator
    from terralab3d.application.star_pick_resolver import StarPickResolver
    from terralab3d.application.constellation_coordinator import ConstellationCoordinator
    from terralab3d.domain.constellations.calculations import ConstellationValidationError
    from terralab3d.domain.stars.star_pick_models import StarPickRequest
    from terralab3d.infrastructure.catalogs.constellations import PackagedConstellationCatalog
    
    star_pick_resolver = StarPickResolver()
    constellation_catalog = PackagedConstellationCatalog()
    constellation_coordinator = ConstellationCoordinator(
        AtomicTextPreferencesAdapter(),
        bridge.send,
        star_pick_resolver,
        constellation_catalog,
    )
    star_coordinator = StarCoordinator()
    async def _publish_star_catalog_status(status:dict[str,Any]) -> None:
        await bridge.send_star_catalog_status(status,deep_counts=star_coordinator.view_deep_counts)
    async def _handle_set_star_catalog_mode(data):
        await star_coordinator.set_catalog_mode(data.get("mode"))
    bridge.on("set_star_catalog_mode", _handle_set_star_catalog_mode)
    star_coordinator.set_pick_resolver(star_pick_resolver)
    star_coordinator.set_publishers(
        resource_publisher=bridge.send_binary_resource,
        status_publisher=_publish_star_catalog_status,
        transform_publisher=bridge.send_celestial_frame_transform,
    )
    deep_query_tasks: dict[str,asyncio.Task[None]] = {}

    async def _publish_view_depth(status:DeepCatalogStatus) -> None:
        payload=observation_coordinator.to_payload(replace(observation_coordinator.snapshot,deep_catalog=status))
        payload['viewId']=bridge.current_client_id
        await bridge.send_view(payload)

    async def _release_star_view(view_id:str) -> None:
        task=deep_query_tasks.pop(view_id,None)
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
        star_coordinator.release_view(view_id)

    bridge.on_disconnect(_release_star_view)

    async def _send_observation_error(data: dict[str, Any], exc: Exception) -> None:
        await bridge.send_view({
            "type": "observation_error",
            "requestedRevision": int(data.get("observationRevision", -1)),
            "field": getattr(exc, "field", None),
            "message": str(exc),
        })

    def _validate_observation_revision(data: dict[str, Any]) -> None:
        # La revisió rebuda és correlació del client, no autoritat d'escriptura.
        # El cel/atmosfera pot avançar la revisió mentre una ordre de UI viatja;
        # el bridge ja serialitza les ordres i el coordinador publica la revisió
        # monotònica real després d'aplicar-les.
        requested = int(data.get("observationRevision", -1))
        if requested < 0:
            raise OpticalValidationError("observationRevision", "revisió instrumental invàlida")

    async def _handle_set_observation_mode(data: dict[str, Any]) -> None:
        try:
            _validate_observation_revision(data)
            star_coordinator.cancel_deep_catalog(0)
            await observation_coordinator.set_mode(str(data.get("mode", "")))
        except (ValueError, OpticalValidationError) as exc:
            await _send_observation_error(data, exc)

    async def _handle_configure_camera(data: dict[str, Any]) -> None:
        try:
            _validate_observation_revision(data)
            star_coordinator.cancel_deep_catalog(0)
            await observation_coordinator.configure_camera(data)
        except (ValueError, KeyError, TypeError, OpticalValidationError) as exc:
            await _send_observation_error(data, exc)

    async def _handle_configure_telescope(data: dict[str, Any]) -> None:
        try:
            _validate_observation_revision(data)
            star_coordinator.cancel_deep_catalog(0)
            await observation_coordinator.configure_telescope(data)
        except (ValueError, KeyError, TypeError, OpticalValidationError) as exc:
            await _send_observation_error(data, exc)

    async def _handle_camera_profile(data: dict[str, Any]) -> None:
        try:
            _validate_observation_revision(data)
            star_coordinator.cancel_deep_catalog(0)
            action = str(data.get("action", ""))
            if action == "create":
                await observation_coordinator.create_profile(data)
            elif action == "update":
                await observation_coordinator.update_profile(str(data.get("profileId", "")), data)
            elif action == "delete":
                await observation_coordinator.delete_profile(str(data.get("profileId", "")))
            else:
                raise OpticalValidationError("action", "acció de perfil desconeguda")
        except (ValueError, KeyError, TypeError, OpticalValidationError) as exc:
            await _send_observation_error(data, exc)

    async def _handle_request_camera_depth(data: dict[str, Any]) -> None:
        view_id=bridge.current_client_id
        revision = int(data.get("deepQueryRevision", 0))
        requested_observation_revision = int(data.get("observationRevision", -1))
        authoritative = observation_coordinator.snapshot
        if (
            requested_observation_revision != observation_coordinator.observation_revision
            or authoritative.mode.value == "camera" and authoritative.photographic_preview is None
        ):
            return
        star_coordinator.cancel_deep_catalog(revision,view_id)
        deep_query_task=deep_query_tasks.get(view_id)
        if deep_query_task is not None and not deep_query_task.done():
            deep_query_task.cancel()

        async def execute() -> None:
            try:
                await _publish_view_depth(DeepCatalogStatus(
                    state="loading", deep_query_revision=revision,
                ))
                result = await star_coordinator.request_deep_catalog(
                    deep_query_revision=revision,
                    ra_deg=float(data["raDeg"]),
                    dec_deg=float(data["decDeg"]),
                    radius_deg=observation_coordinator.deep_query_radius(float(data["radiusDeg"])),
                    photometric_limit=min(star_coordinator.catalog_magnitude_limit,authoritative.query_magnitude_limit)
                        if authoritative.query_magnitude_limit is not None else star_coordinator.catalog_magnitude_limit,
                    view_id=view_id,
                )
                if result["state"] != "cancelled":
                    await _publish_view_depth(DeepCatalogStatus(
                        state=str(result["state"]),
                        deep_query_revision=revision,
                        selected_star_count=int(result["selectedStarCount"]),
                        truncated=bool(result["truncated"]),
                        message=result.get("message"),
                    ))
            except asyncio.CancelledError:
                return
            except (ValueError, KeyError, TypeError) as exc:
                await _send_observation_error(data, exc)

        deep_query_tasks[view_id] = asyncio.create_task(execute(), name=f"stars-deep-{view_id}-{revision}")

    async def _handle_cancel_camera_depth(data: dict[str, Any]) -> None:
        view_id=bridge.current_client_id
        revision = int(data.get("deepQueryRevision", 0))
        star_coordinator.cancel_deep_catalog(revision,view_id)
        deep_query_task=deep_query_tasks.pop(view_id,None)
        if deep_query_task is not None and not deep_query_task.done():
            deep_query_task.cancel()
        await _publish_view_depth(DeepCatalogStatus(
            state="idle", deep_query_revision=revision,
        ))

    bridge.on("set_observation_mode", _handle_set_observation_mode)
    bridge.on("configure_camera", _handle_configure_camera)
    bridge.on("configure_telescope", _handle_configure_telescope)
    bridge.on("camera_profile", _handle_camera_profile)
    bridge.on("request_camera_depth", _handle_request_camera_depth)
    bridge.on("cancel_camera_depth", _handle_cancel_camera_depth)

    async def _handle_measurement_command(data: dict[str, Any]) -> None:
        try:
            requested = int(data.get("measurementRevision", -1))
            expected = measurement_coordinator.revision + 1
            if requested != expected:
                raise MeasurementValidationError(
                    "measurementRevision",
                    f"revisió de mesures obsoleta: esperada {expected}, rebuda {requested}",
                )
            await measurement_coordinator.apply(data)
        except (ValueError, KeyError, TypeError, MeasurementValidationError) as exc:
            await bridge.send({
                "type": "measurement_error",
                "requestedRevision": int(data.get("measurementRevision", -1)),
                "field": getattr(exc, "field", None),
                "message": str(exc),
            })

    bridge.on("measurement_command", _handle_measurement_command)

    async def _handle_constellation_command(data: dict[str, Any]) -> None:
        try:
            await constellation_coordinator.apply(data)
        except (ValueError, KeyError, TypeError, ConstellationValidationError) as exc:
            await bridge.send({
                "type": "constellation_error",
                "requestId": str(data.get("requestId", "")),
                "requestedRevision": int(data.get("documentRevision", -1)),
                "authoritativeRevision": constellation_coordinator.revision,
                "field": getattr(exc, "field", None),
                "message": str(exc),
            })

    bridge.on("constellation_command", _handle_constellation_command)

    async def _handle_resolve_star_pick(data: dict[str, Any]) -> None:
        try:
            req = StarPickRequest(
                request_id=data["requestId"],
                generation=int(data["generation"]),
                resource_id=data["resourceId"],
                resource_version=data["resourceVersion"],
                catalog_index=int(data["catalogIndex"]),
                purpose=data["purpose"],
            )
            resp = star_pick_resolver.resolve(req)
            star_dict = resp.resolved.to_wire() if resp.resolved else None
            await bridge.send_star_pick_resolved(
                request_id=resp.request_id,
                generation=resp.generation,
                status=resp.status,
                star_data=star_dict,
            )
        except Exception as e:
            log.error("MGP: [__main__] [Error resolvent pick: %s]", e)

    async def _on_frontend_ready(data: dict[str, Any]) -> None:
        nonlocal elevation_task
        # Quan el frontend es connecta, enviem la ubicació inicial, iniciem estrelles, etc.
        if horizon_coordinator.active_profile is None:
            await horizon_coordinator.activate_observer_fallback(new_horizon_request())
        else:
            await horizon_coordinator.publish_active()
            await terrain_tiles.replay()
        await broadcast_location()
        # El servidor arrenca en ull nu; connectar una altra vista no ha de
        # modificar el mode compartit ni cancel·lar els cons que ja es veuen.
        await observation_coordinator.publish_current()
        await measurement_coordinator.publish_current()
        await constellation_coordinator.publish_current(include_catalog=True)
        await bridge.send_moon_surface_resource(moon_surface_assets.descriptor)
        await bridge.send_planet_texture_manifest(solar_system_assets.descriptor)
        await bridge.send_satellite_catalog_manifest(solar_system_assets.descriptor)
        
        catalog_payload = {
            "descriptors": resource_catalog.public_snapshot(),
            "installedStates": resource_repo.snapshot(),
        }
        await bridge.send_resource_catalog_snapshot(catalog_payload)
        
        try:
            await broadcast_time(force_celestial_transform=True)
        except RuntimeError:
            pass
        if current_observer.location.elevation_m is None and (
            elevation_task is None or elevation_task.done()
        ):
            elevation_task = asyncio.create_task(
                resolve_current_elevation(current_observer),
                name="bare-elevation-initial",
            )
        # Iniciar la càrrega d'estrelles o re-enviar les existents si ja estan carregades (re-connexió F5)
        if not star_coordinator._started:
            asyncio.create_task(star_coordinator.start())
        else:
            asyncio.create_task(star_coordinator.publish_current_state())

        asyncio.create_task(deep_sky_coordinator.publish_current_state())

        # Pas 7.3 suspès (2026-09-22): la publicació automàtica de llums terrestres
        # procedimentals queda desactivada fins a disposar de vectorització geogràfica.
        # if ground_lights_coordinator is not None:
        #     asyncio.create_task(
        #         ground_lights_coordinator.publish_for_location(
        #             current_observer.location.latitude_deg,
        #             current_observer.location.longitude_deg,
        #             radius_m=18_000.0,
        #             factor=1,
        #         )
        #     )

        if star_trails_session["sessionId"]:
            await broadcast_star_trails_snapshot()

    bridge.on("set_observer_location", _handle_set_location)
    bridge.on("frontend_ready", _on_frontend_ready)
    bridge.on("resolve_star_pick", _handle_resolve_star_pick)

    # ── 3.2. Lògica de Temps (Fase 3) i Cel (Fase 7) ─────────────────
    engine = AstronomicalEngine()
    sky_composer = SkyEnvironmentComposer()
    from terralab3d.application.light_pollution_coordinator import LightPollutionCoordinator
    from terralab3d.infrastructure.adapters.light_pollution.viirs_contrast import ViirsContrastEstimator

    async def publish_light_pollution(estimate: LightPollutionEstimate) -> None:
        sky_composer.set_automatic_estimate(estimate)
        await broadcast_sky_environment()

    light_pollution = LightPollutionCoordinator(
        ViirsContrastEstimator(resource_repo), publish_light_pollution,
    )
    last_light_pollution_position: GeoLocation | None = None

    def request_light_pollution(location: GeoLocation | None = None, *, navigation: bool = False) -> None:
        nonlocal last_light_pollution_position
        if sky_composer.light_pollution_enabled and sky_composer.light_pollution_mode == LightPollutionMode.AUTOMATIC:
            location = location or navigation_location or current_observer.location
            if navigation and last_light_pollution_position is not None:
                previous = last_light_pollution_position
                lat = (location.latitude_deg - previous.latitude_deg) * 111_320
                lon = ((location.longitude_deg - previous.longitude_deg + 180) % 360 - 180) * 111_320
                if math.hypot(lat, lon * math.cos(math.radians(location.latitude_deg))) < 400:
                    return
            last_light_pollution_position = location
            sky_composer.set_automatic_estimate(LightPollutionEstimate(cause="pending"))
            light_pollution.request(location.latitude_deg, location.longitude_deg)
        else:
            last_light_pollution_position = None
            light_pollution.cancel()
    lighting_composer = LightingEnvironmentComposer()
    sim_time_utc = datetime.now(timezone.utc)
    is_realtime = True
    is_time_playing = True
    time_rate = 1.0
    time_drag_active = False
    drag_revision = 0
    drag_final_time: datetime | None = None
    drag_final_deadline = 0.0
    temporal_generation = 0
    latest_solar_system: SolarSystemSnapshot | None = None
    latest_event = None
    event_service: AstronomicalEventService | None = None
    event_search_coordinator: EventSearchCoordinator | None = None
    trajectory_coordinator: ApparentTrajectoryCoordinator | None = None
    lunar_limb_provider: LroLolaLimbProfileProvider | None = None

    # Capacitat Star Trails (Traces Circumpolars)
    star_trails_session: dict[str, Any] = {
        "sessionId": "",
        "sessionVersion": 0,
        "state": "idle",
        "startUtcIso": "",
        "accumulatedExposureSeconds": 0.0,
        "durationSeconds": 86400.0,
        "sampleIntervalSeconds": 60.0,
        "magnitudeLimit": 6.0,
        "playbackRate": 1.0,
        "starCount": 0,
        "segmentCount": 0,
        "gpuBytes": 0,
    }

    async def broadcast_star_trails_snapshot() -> None:
        if not bridge.connected:
            return
        await bridge.send({
            "type": "star_trails_snapshot",
            "sessionId": star_trails_session["sessionId"],
            "sessionVersion": star_trails_session["sessionVersion"],
            "state": star_trails_session["state"],
            "startUtcIso": star_trails_session["startUtcIso"],
            "accumulatedExposureSeconds": star_trails_session["accumulatedExposureSeconds"],
            "durationSeconds": star_trails_session["durationSeconds"],
            "playbackRate": star_trails_session["playbackRate"],
            "magnitudeLimit": star_trails_session["magnitudeLimit"],
            "starCount": star_trails_session["starCount"],
            "segmentCount": star_trails_session["segmentCount"],
            "gpuBytes": star_trails_session["gpuBytes"],
        })
    
    # Pas 12: Cerca astronòmica
    async def publish_search(request_id, generation, status, results):
        for result in results:
            if result["kind"] == "star":
                star = star_coordinator.resolve_identity(result["targetRef"])
                if star:
                    result["star"] = star.to_wire()
        await bridge.send_astronomical_search_result(request_id, generation, status, results)

    search_coordinator = AstronomicalSearchCoordinator(publish_search)

    async def publish_solar_system(snapshot: SolarSystemSnapshot) -> int:
        """Publish one coherent science state to bodies, sky and local lighting."""
        nonlocal latest_solar_system, latest_event, drag_final_time
        if time_drag_active:
            return 0
        revision = drag_revision
        observer = snapshot.scientific_observer
        if event_service is not None and observer is not None:
            event = await asyncio.to_thread(
                event_service.snapshot,
                snapshot.timestamp_utc,
                observer,
                observer_generation=snapshot.observer_generation,
                source_solar_system_generation=snapshot.generation,
            )
        else:
            fallback_observer = observer or scientific_observer()
            event = AstronomicalEventCalculator().calculate(
                AstronomicalEventEphemeris(
                    timestamp_utc=snapshot.timestamp_utc,
                    observer_latitude_deg=fallback_observer.latitude_deg,
                    observer_longitude_deg=fallback_observer.longitude_deg,
                    observer_elevation_m=fallback_observer.elevation_m,
                    kernel_generation=snapshot.kernel_generation or "unavailable",
                    source="event geometry unavailable",
                    quality=GeometryQuality.UNAVAILABLE,
                    bodies=(),
                ),
                observer_generation=snapshot.observer_generation,
                source_solar_system_generation=snapshot.generation,
            )
        if time_drag_active or revision != drag_revision:
            return 0
        if drag_final_time is not None and snapshot.timestamp_utc != drag_final_time:
            return 0
        latest_solar_system = snapshot
        latest_event = event
        sky = sky_composer.compose(
            snapshot.sun,
            snapshot.generation,
            moon=snapshot.moon,
            lunar_transmission=event.lunar.mean_lunar_light_transmission,
            solar_disc_transmission=event.solar.solar_disc_transmission,
            sky_eclipse_dimming_factor=event.sky_eclipse_dimming_factor,
        )
        lighting = lighting_composer.compose(
            sky,
            snapshot,
            direct_solar_visibility_factor=event.solar.solar_disc_transmission,
            lunar_direct_visibility_factor=event.lunar.mean_lunar_light_transmission,
            generation=snapshot.generation,
        )
        lst = None
        transform = None
        scrub_final = drag_final_time == snapshot.timestamp_utc
        if scrub_final:
            drag_final_time = None
            final_observer = observer or scientific_observer()
            lst = engine.local_sidereal_angle_deg(snapshot.timestamp_utc, final_observer.longitude_deg)
            transform = star_coordinator.prepare_celestial_transform(
                final_observer.latitude_deg, lst, force_publish=True, transition_ms=0.0,
            )
        temporal_state = TemporalSceneState(
            generation_id=snapshot.generation,
            simulation_time=snapshot.timestamp_utc,
            observer_generation=snapshot.observer_generation,
            authority="authoritative",
            solar_system=snapshot,
            sky_environment=sky,
            lighting_environment=lighting,
            astronomical_event=event,
            sidereal_time_deg=lst,
            celestial_transform=transform,
            scrub_final=scrub_final,
        )
        byte_count = await bridge.send_temporal_scene_state(temporal_state)
        return byte_count

    if (
        solar_system_assets.kernel_manifest_path is not None
        and solar_system_assets.satellite_catalog is not None
    ):
        try:
            ephemeris_adapter = SpiceEphemerisAdapter(
                solar_system_assets.kernel_manifest_path,
                solar_system_assets.satellite_catalog,
            )
        except Exception as exc:
            log.exception(
                "MGP: [__main__.py] [ephemeris] "
                "[SPICE unavailable; es conserva el fallback validat DE421: %s]",
                exc,
            )
            ephemeris_adapter = SkyfieldEphemerisAdapter()
    else:
        ephemeris_adapter = SkyfieldEphemerisAdapter()
    ephemeris_coordinator = EphemerisCoordinator(
        ephemeris_adapter,
        publish_solar_system,
        horizon_profile=lambda: horizon_coordinator.active_profile,
    )
    preview_service = (
        SolarSystemPreviewService(ephemeris_adapter)
        if isinstance(ephemeris_adapter, SpiceEphemerisAdapter)
        else None
    )
    orbit_sampler = (
        OrbitSampler(ephemeris_adapter)
        if isinstance(ephemeris_adapter, SpiceEphemerisAdapter)
        else None
    )
    if isinstance(ephemeris_adapter, SpiceEphemerisAdapter):
        lunar_limb_provider = LroLolaLimbProfileProvider()
        event_service = AstronomicalEventService(
            ephemeris_adapter,
            lunar_limb_provider,
        )
        event_search_coordinator = EventSearchCoordinator(
            AstronomicalEventSearcher(ephemeris_adapter),
            bridge.send_event_search_result,
        )
    visibility_sampler = ApparentTrajectorySampler(
        ephemeris_adapter if isinstance(ephemeris_adapter, SpiceEphemerisAdapter) else None,
        horizon_profile=lambda: horizon_coordinator.active_profile,
        geometric_horizon=geometric_horizon,
    )
    from terralab3d.infrastructure.adapters.star_catalog_adapter import FallbackStarCatalogAdapter

    ephemeris_queries = EphemerisQueryBridge(
        bridge,
        SkyEventQueries(
            ephemeris_adapter if isinstance(ephemeris_adapter, SpiceEphemerisAdapter) else None,
            deep_sky_adapter.load_visibility_snapshot, FallbackStarCatalogAdapter.load_simbad,
        ),
        lambda: scientific_observer(),
        lambda: observer_generation,
        lambda: horizon_coordinator.active_profile if horizon_enabled else None,
        lambda observer, generation: visibility_sampler.capture_visibility_horizon(
            observer, horizon_enabled,
            observer_generation=terrain_horizon_generation if terrain_horizon_view is not None else generation,
            # No donis per visible un sector sense perfil si la vista mostra relleu.
            require_terrain=horizon_enabled and (
                has_resident_terrain() or (navigation_hud_view or current_observer).location.elevation_m is not None
            ),
        ),
    )
    trajectory_coordinator = ApparentTrajectoryCoordinator(visibility_sampler, bridge.send_apparent_trajectory)
    tonight = TonightRecommendations(
        deep_sky_adapter.load_visibility_snapshot, FixedSkyVisibilityQuery(visibility_sampler, engine), engine,
    )
    tonight_tasks: dict[str, tuple[asyncio.Task, threading.Event]] = {}

    def cancel_tonight(client_id: str) -> None:
        running = tonight_tasks.pop(client_id, None)
        if running is not None:
            task, cancel = running
            cancel.set()
            task.cancel()

    async def cancel_tonight_disconnect(client_id: str) -> None:
        cancel_tonight(client_id)

    async def _handle_request_tonight(data: dict[str, Any]) -> None:
        client_id = bridge.current_client_id
        request_id = data.get("requestId")
        sector = data.get("sector", "all")
        if not client_id or not isinstance(request_id, str) or not 1 <= len(request_id) <= 80:
            return
        if not isinstance(sector, str) or (sector != "all" and sector not in SECTORS):
            await bridge.send_view({
                "type": "tonight_recommendations_result", "requestId": request_id,
                "status": "error", "objects": [],
            })
            return
        cancel_tonight(client_id)
        observer, generation, instant = scientific_observer(), observer_generation, sim_time_utc
        use_terrain = data.get("useTerrain") is not False
        cancel = threading.Event()

        async def run_tonight() -> None:
            try:
                payload = await asyncio.to_thread(
                    tonight.recommend, observer, generation, instant, sector,
                    use_terrain=use_terrain, cancel=cancel,
                )
            except asyncio.CancelledError:
                return
            except FileNotFoundError:
                payload = {"status": "catalog_missing", "objects": []}
            except Exception:
                if cancel.is_set():
                    return
                log.exception("Error del panell de recomanacions req=%s", request_id)
                payload = {"status": "error", "objects": []}
            try:
                if not cancel.is_set():
                    await bridge.send_view({
                        "type": "tonight_recommendations_result",
                        "requestId": request_id, **payload,
                    })
            finally:
                active = tonight_tasks.get(client_id)
                if active is not None and active[1] is cancel:
                    tonight_tasks.pop(client_id, None)

        tonight_tasks[client_id] = (asyncio.create_task(run_tonight()), cancel)

    async def _handle_cancel_tonight(_data: dict[str, Any]) -> None:
        cancel_tonight(bridge.current_client_id)

    bridge.on("request_tonight_recommendations", _handle_request_tonight)
    bridge.on("cancel_tonight_recommendations", _handle_cancel_tonight)
    bridge.on_disconnect(cancel_tonight_disconnect)
    metadata = ephemeris_adapter.metadata
    log.debug(
        "Efemèride: provider=%s kernel=%s generation=%s sha256=%s",
        metadata.provider,
        metadata.kernel_name or "fallback",
        metadata.kernel_generation or metadata.skyfield_version or "unavailable",
        metadata.kernel_sha256 or "unavailable",
    )

    async def _handle_set_satellite_systems(data: dict[str, Any]) -> None:
        nonlocal temporal_generation
        if not isinstance(ephemeris_adapter, SpiceEphemerisAdapter):
            await bridge.send({
                "type": "bridge_error",
                "code": "SPICE_UNAVAILABLE",
                "message": "Els kernels de satèl·lits no estan disponibles",
            })
            return
        try:
            systems = data.get("systems", ())
            if not isinstance(systems, list):
                raise ValueError("systems must be a list")
            ephemeris_adapter.set_satellite_systems(str(item) for item in systems)
            try:
                temporal_generation += 1
                ephemeris_coordinator.request(
                    sim_time_utc,
                    scientific_observer(),
                    observer_generation,
                    generation_id=temporal_generation,
                )
            except RuntimeError:
                pass
        except (TypeError, ValueError) as exc:
            await bridge.send({
                "type": "bridge_error",
                "code": "INVALID_SATELLITE_SYSTEMS",
                "message": str(exc),
            })

    async def _handle_request_satellite_orbit(data: dict[str, Any]) -> None:
        if orbit_sampler is None or not isinstance(ephemeris_adapter, SpiceEphemerisAdapter):
            return
        body_id = str(data.get("bodyId", ""))
        definition = next(
            (
                item
                for item in ephemeris_adapter.satellite_catalog.satellites
                if item.body_id == body_id
            ),
            None,
        )
        if definition is None:
            return
        interval_days = max(0.01, min(3650.0, float(data.get("intervalDays", 30.0))))
        sample_count = max(16, min(2048, int(data.get("sampleCount", 256))))
        center_et = ephemeris_adapter.utc_to_et(sim_time_utc)
        half_interval = interval_days * 43_200.0
        start_et = max(
            center_et - half_interval,
            definition.coverage_start_et or center_et - half_interval,
        )
        end_et = min(
            center_et + half_interval,
            definition.coverage_end_et or center_et + half_interval,
        )
        geometry = await asyncio.to_thread(
            orbit_sampler.sample,
            definition,
            start_et,
            end_et,
            sample_count,
            metadata.kernel_generation or "unknown",
        )
        log.debug(
            "MGP: [OrbitSampler] [sample] [body=%s samples=%d duration_ms=%.3f cache_hits=%d]",
            body_id,
            sample_count,
            orbit_sampler.last_sampling_duration_ms,
            orbit_sampler.cache_hit_count,
        )
        await bridge.send_orbit_geometry(orbit_sampler.encode(geometry))

    async def _handle_request_event_search(data: dict[str, Any]) -> None:
        if event_search_coordinator is None:
            await bridge.send({
                "type": "bridge_error",
                "code": "EVENT_SEARCH_UNAVAILABLE",
                "message": "La cerca precisa requereix SPICE/DE440",
            })
            return
        try:
            request_id = str(data["requestId"])
            event_type = EclipseKind(str(data.get("eventType", "solar")))
            if event_type not in {EclipseKind.SOLAR, EclipseKind.LUNAR}:
                raise ValueError("eventType must be solar or lunar")
            start_utc = datetime.fromisoformat(str(data["startUtc"]).replace("Z", "+00:00"))
            end_utc = datetime.fromisoformat(str(data["endUtc"]).replace("Z", "+00:00"))
            event_search_coordinator.request(
                request_id=request_id,
                event_type=event_type,
                observer=scientific_observer(),
                observer_generation=observer_generation,
                start_utc=start_utc,
                end_utc=end_utc,
            )
        except (KeyError, TypeError, ValueError) as exc:
            await bridge.send({
                "type": "bridge_error",
                "code": "INVALID_EVENT_SEARCH",
                "message": str(exc),
            })

    async def _handle_request_apparent_trajectory(data: dict[str, Any]) -> None:
        try:
            observable = observable_from_message(data)
            trajectory_coordinator.request(
                request_id=str(data["requestId"]),
                observable=observable,
                observer=scientific_observer(),
                observer_generation=observer_generation,
                start_utc=datetime.fromisoformat(
                    str(data["startUtc"]).replace("Z", "+00:00")
                ),
                end_utc=datetime.fromisoformat(
                    str(data["endUtc"]).replace("Z", "+00:00")
                ),
                sample_count=max(2, min(4096, int(data.get("sampleCount", 256)))),
                resolution=TrajectoryResolution(str(data.get("resolution", "automatic"))),
                use_terrain_horizon=str(data.get("horizonMode", "real")) == "real",
            )
        except (KeyError, TypeError, ValueError) as exc:
            await bridge.send({
                "type": "bridge_error",
                "code": "INVALID_APPARENT_TRAJECTORY",
                "message": str(exc),
            })

    async def _handle_request_angular_separation(data: dict[str, Any]) -> None:
        if event_service is None:
            await bridge.send({
                "type": "bridge_error",
                "code": "ANGULAR_SEPARATION_UNAVAILABLE",
                "message": "La separació precisa requereix SPICE/DE440",
            })
            return
        try:
            instant = datetime.fromisoformat(
                str(data.get("utc", sim_time_utc.isoformat())).replace("Z", "+00:00")
            )
            result = await asyncio.to_thread(
                event_service.measure_pair,
                str(data["requestId"]),
                instant,
                scientific_observer(),
                str(data["bodyA"]),
                str(data["bodyB"]),
            )
            await bridge.send_angular_separation_result(result)
        except (KeyError, TypeError, ValueError, RuntimeError) as exc:
            await bridge.send({
                "type": "bridge_error",
                "code": "INVALID_ANGULAR_SEPARATION",
                "message": str(exc),
            })

    bridge.on("set_satellite_systems", _handle_set_satellite_systems)
    bridge.on("request_satellite_orbit", _handle_request_satellite_orbit)
    bridge.on("request_event_search", _handle_request_event_search)
    bridge.on("request_apparent_trajectory", _handle_request_apparent_trajectory)
    bridge.on("request_angular_separation", _handle_request_angular_separation)

    indexed_catalog = None

    async def _handle_astronomical_search_request(data: dict[str, Any]) -> None:
        try:
            req_id = data["requestId"]
            gen = data["generation"]
            query = data["query"]
            limit = data.get("limit", 20)
            
            nonlocal indexed_catalog
            identity = star_coordinator.resolve_identity(query.strip())
            if identity:
                await publish_search(req_id, gen, "ok", [{
                    "targetRef": identity.identity, "kind": "star",
                    "displayName": (identity.photometry or {}).get("name") or identity.identity,
                    "availability": "available", "score": 100,
                    "coordinateSnapshot": {"raDeg": identity.ra_deg, "decDeg": identity.dec_deg},
                }])
                return
            catalog_key = (star_coordinator.catalog_version, latest_solar_system is not None)
            if indexed_catalog != catalog_key:
                search_coordinator.invalidate_index()
                indexed_catalog = catalog_key
            # Poblar index dinàmicament just abans de la primera cerca
            if not search_coordinator.is_index_built:
                planets_data = []
                indexed_ids = set()
                
                # 1. Carregar tots els satèl·lits del catàleg complet (460+)
                sat_catalog = solar_system_assets.satellite_catalog
                if sat_catalog:
                    for defn in sat_catalog.satellites:
                        aliases = [defn.name]
                        if defn.provisional_designation:
                            aliases.append(defn.provisional_designation)
                        planets_data.append({
                            "body_id": defn.body_id,
                            "canon_name": defn.name,
                            "aliases": aliases,
                        })
                        indexed_ids.add(defn.body_id)

                # 2. Afegir cossos principals del sistema solar (Sol, Lluna, Planetes, etc.)
                all_bodies = [latest_solar_system.sun, latest_solar_system.moon] if latest_solar_system else []
                if latest_solar_system and latest_solar_system.planets:
                    all_bodies.extend(latest_solar_system.planets)
                if latest_solar_system and latest_solar_system.satellites:
                    all_bodies.extend(latest_solar_system.satellites)
                    
                for b in all_bodies:
                    name = b.display_name if b.display_name else b.body_id.capitalize()
                    aliases = [name]
                    if b.body_id == "sun": aliases.extend(["Sol", "Sun"])
                    elif b.body_id == "moon": aliases.extend(["Lluna", "Luna", "Moon"])
                    elif b.body_id == "earth": aliases.extend(["Terra", "Tierra", "Earth"])
                    elif b.body_id == "mercury": aliases.extend(["Mercuri", "Mercurio", "Mercury"])
                    elif b.body_id == "venus": aliases.extend(["Venus"])
                    elif b.body_id == "mars": aliases.extend(["Mart", "Marte", "Mars"])
                    elif b.body_id == "jupiter": aliases.extend(["Júpiter", "Jupiter"])
                    elif b.body_id == "saturn": aliases.extend(["Saturn", "Saturno"])
                    elif b.body_id == "uranus": aliases.extend(["Urà", "Urano", "Uranus"])
                    elif b.body_id == "neptune": aliases.extend(["Neptú", "Neptuno", "Neptune"])
                    elif b.body_id == "pluto": aliases.extend(["Plutó", "Plutón", "Pluto"])

                    if b.body_id in indexed_ids:
                        for pd in planets_data:
                            if pd["body_id"] == b.body_id:
                                pd["coordinate_snapshot"] = b.equatorial
                                break
                    else:
                        planets_data.append({
                            "body_id": b.body_id,
                            "canon_name": name,
                            "aliases": aliases,
                            "coordinate_snapshot": b.equatorial
                        })
                        indexed_ids.add(b.body_id)

                # 3. Objectes NGC / Cel Profund
                ngc_objects = deep_sky_adapter.load_search_objects()

                named_stars = []
                iau_catalog = resource_repo.resolve_render_asset(IAU_STAR_NAMES, IAU_STAR_NAMES_2022)
                if iau_catalog is not None:
                    try:
                        named_stars = json.loads(iau_catalog.read_text(encoding="utf-8"))
                    except (OSError, ValueError) as exc:
                        log.warning("No es pot llegir l'índex local IAU-CSN: %s", exc)

                search_coordinator.build_index(
                    named_stars=star_coordinator.search_stars(named_stars),
                    ngc_objects=ngc_objects,
                    planets=planets_data,
                    constellations=constellation_catalog.search_records(),
                )
            
            await search_coordinator.search(req_id, gen, query, limit)
        except Exception as e:
            log.error("MGP: [__main__] Error executant cerca: %s", e)
            req_id = data.get("requestId", "")
            gen = data.get("generation", 0)
            if req_id:
                try:
                    await bridge.send_astronomical_search_result(req_id, gen, "error", [])
                except Exception:
                    pass
            
    bridge.on("astronomical_search_request", _handle_astronomical_search_request)

    def scientific_observer() -> ScientificObserver:
        observer = navigation_hud_view or current_observer
        return ScientificObserver(
            latitude_deg=observer.location.latitude_deg,
            longitude_deg=observer.location.longitude_deg,
            elevation_m=observer.effective_height_m + OBSERVER_EYE_HEIGHT_M,
        )

    def preview_solar_system(
        preview: SolarSystemPreviewSnapshot,
    ) -> SolarSystemSnapshot | None:
        """Patch lightweight values onto the last full model for composers only."""

        if latest_solar_system is None:
            return None
        preview_by_id = {body.body_id: body for body in preview.bodies}

        def apply_preview(
            body: ApparentBodyState,
            update: SolarSystemPreviewBody | None,
        ) -> ApparentBodyState:
            if update is None:
                return body
            return replace(
                body,
                horizontal=HorizontalCoordinate(
                    altitude_deg=update.altitude_deg,
                    azimuth_deg=update.azimuth_deg,
                ),
                direction_enu=update.direction_enu,
                distance_km=update.distance_km,
                angular_radius_deg=update.angular_radius_deg,
                illumination_fraction=update.illumination_fraction,
                phase_angle_deg=update.phase_angle_deg,
                apparent_magnitude=update.apparent_magnitude,
                source=preview.source,
                quality=(
                    EphemerisQuality.PRECISE
                    if preview.quality == "scientific"
                    else EphemerisQuality.FALLBACK
                ),
            )

        moon = latest_solar_system.moon
        return replace(
            latest_solar_system,
            generation=preview.generation,
            timestamp_utc=preview.timestamp_utc,
            observer_generation=preview.observer_generation,
            source=preview.source,
            quality=(
                EphemerisQuality.PRECISE
                if preview.quality == "scientific"
                else EphemerisQuality.FALLBACK
            ),
            sun=apply_preview(latest_solar_system.sun, preview_by_id.get("sun")),
            moon=(
                apply_preview(moon, preview_by_id.get("moon"))
                if moon is not None
                else None
            ),
            planets=tuple(
                apply_preview(body, preview_by_id.get(str(body.body_id)))
                for body in latest_solar_system.planets
            ),
            satellites=tuple(
                apply_preview(body, preview_by_id.get(str(body.body_id)))
                for body in latest_solar_system.satellites
            ),
            compute_ms=preview.compute_ms,
        )

    async def broadcast_sky_environment() -> None:
        if bridge.connected and latest_solar_system is not None:
            observer_revision = observer_generation
            source_snapshot = latest_solar_system
            estimate = sky_composer.automatic_estimate
            solar_transmission = (
                latest_event.solar.solar_disc_transmission
                if latest_event is not None
                else 1.0
            )
            sky_dimming = (
                latest_event.sky_eclipse_dimming_factor
                if latest_event is not None
                else 1.0
            )
            sky = sky_composer.compose(
                latest_solar_system.sun,
                latest_solar_system.generation,
                moon=latest_solar_system.moon,
                lunar_transmission=(
                    latest_event.lunar.mean_lunar_light_transmission if latest_event is not None else 1.0
                ),
                solar_disc_transmission=solar_transmission,
                sky_eclipse_dimming_factor=sky_dimming,
            )
            environment_changed = await observation_coordinator.update_environment(
                sky.visibility.extinction_coefficient,
                sky.visibility.zenith_magnitude_limit,
                sky_background_enabled=sky.atmosphere_enabled,
            )
            if environment_changed:
                star_coordinator.cancel_deep_catalog(0)
            if observer_revision != observer_generation or source_snapshot is not latest_solar_system:
                return
            if estimate is not sky_composer.automatic_estimate:
                return
            await bridge.send_sky_environment_snapshot(sky)

    drag_preview_task: asyncio.Task[None] | None = None
    drag_pending_time: datetime | None = None

    async def _drain_drag_preview() -> None:
        nonlocal drag_preview_task, drag_pending_time, temporal_generation
        while time_drag_active and preview_service is not None:
            calc_time = sim_time_utc if drag_pending_time is None else drag_pending_time
            drag_pending_time = None
            observer = scientific_observer()
            revision = drag_revision
            captured_observer_generation = observer_generation
            temporal_generation += 1
            gen_id = temporal_generation
            try:
                preview = await asyncio.to_thread(
                    preview_service.calculate,
                    calc_time,
                    observer,
                    generation=gen_id,
                    observer_generation=captured_observer_generation,
                    additional_body_ids=(
                        tuple(str(body.body_id) for body in latest_solar_system.satellites)
                        if latest_solar_system is not None
                        else ()
                    ),
                )
            except Exception as e:
                log.warning("Preview calculation error: %s", e)
                if drag_pending_time is not None:
                    continue
                break

            if not time_drag_active:
                break
            if (revision != drag_revision or captured_observer_generation != observer_generation
                    or observer != scientific_observer()):
                if drag_pending_time is not None:
                    continue
                break

            preview_model = preview_solar_system(preview)
            if preview_model is not None:
                event = preview.event
                sky = sky_composer.compose(
                    preview_model.sun,
                    gen_id,
                    moon=preview_model.moon if any(body.body_id == "moon" for body in preview.bodies) else None,
                    lunar_transmission=event.lunar.mean_lunar_light_transmission,
                    solar_disc_transmission=event.solar.solar_disc_transmission,
                    sky_eclipse_dimming_factor=event.sky_eclipse_dimming_factor,
                )
                lighting = lighting_composer.compose(
                    sky,
                    preview_model,
                    direct_solar_visibility_factor=event.solar.solar_disc_transmission,
                    lunar_direct_visibility_factor=event.lunar.mean_lunar_light_transmission,
                    generation=gen_id,
                )
                lst = engine.local_sidereal_angle_deg(preview.timestamp_utc, observer.longitude_deg)
                transform = star_coordinator.prepare_celestial_transform(
                    observer.latitude_deg, lst, force_publish=True,
                )
                await bridge.send_temporal_scene_state(
                    TemporalSceneState(
                        generation_id=gen_id,
                        simulation_time=preview.timestamp_utc,
                        observer_generation=observer_generation,
                        authority="preview",
                        solar_system=preview,
                        sky_environment=sky,
                        lighting_environment=lighting,
                        astronomical_event=event,
                        sidereal_time_deg=lst,
                        celestial_transform=transform,
                    )
                )
            if drag_pending_time is None:
                break

    async def broadcast_time(*, force_celestial_transform: bool = False) -> None:
        nonlocal temporal_generation, drag_preview_task, drag_pending_time, drag_final_time
        if not bridge.connected:
            return
        # Calculate Astro parameters
        live_location = (navigation_hud_view or current_observer).location
        jd = engine.julian_day(sim_time_utc)
        lst_deg = engine.local_sidereal_angle_deg(sim_time_utc, live_location.longitude_deg)
        sun_alts = engine.generate_sun_altitude_samples(
            sim_time_utc,
            live_location.latitude_deg,
            live_location.longitude_deg,
            steps=96
        )
        
        await bridge.send_simulation_time_snapshot(
            current_time_iso=sim_time_utc.isoformat(),
            julian_day=jd,
            lst_deg=lst_deg,
            sun_altitudes=sun_alts,
            is_realtime=is_realtime
        )
        
        # Generar i enviar l'estat del cel (Pas 7)
        # Enviar actualització de transformació d'estrelles (LST o latitud han pogut canviar)
        if drag_final_time is not None and drag_final_time != sim_time_utc:
            drag_final_time = None
        if not (time_drag_active and preview_service is not None) and drag_final_time is None:
            await star_coordinator.update_celestial_transform(
                latitude_deg=live_location.latitude_deg,
                lst_deg=lst_deg,
                force_publish=force_celestial_transform,
                transition_ms=40.0 if time_drag_active else 1000.0,
            )
        observer = scientific_observer()
        temporal_generation += 1
        generation_id = temporal_generation
        if time_drag_active and preview_service is not None:
            if drag_preview_task is not None and not drag_preview_task.done():
                drag_pending_time = sim_time_utc
            else:
                drag_pending_time = None
                drag_preview_task = asyncio.create_task(_drain_drag_preview())
        else:
            ephemeris_coordinator.request(
                sim_time_utc,
                observer,
                observer_generation,
                generation_id=generation_id,
            )

    async def _handle_set_simulation_time(data: dict[str, Any]) -> None:
        nonlocal sim_time_utc, is_realtime
        try:
            iso_str = data.get("currentTimeIso")
            if iso_str:
                new_dt = datetime.fromisoformat(iso_str)
                if new_dt.tzinfo is None:
                    new_dt = new_dt.replace(tzinfo=timezone.utc)
                else:
                    new_dt = new_dt.astimezone(timezone.utc)
                is_realtime = False
                sim_time_utc = new_dt
                await broadcast_time()
                if star_trails_session["state"] == "running" and star_trails_session["startUtcIso"]:
                    try:
                        start_dt = datetime.fromisoformat(star_trails_session["startUtcIso"])
                        elapsed = clamped_exposure_seconds(
                            start_dt,
                            sim_time_utc,
                            float(star_trails_session["durationSeconds"]),
                        )
                        star_trails_session["accumulatedExposureSeconds"] = elapsed
                        await broadcast_star_trails_snapshot()
                    except Exception:
                        pass
        except ValueError as e:
            log.warning("Invalid time format: %s", e)

    async def _handle_set_realtime_mode(data: dict[str, Any]) -> None:
        nonlocal is_realtime, sim_time_utc
        enabled = bool(data.get("enabled", False))
        is_realtime = enabled
        if is_realtime:
            sim_time_utc = datetime.now(timezone.utc)
        await broadcast_time()

    async def _handle_timeline_drag_started(data: dict[str, Any]) -> None:
        nonlocal time_drag_active, is_realtime, drag_pending_time, drag_revision, drag_final_time
        drag_revision += 1
        drag_final_time = None
        time_drag_active = True
        is_realtime = False
        drag_pending_time = None

    async def _handle_timeline_drag_finished(data: dict[str, Any]) -> None:
        nonlocal time_drag_active, drag_pending_time, is_realtime, sim_time_utc, drag_revision
        nonlocal drag_final_time, drag_final_deadline
        is_realtime = False
        iso_str = data.get("currentTimeIso")
        if iso_str:
            try:
                new_dt = datetime.fromisoformat(iso_str)
                if new_dt.tzinfo is None:
                    new_dt = new_dt.replace(tzinfo=timezone.utc)
                else:
                    new_dt = new_dt.astimezone(timezone.utc)
                sim_time_utc = new_dt
            except Exception:
                pass
        time_drag_active = False
        drag_revision += 1
        drag_final_time = sim_time_utc if preview_service is not None else None
        drag_final_deadline = asyncio.get_running_loop().time() + 5.0
        drag_pending_time = None
        await broadcast_time()

    async def _handle_request_offset_day(data: dict[str, Any]) -> None:
        nonlocal sim_time_utc, is_realtime
        offset = int(data.get("offsetDays", 0))
        if offset != 0:
            sim_time_utc += timedelta(days=offset)
            is_realtime = False
            await broadcast_time()

    async def _handle_set_time_playing(data: dict[str, Any]) -> None:
        nonlocal is_time_playing
        is_time_playing = bool(data.get("enabled", True))

    async def _handle_set_time_rate(data: dict[str, Any]) -> None:
        nonlocal time_rate
        time_rate = float(data.get("rate", 1.0))
        
    bridge.on("set_simulation_time", _handle_set_simulation_time)
    bridge.on("set_realtime_mode", _handle_set_realtime_mode)
    bridge.on("timeline_drag_started", _handle_timeline_drag_started)
    bridge.on("timeline_drag_finished", _handle_timeline_drag_finished)
    bridge.on("request_offset_day", _handle_request_offset_day)
    bridge.on("set_time_playing", _handle_set_time_playing)
    bridge.on("set_time_rate", _handle_set_time_rate)

    # ── 3.3. Handlers de UI per a Cel i Atmosfera (Fase 7) ───────────
    async def _handle_set_atmosphere_enabled(data: dict[str, Any]) -> None:
        sky_composer.atmosphere_enabled = bool(data.get("enabled", True))
        await broadcast_sky_environment()
        await broadcast_time()

    async def _handle_set_light_pollution_enabled(data: dict[str, Any]) -> None:
        sky_composer.light_pollution_enabled = bool(data.get("enabled", True))
        request_light_pollution()
        await broadcast_sky_environment()

    async def _handle_set_light_pollution_mode(data: dict[str, Any]) -> None:
        mode_str = data.get("mode", "bortle")
        try:
            sky_composer.light_pollution_mode = LightPollutionMode(mode_str)
        except ValueError:
            pass
        request_light_pollution()
        await broadcast_sky_environment()

    async def _handle_set_bortle_class(data: dict[str, Any]) -> None:
        sky_composer.bortle_value = float(data.get("bortleClass", 4.0))
        await broadcast_sky_environment()

    async def _handle_set_manual_magnitude_limit(data: dict[str, Any]) -> None:
        sky_composer.magnitude_limit = float(data.get("magnitudeLimit", 6.0))
        await broadcast_sky_environment()

    bridge.on("set_atmosphere_enabled", _handle_set_atmosphere_enabled)
    bridge.on("set_light_pollution_enabled", _handle_set_light_pollution_enabled)
    bridge.on("set_light_pollution_mode", _handle_set_light_pollution_mode)
    bridge.on("set_bortle_class", _handle_set_bortle_class)
    bridge.on("set_manual_magnitude_limit", _handle_set_manual_magnitude_limit)

    # ── 3.4. Handlers de Traces Circumpolars (Star Trails) ───────────
    async def _handle_start_star_trails(data: dict[str, Any]) -> None:
        nonlocal star_trails_session, is_time_playing, is_realtime, time_rate
        sess_id = uuid.uuid4().hex[:12]
        config = StarTrailPlaybackConfig.normalized(
            duration_seconds=float(data.get("durationSeconds", 86_400.0)),
            sample_interval_seconds=float(
                data.get("sampleIntervalSeconds", 60.0)
            ),
            magnitude_limit=float(data.get("magnitudeLimit", 6.0)),
            playback_rate=float(data.get("playbackRate", 1.0)),
        )
        is_realtime = False
        is_time_playing = True
        time_rate = config.playback_rate
        star_trails_session = {
            "sessionId": sess_id,
            "sessionVersion": 1,
            "state": "running",
            "startUtcIso": sim_time_utc.isoformat(),
            "accumulatedExposureSeconds": 0.0,
            "durationSeconds": config.duration_seconds,
            "sampleIntervalSeconds": config.sample_interval_seconds,
            "magnitudeLimit": config.magnitude_limit,
            "playbackRate": config.playback_rate,
            # Renderer-owned diagnostics are overlaid from the actual filtered
            # catalog and resident WebGL resources in the frontend.
            "starCount": 0,
            "segmentCount": 0,
            "gpuBytes": 0,
        }
        log.debug(
            "Star trails iniciat: %s (mag<=%.1f, rate=%.1fx)",
            sess_id,
            config.magnitude_limit,
            config.playback_rate,
        )
        await broadcast_star_trails_snapshot()

    async def _handle_pause_star_trails(data: dict[str, Any]) -> None:
        nonlocal is_time_playing
        if star_trails_session["state"] == "running":
            star_trails_session["state"] = "paused"
            star_trails_session["sessionVersion"] += 1
            is_time_playing = False
            await broadcast_star_trails_snapshot()

    async def _handle_resume_star_trails(data: dict[str, Any]) -> None:
        nonlocal is_time_playing
        if star_trails_session["state"] == "paused":
            star_trails_session["state"] = "running"
            star_trails_session["sessionVersion"] += 1
            is_time_playing = True
            await broadcast_star_trails_snapshot()

    async def _handle_stop_star_trails(data: dict[str, Any]) -> None:
        nonlocal is_time_playing
        if star_trails_session["state"] in ("running", "paused"):
            star_trails_session["state"] = "stopped"
            star_trails_session["sessionVersion"] += 1
            is_time_playing = False
            await broadcast_star_trails_snapshot()

    async def _handle_clear_star_trails(data: dict[str, Any]) -> None:
        nonlocal star_trails_session
        star_trails_session = {
            "sessionId": "",
            "sessionVersion": 0,
            "state": "idle",
            "startUtcIso": "",
            "accumulatedExposureSeconds": 0.0,
            "durationSeconds": 86400.0,
            "sampleIntervalSeconds": 60.0,
            "magnitudeLimit": 6.0,
            "playbackRate": 1.0,
            "starCount": 0,
            "segmentCount": 0,
            "gpuBytes": 0,
        }
        await broadcast_star_trails_snapshot()

    bridge.on("start_star_trails", _handle_start_star_trails)
    bridge.on("pause_star_trails", _handle_pause_star_trails)
    bridge.on("resume_star_trails", _handle_resume_star_trails)
    bridge.on("stop_star_trails", _handle_stop_star_trails)
    bridge.on("clear_star_trails", _handle_clear_star_trails)

    async def clock_ticker() -> None:
        """S'encarrega d'avançar el temps si està en temps real i publicar l'estat."""
        nonlocal sim_time_utc, drag_final_time
        tick_interval = SIMULATION_TICK_INTERVAL_SEC
        while not shutdown_requested.is_set():
            await asyncio.sleep(tick_interval)
            # El rellotge en marxa no ha d'avançar fins que s'apliqui l'instant
            # exacte d'alliberament. Un error SPICE tampoc l'ha d'aturar indefinidament.
            if drag_final_time is not None:
                if asyncio.get_running_loop().time() < drag_final_deadline:
                    continue
                drag_final_time = None
            if not time_drag_active:
                if is_realtime:
                    sim_time_utc = datetime.now(timezone.utc)
                    await broadcast_time()
                elif is_time_playing:
                    sim_time_utc += timedelta(seconds=tick_interval * time_rate)
                    await broadcast_time()
                if star_trails_session["state"] == "running" and star_trails_session["startUtcIso"]:
                    try:
                        start_dt = datetime.fromisoformat(star_trails_session["startUtcIso"])
                        elapsed = clamped_exposure_seconds(
                            start_dt,
                            sim_time_utc,
                            float(star_trails_session["durationSeconds"]),
                        )
                        star_trails_session["accumulatedExposureSeconds"] = elapsed
                        if elapsed >= star_trails_session["durationSeconds"]:
                            star_trails_session["state"] = "completed"
                            star_trails_session["sessionVersion"] += 1
                        await broadcast_star_trails_snapshot()
                    except Exception:
                        pass

    clock_task = asyncio.create_task(clock_ticker())

    # ── 4. Iniciar servidor ───────────────────────────────────────────
    url = await server.start()
    log.info("TerraLab3D %s a punt a %s", server.revision or "", url)

    # ── 5. Obrir navegador ────────────────────────────────────────────
    if os.getenv("TERRALAB3D_NO_BROWSER") != "1":
        # Cada arrencada força una navegació nova. Sense aquest identificador,
        # el navegador podia reutilitzar una pestanya amb un bundle antic i
        # reconnectar-la al backend nou amb contractes incompatibles.
        launch_url = f"{url}/?build={int((dist_dir / 'bundle.js').stat().st_mtime_ns)}"
        asyncio.create_task(asyncio.to_thread(webbrowser.open, launch_url))

    # ── 6. Esperar tancament ──────────────────────────────────────────
    # Configurar el manegador de Ctrl-C
    def handle_signal() -> None:
        log.debug("Senyal rebut — aturant l'aplicació")
        shutdown_requested.set()

    # Registrar manegadors de senyals
    try:
        loop.add_signal_handler(signal.SIGINT, handle_signal)
        loop.add_signal_handler(signal.SIGTERM, handle_signal)
    except NotImplementedError:
        # Windows no admet add_signal_handler per a tots els senyals
        # Utilitzem signal.signal com a alternativa per a SIGINT
        signal.signal(signal.SIGINT, lambda *_: handle_signal())

    # Esperar tant Ctrl-C com la desconnexió del navegador
    done, _ = await asyncio.wait(
        [
            asyncio.create_task(shutdown_requested.wait()),
            asyncio.create_task(bridge.shutdown_event.wait()),
        ],
        return_when=asyncio.FIRST_COMPLETED,
    )

    # ── 6. Tancament net ──────────────────────────────────────────────
    log.debug("Iniciant tancament...")

    # Cancel·lar les tasques
    clock_task.cancel()
    try:
        await clock_task
    except asyncio.CancelledError:
        pass

    # Demanar al frontend que netegi (si encara està connectat)
    await ephemeris_queries.close()
    if event_search_coordinator is not None:
        await event_search_coordinator.close()
    if trajectory_coordinator is not None:
        await trajectory_coordinator.close()
    if lunar_limb_provider is not None:
        lunar_limb_provider.close()
    tile_task = terrain_tiles.task
    cancel_visual_stream(reset_center=False)
    if tile_task is not None:
        await asyncio.gather(tile_task, return_exceptions=True)
    await horizon_coordinator.close()
    if navigation_horizon_task is not None and not navigation_horizon_task.done():
        navigation_horizon_task.cancel()
        await asyncio.gather(navigation_horizon_task, return_exceptions=True)
    if navigation_dem_task is not None and not navigation_dem_task.done():
        navigation_dem_task.cancel()
        await asyncio.gather(navigation_dem_task, return_exceptions=True)
    if elevation_task is not None:
        try:
            await elevation_task
        except asyncio.CancelledError:
            pass
    elevation_adapter.close()
    log.debug("MGP: [__main__.py] [shutdown] [Mètriques elevació: %s]", elevation_coordinator.metrics())
    log.debug("MGP: [__main__.py] [shutdown] [Mètriques horitzó: %s]", horizon_coordinator.metrics())
    await ephemeris_coordinator.close()
    log.debug("Mètriques d'efemèrides: %s", ephemeris_coordinator.metrics())
    if event_service is not None:
        log.debug("Mètriques Pas 9 instantànies: %s", event_service.metrics())
    if event_search_coordinator is not None:
        log.debug("Mètriques Pas 9 cerques: %s", event_search_coordinator.metrics())
    if trajectory_coordinator is not None:
        log.debug("Mètriques Pas 9 trajectòries: %s", trajectory_coordinator.metrics())
        
    await light_pollution.close()
    for client_id in tuple(tonight_tasks):
        cancel_tonight(client_id)
    await deep_sky_coordinator.shutdown()
    for task in deep_query_tasks.values():task.cancel()
    if deep_query_tasks:await asyncio.gather(*deep_query_tasks.values(),return_exceptions=True)
    await star_coordinator.shutdown()

    if bridge.connected:
        await bridge.request_shutdown()
        try:
            await asyncio.wait_for(bridge.shutdown_event.wait(), timeout=3.0)
        except asyncio.TimeoutError:
            log.warning("El frontend no ha confirmat el tancament en 3 segons")

    await server.stop()
    log.debug("TerraLab3D s'ha aturat netament")
    return 0


# ─── Manegadors de missatges del pont ───────────────────────────────

async def _on_camera_changed(data: dict[str, Any]) -> None:
    """Rep actualitzacions de la posició de la càmera des del frontend (filtrat)."""
    log.debug(
        "Càmera: az=%.1f° alt=%.1f° fov=%.1f°",
        data.get("azimuthDeg", 0),
        data.get("altitudeDeg", 0),
        data.get("horizontalFovDeg", 0),
    )


async def _on_viewport_resized(data: dict[str, Any]) -> None:
    log.debug(
        "Mida de la finestra canviada: %dx%d @%.1fx",
        data.get("widthPx", 0),
        data.get("heightPx", 0),
        data.get("devicePixelRatio", 1),
    )


async def _on_frontend_performance_metrics(data: dict[str, Any]) -> None:
    log.debug(
        "Frontend metrics: frame_ms_p50=%.2f frame_ms_p95=%.2f samples=%d "
        "entities=%d geometries=%d materials=%d snapshots=%d stale=%d bridge_bytes=%d",
        data.get("frameMsP50", 0.0),
        data.get("frameMsP95", 0.0),
        data.get("frameSampleCount", 0),
        data.get("solarSystemEntityBuildCount", 0),
        data.get("solarBodyGeometryBuildCount", 0),
        data.get(
            "solarBodyMaterialBuildCount",
            data.get("solarSystemMaterialBuildCount", 0),
        ),
        data.get("solarSystemSnapshotApplyCount", 0),
        data.get("solarSystemStaleSnapshotCount", 0),
        data.get("solarSystemBridgeBytes", 0),
    )
    log.debug(
        "Solar 8.6 metrics: planet_texture_loads=%d texture_upload_bytes=%d "
        "catalog=%d states=%d ring_geometry=%d ring_material=%d "
        "orbit_geometry=%d orbit_bridge_bytes=%d gpu_estimate_bytes=%d",
        data.get("planetTextureLoadCount", 0),
        data.get("planetTextureUploadBytes", 0),
        data.get("satelliteCatalogCount", 0),
        data.get("satelliteStateCountPerTick", 0),
        data.get("ringGeometryBuildCount", 0),
        data.get("ringMaterialBuildCount", 0),
        data.get("orbitGeometryBuildCount", 0),
        data.get("orbitBridgeBytes", 0),
        data.get("gpuMemoryEstimateBytes", 0),
    )
    log.debug(
        "Moon metrics: geometry=%d material=%d albedo_loads=%d normal_loads=%d "
        "texture_upload_bytes=%d bridge_texture_bytes=%d",
        data.get("moonGeometryBuildCount", 0),
        data.get("moonMaterialBuildCount", 0),
        data.get("moonAlbedoTextureLoadCount", 0),
        data.get("moonNormalTextureLoadCount", 0),
        data.get("moonTextureUploadBytes", 0),
        data.get("moonBridgeTextureBytes", 0),
    )
    log.debug(
        "Galactic metrics: geometry=%d material=%d milky_way_loads=%d "
        "planck_loads=%d stale=%d active=%d texture_upload_bytes=%d",
        data.get("galacticGeometryBuildCount", 0),
        data.get("galacticMaterialBuildCount", 0),
        data.get("milkyWayTextureLoadCount", 0),
        data.get("planckTextureLoadCount", 0),
        data.get("galacticStaleTextureCount", 0),
        data.get("galacticActiveTextureCount", 0),
        data.get("galacticTextureUploadBytes", 0),
    )
    log.debug(
        "Lighting 8.7 metrics: sun_build=%d moon_build=%d diffuse_build=%d "
        "pbr_materials=%d snapshots=%d stale=%d bridge_bytes=%d "
        "sun_shadow_updates=%d moon_shadow_updates=%d shadow_bytes=%d "
        "renderer_calls=%d renderer_geometries=%d renderer_textures=%d",
        data.get("sunLightBuildCount", 0),
        data.get("moonLightBuildCount", 0),
        data.get("diffuseLightBuildCount", 0),
        data.get("pbrMaterialBuildCount", 0),
        data.get("lightingSnapshotCount", 0),
        data.get("lightingStaleCount", 0),
        data.get("lightingBridgeBytes", 0),
        data.get("sunShadowUpdateCount", 0),
        data.get("moonShadowUpdateCount", 0),
        data.get("shadowMapEstimateBytes", 0),
        data.get("rendererRenderCalls", 0),
        data.get("rendererMemoryGeometries", 0),
        data.get("rendererMemoryTextures", 0),
    )
    log.debug(
        "Shadow timings: off_p50=%.2f off_p95=%.2f "
        "medium_p50=%.2f medium_p95=%.2f high_p50=%.2f high_p95=%.2f",
        data.get("shadowOffFrameMsP50", 0.0),
        data.get("shadowOffFrameMsP95", 0.0),
        data.get("shadowMediumFrameMsP50", 0.0),
        data.get("shadowMediumFrameMsP95", 0.0),
        data.get("shadowHighFrameMsP50", 0.0),
        data.get("shadowHighFrameMsP95", 0.0),
    )
    log.debug(
        "Pas 9 render metrics: trajectory_geometry=%d trajectory_material=%d "
        "trajectory_applies=%d trajectory_stale=%d trajectory_bytes=%d "
        "totality_geometry=%d totality_material=%d",
        data.get("trajectoryGeometryBuildCount", 0),
        data.get("trajectoryMaterialBuildCount", 0),
        data.get("trajectoryResourceApplyCount", 0),
        data.get("trajectoryStaleResourceCount", 0),
        data.get("trajectoryBridgeBytes", 0),
        data.get("solarTotalityGeometryBuildCount", 0),
        data.get("solarTotalityMaterialBuildCount", 0),
    )


async def _on_bridge_error(data: dict[str, Any]) -> None:
    log.error(
        "Error de pont des del frontend: [%s] %s",
        data.get("code", "?"),
        data.get("message", "?"),
    )


def main() -> int:
    """Punt d'entrada sincrònic per a ``python -m terralab3d``."""
    try:
        return asyncio.run(run())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
