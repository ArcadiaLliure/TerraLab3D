import { downloadSceneCapture } from "./view/ui/components/SceneCapture";
import { BodyEphemerisCard } from "./view/ui/components/EphemerisPanels";
import { TerrainPickProvider } from "./view/three/picking/TerrainPickProvider";
/**
 * Frontend entry point.
 *
 * Wires together:
 *   WebSocketBridge → CameraRigImpl → ThreeSceneHostImpl → RenderLoopImpl
 *   NavigationWorld → TerrainSampler → GroundFollower → CameraRigImpl
 *   DiagnosticsOverlay for bridge status / FPS / session
 *   Phase 4: HorizontalGrid, CelestialLabels, CelestialEquator, AstronomicalHUD
 *
 * This module is the single bundle entry point compiled by esbuild.
 */

import { WebSocketBridge } from "./bridge/WebSocketBridge";
import type { BackendMessageListener } from "./bridge/WebSocketBridge";
import { ResourceManager } from "./application/ResourceManager";
import { TemporalSceneCoordinator } from "./application/TemporalSceneCoordinator";
import { TimelineScrubPresentation } from "./application/TimelineScrubPresentation";
import { CameraRigImpl } from "./view/three/CameraRigImpl";
import { RenderLoopImpl } from "./view/three/RenderLoopImpl";
import { ThreeSceneHostImpl } from "./view/three/ThreeSceneHostImpl";
import { AtmosphereRenderer } from "./view/three/AtmosphereRenderer";
import type { GalacticTextureResource } from "./view/three/GalacticSkyRenderer";
import type { OverlayVisibility } from "./view/three/ThreeSceneHostImpl";
import { DiagnosticsOverlay } from "./view/ui/DiagnosticsOverlay";
import { NavigationWorld } from "./view/three/terrain/NavigationWorld";
import { GroundFollower } from "./view/three/terrain/GroundFollower";
import { CelestialSelectionController, fromSearchResult } from "./application/CelestialSelectionController";
import { buildInspectionModel } from "./application/InspectionModelBuilder";
import { ResourceManagerModal } from "./view/ui/modals/ResourceManagerModal";
import {
  projectTerrainCoordinate,
  type TerrainWorldAnchor,
} from "./application/TerrainCoordinateProjector";

import { LocationPage } from "./view/ui/drawer_pages/LocationPage";
import { SkyPage } from "./view/ui/drawer_pages/SkyPage";
import { EarthPage } from "./view/ui/drawer_pages/EarthPage";
import { ToolsPage } from "./view/ui/drawer_pages/ToolsPage";
import { LocationHUD } from "./view/ui/panels/LocationHUD";
import { Shell } from "./view/ui/Shell";
import { TimeBar } from "./view/ui/components/TimeBar";
import { StarTrailsPanel } from "./view/ui/components/StarTrailsPanel";
import { StarTrailLayerRendererImpl } from "./view/three/layers/StarTrailLayerRendererImpl";
import { ObservationModeController } from "./application/ObservationModeController";
import { OpticsPanelImpl } from "./view/ui/panels/OpticsPanelImpl";
import { ObservationHUD } from "./view/ui/panels/ObservationHUD";
import { MeasurementController } from "./application/MeasurementController";
import { ConstellationController } from "./application/ConstellationController";
import type {
  ObservableTrajectoryTarget,
  TrajectoryHorizonMode,
} from "./contracts/astronomical_event_contracts";
import type { TrajectoryConfiguration } from "./view/ui/components/TrajectoryVisibilityPanel";
import type { SkyEnvironmentSnapshot } from "./contracts/sky_environment_contracts";
import { eyeAtmosphericExtinction } from "./domain/lunarDiscAtmosphere";
import { DEFAULT_LUNAR_SKY_ENABLED, lunarBackgroundZenithReference, lunarSkyVisualState } from "./domain/lunarSkyVisual";
import type { NavigationMode } from "./contracts/navigation";

// ─── Picking (Pas 6) ─────────────────────────────────────────────────
import { CelestialTransformState } from "./view/three/CelestialTransformState";
import { PointerGestureRouter } from "./view/three/picking/PointerGestureRouter";
import { StarPickProvider } from "./view/three/picking/StarPickProvider";
import { SolarSystemPickProvider } from "./view/three/picking/SolarSystemPickProvider";
import { DeepSkyPickProvider } from "./view/three/picking/DeepSkyPickProvider";
import { CelestialPickProvider } from "./view/three/picking/CelestialPickProvider";
import { ConstellationPickProvider } from "./view/three/picking/ConstellationPickProvider";
import { ScenePickingController } from "./view/three/picking/ScenePickingController";
import { TrackingTargetResolver } from "./view/three/picking/TrackingTargetResolver";
import { ephemerisFocusMembers, type EphemerisFocusMember } from "./view/three/picking/EphemerisFocus";
import { FocusTrackingController } from "./view/three/picking/FocusTrackingController";
import { TerrainGotoController } from "./view/three/terrain/TerrainGotoController";

// ─── Bootstrap ───────────────────────────────────────────────────────

function main(): void {
  console.debug(`[TerraLab3D] main() iniciat a ${new Date().toISOString()}`);
  const container = document.getElementById("scene-container");
  if (!container) {
    console.error("[TerraLab3D] #scene-container not found");
    return;
  }

  // 1. Create subsystems. The bridge connects after all listeners are wired so
  // the initial celestial transform and resource catalogue cannot be lost.
  const sceneHost = new ThreeSceneHostImpl();
  const bridge = new WebSocketBridge();
  const resourceManager = new ResourceManager(bridge);
  const cameraRig = new CameraRigImpl(sceneHost.camera);
  const renderLoop = new RenderLoopImpl();
  const diagnostics = new DiagnosticsOverlay();

  // Phase 3.5: Navigation world and terrain
  const navigationWorld = new NavigationWorld();
  const groundFollower = new GroundFollower();
  // This anchor belongs to the persistent resident DEM, not to the live
  // observer position reported by the aircraft/HUD.
  let terrainWorldAnchor: TerrainWorldAnchor | null = null;
  let terrainWorldHeightOffsetM = 0;
  let pendingRelocation: { lat: number; lon: number; height: number } | null = null;

  const resourceManagerModal = new ResourceManagerModal(resourceManager);

  let skyPage: SkyPage;
  const shell = new Shell({
    onPageHidden: id => { if (id === "sky") skyPage?.pauseEphemerides(); },
    onPageShown: id => { if (id === "sky") skyPage?.resumeDiscovery(); },
    onSetRealtime: (enabled) => {
      timeBar.setRealtimeMode(enabled);
      bridge.sendSetRealtimeMode(enabled);
    },
    onOpenResourceManager: () => resourceManagerModal.open(),
  });
  shell.mount(container);

  // 1.5. Sky environment
  const atmosphereRenderer = new AtmosphereRenderer(sceneHost.getCelestialRoot());
  sceneHost.getSolarSystemRenderer().connectDirectionalSky(atmosphereRenderer.getDirectionalSkyUniforms());
  // El fons de l'atmosfera ja pinta el límit geomètric sense inventar una superfície.
  sceneHost.getHorizonLayerRenderer().setVisible(false);
  // Default to true, SkyPage will manage this later
  atmosphereRenderer.setPureColors(false);
  let satelliteOrbitsVisible = false;
  let enabledSatelliteSystems: readonly string[] = ["mars", "jupiter", "saturn", "uranus", "neptune", "pluto"];
  let latestSimulationTimeIso = new Date().toISOString();
  let lastEventSearchKey = "";
  const representativeOrbitBody: Readonly<Record<string, { bodyId: string; intervalDays: number }[]>> = {
    mars: [{ bodyId: "naif-401", intervalDays: 0.4 }, { bodyId: "naif-402", intervalDays: 1.5 }],
    jupiter: [{ bodyId: "naif-501", intervalDays: 2 }, { bodyId: "naif-502", intervalDays: 4 }, { bodyId: "naif-503", intervalDays: 7 }, { bodyId: "naif-504", intervalDays: 17 }],
    saturn: [{ bodyId: "naif-606", intervalDays: 16 }, { bodyId: "naif-605", intervalDays: 5 }, { bodyId: "naif-604", intervalDays: 3 }, { bodyId: "naif-608", intervalDays: 80 }],
    uranus: [{ bodyId: "naif-703", intervalDays: 9 }, { bodyId: "naif-704", intervalDays: 14 }],
    neptune: [{ bodyId: "naif-801", intervalDays: 6 }],
    pluto: [{ bodyId: "naif-901", intervalDays: 7 }],
  };
  const requestRepresentativeOrbits = () => {
    if (!satelliteOrbitsVisible) return;
    for (const system of enabledSatelliteSystems) {
      const orbits = representativeOrbitBody[system];
      if (orbits !== undefined) {
        for (const orbit of orbits) {
          bridge.requestSatelliteOrbit(orbit.bodyId, orbit.intervalDays);
        }
      }
    }
  };
  const selectionController = new CelestialSelectionController();
  let trajectoryConfiguration: TrajectoryConfiguration = {
    enabled: true,
    intervalHours: 24,
    resolution: "detailed",
    horizonMode: "real",
    showTerrainOccluded: true,
    showBelowHorizon: true,
  };
  let trajectoryRequestRevision = 0;
  let lastTrajectoryHorizonKey = "";
  let lastTrajectoryCenterMs = 0;
  let trajectoryNavigationTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTrajectoryObserver: { lat: number; lon: number; eye: number } | null = null;
  let lastStarCatalogVersion: string | null | undefined;
  let earthPage: EarthPage;

  let lastSkyglowMetadata: any = null;
  let lastSkyglowBuffer: Float32Array | null = null;
  let lastSkyEnvironment: SkyEnvironmentSnapshot | null = null;
  let lunarSkyEnabled: boolean = DEFAULT_LUNAR_SKY_ENABLED;
  let lunarSkyEyeMode = true;
  let skyDiagnosticMode = 0;
  function updateVisualStarExtinction(sky: SkyEnvironmentSnapshot): void {
    const visibility = sky.visibility;
    const kV = lunarSkyEyeMode ? eyeAtmosphericExtinction(sky) : visibility.extinctionCoefficient;
    sceneHost.getStarFieldRenderer().updateVisibilityUniforms(
      kV === visibility.extinctionCoefficient ? visibility : {...visibility, extinctionCoefficient: kV},
    );
  }
  function refreshLunarSky(): void {
    const sky = lastSkyEnvironment;
    const lunar = lunarSkyEnabled && lunarSkyEyeMode && skyDiagnosticMode !== 2 && sky?.atmosphereEnabled
      && sceneHost.getSolarSystemRenderer().isSourceShown("moon")
      ? lunarSkyVisualState(sky.lunarSky, sky.twilightFactor, (skyDiagnosticMode === 1 ? 1 : lunarBackgroundZenithReference(sky))) : null;
    atmosphereRenderer.setLunarSky(lunar);
    sceneHost.getStarFieldRenderer().setLunarSky(lunar);
  }

  const selectedTrajectoryTarget = (): ObservableTrajectoryTarget | null => {
    const state = selectionController.getState();
    const target = state.selectedTarget;
    if (target === null) return null;
    const model = buildInspectionModel(state, sceneHost);
    if (target.kind === "solar_system") {
      return {
        objectId: target.bodyId,
        family: target.bodyId.startsWith("naif-") ? "satellite" : "solar_system",
        displayName: model?.displayName ?? target.bodyId,
        bodyId: target.bodyId,
      };
    }
    const rightAscensionDeg = (
      "raDeg" in target && typeof target.raDeg === "number"
        ? target.raDeg
        : Number(model?.fields.raDeg)
    );
    const declinationDeg = (
      "decDeg" in target && typeof target.decDeg === "number"
        ? target.decDeg
        : Number(model?.fields.decDeg)
    );
    if (!Number.isFinite(rightAscensionDeg) || !Number.isFinite(declinationDeg)) return null;
    const family = target.kind === "deep_sky" ? "deep_sky" : target.kind;
    const objectId = target.kind === "coordinate"
      ? `coordinate:${rightAscensionDeg.toFixed(8)}:${declinationDeg.toFixed(8)}`
      : target.kind === "constellation"
        ? `constellation:${target.constellationId}`
        : `${target.kind}:${target.resourceId}:${target.catalogIndex}`;
    return {
      objectId,
      family,
      displayName: model?.displayName ?? objectId,
      rightAscensionDeg,
      declinationDeg,
      frame: target.kind === "constellation" ? "ICRS" : "ICRS/J2000",
    };
  };

  const requestSelectedApparentTrajectory = () => {
    const renderer = sceneHost.getSolarSystemRenderer();
    renderer.setVisibility("trajectories", trajectoryConfiguration.enabled);
    renderer.setApparentTrajectoryHiddenVisible(true);
    renderer.setApparentTrajectoryBelowHorizonVisible(true);
    if (!trajectoryConfiguration.enabled) {
      renderer.clearApparentTrajectory();
      return;
    }
    const observable = selectedTrajectoryTarget();
    if (observable === null) {
      renderer.clearApparentTrajectory();
      skyPage?.updateTrajectoryUnavailable("Selecciona un objecte amb posició disponible.");
      return;
    }
    const center = Date.parse(latestSimulationTimeIso);
    if (!Number.isFinite(center)) return;
    lastTrajectoryCenterMs = center;
    const isSidereal = (
      observable.family === "star"
      || observable.family === "deep_sky"
      || observable.family === "constellation"
      || observable.family === "coordinate"
    );
    const periodSeconds = isSidereal ? 86164.0905 : (trajectoryConfiguration.intervalHours * 3600);
    const halfIntervalMs = (periodSeconds / 2) * 1000;
    const startUtc = new Date(center - halfIntervalMs).toISOString();
    const endUtc = new Date(center + halfIntervalMs).toISOString();
    const requestId = `trajectory:${++trajectoryRequestRevision}:${observable.objectId}`;
    renderer.beginApparentTrajectoryRequest(requestId, observable.objectId);
    skyPage?.updateTrajectoryCalculating(observable.displayName);
    const horizonMode: TrajectoryHorizonMode = (earthPage && !earthPage.isHorizonEnabled()) ? "astronomical" : "real";
    bridge.requestApparentTrajectory(
      requestId,
      observable,
      startUtc,
      endUtc,
      128, // Detailed resolution
      "detailed",
      horizonMode,
    );
  };

  const updateLocalHorizon = (lat: number, lon: number, eye: number, angle: number, moving: boolean) => {
    sceneHost.getHorizonOcclusionState().updateObserver(lat, lon, eye, angle);
    atmosphereRenderer.setGeometricHorizon(angle);
    earthPage.updateGeometricHorizon(angle);
    if (!moving) {
      lastTrajectoryObserver = { lat, lon, eye };
      return;
    }
    const prior = lastTrajectoryObserver;
    const longitudeDelta = prior ? ((lon - prior.lon + 540) % 360) - 180 : 0;
    if (prior && Math.abs(eye - prior.eye) < 25
        && Math.hypot(lat - prior.lat, longitudeDelta * Math.cos(lat * Math.PI / 180)) < 0.001) return;
    lastTrajectoryObserver = { lat, lon, eye };
    if (trajectoryNavigationTimer === null) {
      trajectoryNavigationTimer = setTimeout(() => {
        trajectoryNavigationTimer = null;
        if (trajectoryConfiguration.enabled && selectedTrajectoryTarget() !== null) requestSelectedApparentTrajectory();
      }, 500);
    }
  };

  const readyGalacticResource = (
    resourceId: "sky.milky_way" | "sky.planck_dust" | "sky.milky_way.diffuse",
  ): GalacticTextureResource => {
    const descriptor = resourceManager.getDescriptor(resourceId);
    const state = descriptor?.variants
      .map((variant) => resourceManager.getInstallState(resourceId, variant.id))
      .find((candidate) => candidate.status === "READY");
    if (!descriptor || !state || state.status !== "READY" || state.variantId === null) {
      throw new Error("El recurs encara no està disponible");
    }
    const variant = descriptor.variants.find((candidate) => candidate.id === state.variantId);
    if (!variant) throw new Error("La variant instal·lada no existeix al catàleg");
    const renderWidth = Number(state.manifestData?.renderWidth ?? variant.width ?? 0);
    const renderHeight = Number(state.manifestData?.renderHeight ?? variant.height ?? 0);
    const version = `${state.variantId}:${state.verifiedAt ?? "ready"}`;
    return {
      resourceId,
      version,
      url: `/managed-galactic-assets/${encodeURIComponent(resourceId)}?variant=${encodeURIComponent(state.variantId)}&v=${encodeURIComponent(version)}`,
      width: renderWidth,
      height: renderHeight,
    };
  };

  const installMilkyWayLayers=async()=>{
    const renderer=sceneHost.getGalacticSkyRenderer();
    const results=await Promise.allSettled([
      Promise.resolve().then(()=>renderer.installMilkyWay(readyGalacticResource('sky.milky_way'))),
      Promise.resolve().then(async()=>{
        await renderer.installDiffuse(readyGalacticResource('sky.milky_way.diffuse'));
        observationHUD.setDiffuseCredit(true);
      }),
    ]);
    if(results.every(result=>result.status==='rejected'))throw new Error('No hi ha cap fons de Via Làctia instal·lat');
  };

  // 2. Prepare UI pages
  let observationController: ObservationModeController | null = null;
  let measurementController: MeasurementController | null = null;
  let constellationController: ConstellationController | null = null;
  let currentNavMode: NavigationMode = "walk";
  // Pas 7.3 suspès (2026-09-22): les llums terrestres procedimentals no es mostren
  // en mode ordinari fins a disposar de vectorització geogràfica.
  let groundLightsEnabled = false;

  function updateGroundLightsVisibility() {
    // Suspès: forçar desactivació incondicional de la capa visual terrestre.
    // El skyglow atmosfèric (7.1-C) continua independent.
    sceneHost.setGroundLightsEnabled(false);
  }

  const locationPage = new LocationPage({
    onRelocate: (lat, lon, height) => {
      cameraRig.cancelGotoFlight();
      pendingRelocation = { lat, lon, height };
      bridge.sendSetObserverLocation(lat, lon, height);
    },
    onSetRealtime: (enabled) => {
      timeBar.setRealtimeMode(enabled);
      bridge.sendSetRealtimeMode(enabled);
    },
    onOffsetDay: (offsetDays) => bridge.sendRequestOffsetDay(offsetDays),
    onSetDate: (dateIso) => bridge.sendSetSimulationTime(dateIso),
    onToggleNavigationMode: () => cameraRig.toggleNavigationMode(),
    onResetToOrigin: () => cameraRig.resetToOrigin(),
    // Phase 4: Overlay toggles
    onOverlayToggle: (key, visible) => {
      sceneHost.setOverlayVisibility(key as keyof OverlayVisibility, visible);
    },
    onHudToggle: (visible) => {
      locationHUD.setVisible(visible);
    },
    onObservationModeChanged: (mode) => observationController?.requestMode(mode),
  });
  const locContainer = shell.getPageContainer("location");
  if (locContainer) locationPage.mount(locContainer);

  let pendingEventFocus: { instant: number; bodyId: string; members: readonly EphemerisFocusMember[]; expires: number } | null = null;
  skyPage = new SkyPage(bridge, resourceManager, {
    onGoToEphemeris: (utc, bodyId, event) => {
      if (bridge.state !== "connected") return;
      pendingEventFocus = bodyId ? { instant: Date.parse(utc), bodyId, members: ephemerisFocusMembers(event),
        expires: performance.now() + 20_000 } : null;
      // Conserva l'instant de l'esdeveniment fins que l'usuari reprengui el rellotge.
      timeBar.setTimePlaying(false);
      timeBar.showJumpTime(utc);
      bridge.sendSetSimulationTime(utc);
    },
    useTerrainForTonight: () => earthPage?.isHorizonEnabled() ?? true,
    onManageResource: resourceId => resourceManagerModal.open(resourceId),
    onSearchSelected: (selection) => {
      console.log("MGP: [main.ts] [onSearchSelected]", selection);
      const target = fromSearchResult(selection as any);
      if (target) {
        selectionController.select(target, "search");
      }
    },
    onStarLayerToggled: (visible) => sceneHost.getStarFieldRenderer().setVisible(visible),
    onNgcToggled: (visible) => sceneHost.getDeepSkyRenderer().setVisible(visible),
    onAtmosphereToggled: (enabled) => bridge.sendSetAtmosphereEnabled(enabled),
    onLunarSkyToggled: (enabled) => {
      lunarSkyEnabled = enabled;
      refreshLunarSky();
    },
    onLightPollutionToggled: (enabled) => bridge.sendSetLightPollutionEnabled(enabled),
    onLightPollutionModeChanged: (mode) => bridge.sendSetLightPollutionMode(mode),
    onDiagnosticModeChanged: (mode) => {
      atmosphereRenderer.setDiagnosticMode(mode);
      skyDiagnosticMode = mode;
      refreshLunarSky();
      if (mode === 2 && terrainWorldAnchor) {
        bridge.requestSkyglowSnapshot(terrainWorldAnchor.latitudeDeg, terrainWorldAnchor.longitudeDeg, currentObserverElevationM ?? undefined);
      }
    },
    onRequestInstrumentation: () => {
      console.log("================ INICI INSTRUMENTACIÓ SKYGLOW (7.1-C) ================");
      if (!lastSkyglowMetadata || !lastSkyglowBuffer || !lastSkyEnvironment) {
        console.warn("MGP: No hi ha buffer disponible. El model atmosfèric artificial no s'està aplicant.");
        return;
      }
      const data = lastSkyglowBuffer;
      let minVal = Infinity;
      let maxVal = -Infinity;
      let sum = 0;
      let validCount = 0;
      for (let i = 0; i < data.length; i++) {
        const v = data[i] ?? NaN;
        if (v > 0) {
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
          sum += v;
          validCount++;
        }
      }
      
      console.log("1. Generació i Font (Backend):", {
        viirsSha256: lastSkyglowMetadata.sourceSha256,
        modelVersio: lastSkyglowMetadata.version
      });
      console.log("2. Emplaçament configurat:", {
        lat: terrainWorldAnchor?.latitudeDeg,
        lon: terrainWorldAnchor?.longitudeDeg,
        elevation: currentObserverElevationM
      });
      console.log("3. Dades rebudes (Buffer Frontend):", {
        unitat: "relative_uncalibrated (No confondre amb nW/cm²/sr absolut)",
        totalFloats: data.length,
        mostresValides: validCount
      });
      
      const shaderState = atmosphereRenderer.getInstrumentationState();
      console.log("4. Estat del Renderer i Uniforms (WebGL Shader Input):", {
        u_diagnosticMode: shaderState.diagnosticMode,
        u_lightPollutionEnabled: shaderState.lightPollutionEnabled,
        u_atmosphereEnabled: shaderState.atmosphereEnabled,
        texturePresent: shaderState.hasSkyglowTexture,
        u_skyglowElevations: shaderState.skyglowElevations,
        u_artificialBrightnessFallback: shaderState.artificialBrightnessFallback,
        modeVigentUI: lastSkyEnvironment.lightPollutionMode
      });
      
      if (shaderState.skyglowElevations === 0 && shaderState.hasSkyglowTexture) {
        console.warn("El camp direccional del Pas 7.1-C es mostra en el diagnòstic «Només artificial».");
      }
      
      if (validCount > 0) {
        const meanVal = sum / validCount;
        const sorted = new Float32Array(data).filter(v => v > 0).sort();
        const p99 = sorted[Math.floor(sorted.length * 0.99)];
        console.log(`5. Distribució Numèrica: Mín=${minVal.toExponential(2)}, Màx=${maxVal.toExponential(2)}, Mitjana=${meanVal.toExponential(2)}, P99=${p99?.toExponential(2) ?? "—"}`);
      }
      
      console.log("6. Lectura WebGL (GPU): [PENDENT]. No s'ha implementat readPixels per a obtenir el color final després del mapa de tons (requereix readPixels del framebuffer i no podem aturar el bucle principal a voluntat).");
      
      console.log("7. Simulació JavaScript (Estimació prèvia a la GPU):");
      const zenitAprox = data[data.length - 1];
      if (validCount > 0 && zenitAprox !== undefined) {
        const tf = lastSkyEnvironment.twilightFactor;
        const contribLineal = zenitAprox * tf;
        console.log(`  - Mostra direccional (prop del zenit): ${zenitAprox.toExponential(2)}`);
        console.log(`  - Factor de crepuscle (twilightFactor): ${tf.toFixed(4)}`);
        console.log(`  - Aportació lineal al shader abans de mapa de tons i colors: ${contribLineal.toExponential(2)}`);
        if (contribLineal > 1.0) {
            console.log("  -> ADVERTIMENT: El càlcul estimat supera 1.0. Això suggereix que el shader (que aplica un clamp a 1.0 abans del mapa de tons) està saturant l'aportació i destruint el gradient.");
        }
      }
      
      console.log("================ FI INSTRUMENTACIÓ SKYGLOW ================");
    },
    onBortleClassChanged: (bortle) => bridge.sendSetBortleClass(bortle),
    onMagnitudeLimitChanged: (mag) => bridge.sendSetManualMagnitudeLimit(mag),
    onPureColorsToggled: (pure) => atmosphereRenderer.setPureColors(pure),
    onSolarSystemVisibilityChanged: (part, visible) => {
      const solarRenderer = sceneHost.getSolarSystemRenderer();
      solarRenderer.setVisibility(part, visible);
      if (part === "system" || part === "sun" || part === "moon") {
        const sun = solarRenderer.isSourceShown("sun");
        const moon = solarRenderer.isSourceShown("moon");
        atmosphereRenderer.setSolarGlowVisible(sun);
        refreshLunarSky();
        sceneHost.getLightingController().setDirectSourcesVisible(sun, moon);
      }
      if (part === "orbits") {
        satelliteOrbitsVisible = visible;
        requestRepresentativeOrbits();
      }
    },
    onTrajectoryConfigurationChanged: (configuration) => {
      trajectoryConfiguration = configuration;
      sceneHost.getSolarSystemRenderer().setApparentTrajectoryHiddenVisible(
        configuration.showTerrainOccluded,
      );
      sceneHost.getSolarSystemRenderer().setApparentTrajectoryBelowHorizonVisible(
        configuration.showBelowHorizon,
      );
      requestSelectedApparentTrajectory();
    },
    onTrajectoryPresentationChanged: (showTerrainOccluded, showBelowHorizon) => {
      trajectoryConfiguration = {
        ...trajectoryConfiguration,
        showTerrainOccluded,
        showBelowHorizon,
      };
      sceneHost.getSolarSystemRenderer().setApparentTrajectoryHiddenVisible(showTerrainOccluded);
      sceneHost.getSolarSystemRenderer().setApparentTrajectoryBelowHorizonVisible(showBelowHorizon);
    },
    onMoonSurfaceToggled: (enabled) => {
      sceneHost.getSolarSystemRenderer().setMoonSurfaceEnabled(enabled);
    },
    onSatelliteSystemsChanged: (systems) => {
      enabledSatelliteSystems = [...systems];
      bridge.setSatelliteSystems(systems);
      requestRepresentativeOrbits();
    },
    onSatelliteLodChanged: (mode) => {
      sceneHost.getSolarSystemRenderer().setSatelliteLodMode(mode);
    },
    onSatelliteLabelsToggled: (enabled) => {
      sceneHost.getSolarSystemLabels().setSatelliteLabelsEnabled(enabled);
    },
    onShadowQualityChanged: (quality) => {
      sceneHost.getLightingController().setShadowQuality(quality);
    },
    onMilkyWayToggled: async (visible) => {
      const renderer = sceneHost.getGalacticSkyRenderer();
      if (visible) await installMilkyWayLayers();
      renderer.setMilkyWayVisible(visible);
    },
    onPlanckDustToggled: async (visible) => {
      const renderer = sceneHost.getGalacticSkyRenderer();
      if (visible) await renderer.installPlanckDust(readyGalacticResource("sky.planck_dust"));
      renderer.setPlanckDustVisible(visible);
    },
  });
  const skyContainer = shell.getPageContainer("sky");
  if (skyContainer) skyPage.mount(skyContainer);

  const autoInstallMilkyWay = async () => {
    try {
      const renderer = sceneHost.getGalacticSkyRenderer();
      await installMilkyWayLayers();
    } catch {
      // not ready yet
    }
  };
  resourceManager.subscribeCatalog(() => {
    void autoInstallMilkyWay();
  });
  void autoInstallMilkyWay();

  earthPage = new EarthPage({
    onHorizonSettings: (settings) => {
      sceneHost.getHorizonOcclusionState().setEnabled(settings.enabled);
      bridge.sendHorizonSettings(settings);
      trajectoryConfiguration = {
        ...trajectoryConfiguration,
        horizonMode: settings.enabled ? "real" : "astronomical",
      };
      if (trajectoryConfiguration.enabled && selectedTrajectoryTarget() !== null) {
        requestSelectedApparentTrajectory();
      }
    },
    onRegenerate: (settings) => {
      sceneHost.getHorizonOcclusionState().setEnabled(settings.enabled);
      bridge.sendHorizonSettings(settings);
      bridge.recalculateHorizon();
    },
    onCancel: () => bridge.cancelHorizon(),
    onSurfaceModeChanged: (mode) => bridge.sendSurfaceMode(mode),
    onGroundLightsChanged: (config) => {
      groundLightsEnabled = config.enabled;
      updateGroundLightsVisibility();
      sceneHost.setGroundLightsDiagnosticOnly(config.diagnosticOnly);
      bridge.sendGroundLightsConfig(config);
    },
  });
  const earthContainer = shell.getPageContainer("earth");
  if (earthContainer) earthPage.mount(earthContainer);

  const toolsPage = new ToolsPage({
    onCapture: watermark => downloadSceneCapture(
      sceneHost.renderer.domElement, () => sceneHost.renderFrame(), watermark,
    ),
    onOpenResourceManager: () => resourceManagerModal.open(),
    onMeasurementTool: (kind) => {
      if (kind) constellationController?.setEditing(false);
      measurementController?.setTool(kind);
    },
    onUndo: () => measurementController?.undo(),
    onRedo: () => measurementController?.redo(),
    onDelete: () => measurementController?.deleteSelected(),
    onClear: () => measurementController?.clear(),
    onTrackingChanged: (enabled) => measurementController?.setTrackingEnabled(enabled),
    onConstellationCreate: () => constellationController?.create(),
    onConstellationSelect: (constellationId) => constellationController?.select(constellationId),
    onConstellationRename: (name) => constellationController?.renameSelected(name),
    onConstellationEditingChanged: (enabled) => {
      if (enabled) measurementController?.setTool(null);
      constellationController?.setEditing(enabled);
    },
    onConstellationShowAll: (visible) => constellationController?.setShowAll(visible),
    onConstellationNewStroke: () => constellationController?.newStroke(),
    onConstellationFinish: () => constellationController?.finish(),
    onConstellationUndo: () => constellationController?.undo(),
    onConstellationRedo: () => constellationController?.redo(),
    onConstellationDelete: () => constellationController?.deleteSelected(),
    onConstellationClear: () => constellationController?.clear(),
  });
  const toolsContainer = shell.getPageContainer("tools");
  if (toolsContainer) toolsPage.mount(toolsContainer);

  const starTrailRenderer = new StarTrailLayerRendererImpl(
    sceneHost.getCelestialRoot(),
    sceneHost.getStarFieldRenderer(),
    sceneHost.camera,
    sceneHost.renderer,
  );

  const scrubPresentation = new TimelineScrubPresentation();
  const timeBar = new TimeBar(bridge, active => {
    if (active) {
      pendingEventFocus = null;
      scrubPresentation.begin();
      focusTrackingController.finishSolarSystemAcquisition();
    } else {
      scrubPresentation.finish();
    }
    skyPage.setTimelineScrubbing(active);
  });
  timeBar.mount(shell.getTimelineContainer());

  const locationHUD = new LocationHUD({
    onCenter: () => {
       const state = selectionController.getState();
       if (state.selectedTarget) {
         const resolved = trackingResolver.resolve(state.selectedTarget);
         if (resolved) {
           cameraRig.animateTo(resolved.azimuthDeg, resolved.altitudeDeg, cameraRig.pose().horizontalFovDeg, 600);
         }
       }
    },
    onFollow: () => {
       const state = selectionController.getState();
       if (state.selectedTarget) {
         focusTrackingController.startTracking(state.selectedTarget);
         const model = buildInspectionModel(state, sceneHost);
         locationHUD.updateInspection(model, true);
       }
    },
    onRelease: () => {
       focusTrackingController.stopTracking();
       const state = selectionController.getState();
       if (state.selectedTarget) {
         const model = buildInspectionModel(state, sceneHost);
         locationHUD.updateInspection(model, false);
       }
    },
    onClear: () => {
       selectionController.clearSelection();
    },
  });
  locationHUD.attachEphemerisCard(new BodyEphemerisCard(bridge));


  // ─── Picking Initialization (Pas 6) ──────────────────────────────
  const celestialTransformState = new CelestialTransformState();
  sceneHost.setCelestialTransformState(celestialTransformState);
  starTrailRenderer.setTransformState(celestialTransformState);

  const gestureRouter = new PointerGestureRouter();

  let currentSkyVisibilityState: any = null;

  const starPickProvider = new StarPickProvider({
    camera: sceneHost.camera,
    transformState: celestialTransformState,
    renderer: sceneHost.renderer,
    worldRoot: sceneHost.getWorldRoot(),
    getStarResources: () => sceneHost.getStarFieldRenderer().getResources(),
    getMagnitudeLimit: () => sceneHost.getStarFieldRenderer().getMagnitudeLimit(),
    getSkyVisibilityState: () => sceneHost.getStarFieldRenderer().getVisibilityState() ?? currentSkyVisibilityState,
    getPointScale: () => sceneHost.getStarFieldRenderer().getPointScale(),
    usesNakedEyeResponse: () => sceneHost.getStarFieldRenderer().usesNakedEyeResponse(),
    usesVisualMagnitude: () => sceneHost.getStarFieldRenderer().usesVisualMagnitude(),
    getCameraPresentation: () => sceneHost.getStarFieldRenderer().getCameraPresentation(),
    isStarLayerVisible: () => sceneHost.getStarFieldRenderer().visible,
    isResourcePickable: resourceId => sceneHost.getStarFieldRenderer().isResourcePickable(resourceId),
    horizonOcclusionState: sceneHost.getHorizonOcclusionState(),
  });
  const solarSystemPickProvider = new SolarSystemPickProvider({
    camera: sceneHost.camera,
    getViewportRect: () => sceneHost.renderer.domElement.getBoundingClientRect(),
    getPickableBodies: () => sceneHost.getSolarSystemRenderer().getPickableBodies(),
  });
  const deepSkyPickProvider = new DeepSkyPickProvider({
    camera: sceneHost.camera,
    transformState: celestialTransformState,
    renderer: sceneHost.renderer,
    deepSkyRenderer: sceneHost.getDeepSkyRenderer(),
    getSkyVisibilityState: () => currentSkyVisibilityState,
    isDeepSkyLayerVisible: () => sceneHost.getDeepSkyRenderer().visible,
    horizonOcclusionState: sceneHost.getHorizonOcclusionState(),
  });
  const constellationPickProvider = new ConstellationPickProvider({
    camera: sceneHost.camera,
    renderer: sceneHost.getConstellationLayerRenderer(),
    getViewportRect: () => sceneHost.renderer.domElement.getBoundingClientRect(),
  });
  const pickProvider = new CelestialPickProvider({
    starPicker: starPickProvider,
    solarSystemPicker: solarSystemPickProvider,
    deepSkyPicker: deepSkyPickProvider,
    constellationPicker: constellationPickProvider,
  });

  const pickingController = new ScenePickingController({
    gestureRouter,
    pickProvider,
    selectionController,
    onPointingRequested:target=>observationController?.gotoTarget(target),
    resolveCallback: (reqId, gen, resId, resVer, catIdx, purpose) => {
      bridge.sendResolveStarPick(reqId, gen, resId, resVer, catIdx, purpose);
    },
  });

  // Tracking (Pas 12)
  const trackingResolver = new TrackingTargetResolver();
  trackingResolver.updateCelestialTransform(celestialTransformState);
  trackingResolver.updateSolarSystemRenderer(sceneHost.getSolarSystemRenderer());
  trackingResolver.updateStarRenderer(sceneHost.getStarFieldRenderer());
  trackingResolver.updateDeepSkyRenderer(sceneHost.getDeepSkyRenderer());
  const focusTrackingController = new FocusTrackingController(cameraRig, trackingResolver);

  const opticsPanel = new OpticsPanelImpl({
    onCameraChanged: camera => observationController?.configureCamera(camera),
    onTelescopeChanged: telescope => observationController?.configureTelescope(telescope),
    onProfileMutation: message => observationController?.mutateProfile(message),
    onManualGoto: (raDeg, decDeg) => observationController?.manualGoto(raDeg, decDeg),
    onSelectedGoto: () => observationController?.gotoTarget(selectionController.getState().selectedTarget),
    onMove: (deltaAzimuthDeg, deltaAltitudeDeg) => cameraRig.orbit(deltaAzimuthDeg, deltaAltitudeDeg),
  });
  opticsPanel.mount(locationPage.getOpticsPanelHost());
  const observationHUD = new ObservationHUD();
  observationHUD.mount(shell.getCanvasContainer());
  observationController = new ObservationModeController(
    bridge, sceneHost, cameraRig, celestialTransformState, trackingResolver, focusTrackingController,
    starTrailRenderer, locationPage, opticsPanel, observationHUD,
  );

  cameraRig.onUserInteraction(() => {
    if(!observationController?.onUserInteraction()) focusTrackingController.stopTracking();
    const selState = selectionController.getState();
    if (selState.selectedTarget) {
      const model = buildInspectionModel(selState, sceneHost);
      locationHUD.updateInspection(model, false);
    }
  });

  selectionController.subscribe((state) => {
    if (state.selectedTarget && !observationController?.isPhotographic()) {
      focusTrackingController.startTracking(state.selectedTarget);
    } else if(!observationController?.isCameraTracking()) {
      focusTrackingController.stopTracking();
    }

    const isTracking = focusTrackingController.getTrackingState() !== "inactive";
    const model = buildInspectionModel(state, sceneHost);
    locationHUD.updateInspection(model, isTracking);
    opticsPanel.updateSelectedTarget(model?.displayName ?? null);

    observationController?.onSelectionChanged(state.selectedTarget);
    constellationController?.setSelectedOfficial(
      state.selectedTarget?.kind === "constellation" ? state.selectedTarget.constellationId : null,
    );
    if (trajectoryConfiguration.enabled) requestSelectedApparentTrajectory();
  });

  // 2. Mount scene + UI
  const canvasContainer = shell.getCanvasContainer();
  
  // Terrain hover tooltip
  const terrainPickProvider = new TerrainPickProvider({
    camera: sceneHost.camera,
    getViewportRect: () => sceneHost.renderer.domElement.getBoundingClientRect(),
    terrainRenderer: sceneHost.getDemTerrainLayerRenderer(),
  });

  const terrainTooltip = document.createElement("div");
  terrainTooltip.style.position = "absolute";
  terrainTooltip.style.pointerEvents = "none";
  terrainTooltip.style.backgroundColor = "rgba(0, 0, 0, 0.7)";
  terrainTooltip.style.color = "white";
  terrainTooltip.style.padding = "4px 8px";
  terrainTooltip.style.borderRadius = "4px";
  terrainTooltip.style.fontSize = "12px";
  terrainTooltip.style.fontFamily = "'Roboto', sans-serif";
  terrainTooltip.style.display = "none";
  terrainTooltip.style.zIndex = "1000";
  terrainTooltip.style.boxShadow = "0 2px 4px rgba(0,0,0,0.5)";
  document.body.appendChild(terrainTooltip);

  gestureRouter.onHover((x, y) => {
    const terrainHit = terrainPickProvider.hover(x, y);
    if (terrainHit) {
      console.log(`MGP: Terrain hover HIT! classId: ${terrainHit.classId}, label: ${terrainHit.label}`);
      terrainTooltip.style.display = "block";
      terrainTooltip.style.left = `${x + 15}px`;
      terrainTooltip.style.top = `${y + 15}px`;
      terrainTooltip.textContent = `${terrainHit.classId}: ${terrainHit.label}`;
    } else {
      terrainTooltip.style.display = "none";
    }
  });
  
  gestureRouter.onHoverClear(() => {
    terrainTooltip.style.display = "none";
  });

  sceneHost.mount(canvasContainer);
  diagnostics.mount(canvasContainer);
  locationHUD.mount(canvasContainer);
  cameraRig.attach(sceneHost.renderer.domElement);
  const terrainGotoController = new TerrainGotoController({
    canvas: sceneHost.renderer.domElement,
    menuParent: canvasContainer,
    camera: sceneHost.camera,
    getTerrainMeshes: () => sceneHost.getDemTerrainLayerRenderer().getGotoTargetMeshes(),
    getTerrainWorldAnchor: () => terrainWorldAnchor,
    onGoto: (destination) => {
      if (!cameraRig.gotoFlightTo(
        destination.eastM,
        destination.northM,
        destination.terrainUpM,
      )) {
        terrainGotoController.reportFailure("Goto indisponible. El trajecte requereix cobertura DEM i una altura de vol accessible.");
      }
    },
  });
  cameraRig.onGotoFailure(message => terrainGotoController.reportFailure(message));
  gestureRouter.attach(sceneHost.renderer.domElement);
  pickingController.mount(canvasContainer);
  measurementController = new MeasurementController({
    canvas: sceneHost.renderer.domElement,
    camera: sceneHost.camera,
    bridge,
    cameraRig,
    gestureRouter,
    renderer: sceneHost.getMeasurementLayerRenderer(),
    presentDocument: (snapshot) => sceneHost.presentMeasurements(snapshot),
    toolsPage,
    isTrackingEnabled: () => toolsPage.isTrackingEnabled(),
    getTrackingQuaternion: () => sceneHost.getCelestialSphereQuaternion(),
  });
  constellationController = new ConstellationController({
    canvas: sceneHost.renderer.domElement,
    bridge,
    cameraRig,
    gestureRouter,
    starPicker: starPickProvider,
    renderer: sceneHost.getConstellationLayerRenderer(),
    toolsPage,
  });

  // Initial resize
  const rect = canvasContainer.getBoundingClientRect();
  cameraRig.resize(rect.width, rect.height);

  // 3. Phase 3.5: Prepare navigation world and wire terrain dependencies
  navigationWorld.prepare(sceneHost.getWorldRoot());
  sceneHost.getLightingController().invalidateShadowGeometry();
  sceneHost.setNavigationWorld(navigationWorld);
  const terrainSampler = navigationWorld.getTerrainSampler();
  cameraRig.setTerrainDependencies(terrainSampler, groundFollower);

  // Ground the camera at origin after terrain is ready
  cameraRig.resetToOrigin();

  // Wire navigation mode changes to UI and bridge
  cameraRig.onNavigationModeChanged((mode) => {
    currentNavMode = mode;
    updateGroundLightsVisibility();
    locationPage.syncNavigationMode(mode);
    if (mode === "walk") terrainGotoController.clearStatus();
    bridge.sendNavigationModeChanged(mode);
  });

  // Wire navigation pose updates (coalesced, not per-frame)
  cameraRig.onNavigationPoseChanged((pose, motion) => {
    bridge.sendCameraPoseChanged(pose, motion);
  });

  // 4. Bridge ↔ Camera wiring
  let lastTerrainFov = cameraRig.pose().horizontalFovDeg;
  cameraRig.onPoseChanged((pose) => {
    bridge.sendCameraChanged(
      pose.azimuthDeg,
      pose.altitudeDeg,
      pose.horizontalFovDeg,
      pose.rollDeg,
    );
    if (Math.abs(lastTerrainFov - pose.horizontalFovDeg) >= 2) {
      lastTerrainFov = pose.horizontalFovDeg;
      bridge.sendCameraPoseChanged(cameraRig.getNavigationPose(), cameraRig.getMotionState());
    }
    // Phase 4: Update FOV for grid LOD switching
    sceneHost.setCurrentFov(pose.horizontalFovDeg);
    observationController?.onScientificPointingChanged(pose);
  });

  (window as any).__setCameraPose = (az: number, alt: number, fov = 60) => {
    focusTrackingController.stopTracking();
    cameraRig.animateTo(az, alt, fov, 0);
  };
  (window as any).__setSimulationTime = (iso: string) => {
    bridge.sendSetSimulationTime(iso);
  };
  (window as any).__setBortle = (bortle: number) => {
    bridge.sendSetLightPollutionEnabled(true);
    bridge.sendSetLightPollutionMode("bortle");
    bridge.sendSetBortleClass(bortle);
  };
  (window as any).__setMilkyWayVisible = async (visible: boolean) => {
    const renderer = sceneHost.getGalacticSkyRenderer();
    if (visible) {
      try {
        await installMilkyWayLayers();
      } catch {}
    }
    renderer.setMilkyWayVisible(visible);
  };
  (window as any).__isDemLoaded = () => {
    return sceneHost.getHorizonOcclusionState().hasDemBackedProfile;
  };
  (window as any).__setHudVisible = (visible: boolean) => {
    locationHUD.setVisible(visible);
    if (!visible) {
      shell.closeDrawer();
    }
  };
  (window as any).__closeDrawer = () => {
    shell.closeDrawer();
  };
  (window as any).__requestTrajectory = () => {
    requestSelectedApparentTrajectory();
  };
  (window as any).__getConstellationController = () => constellationController;
  (window as any).__setConstellationsVisible = (visible: boolean) => {
    sceneHost.getConstellationLayerRenderer().setVisible(visible);
  };
  (window as any).__getSceneHost = () => sceneHost;
  (window as any).__getSelectionController = () => selectionController;
  (window as any).__selectSun = () => {
    selectionController.select({
      kind: "solar_system",
      bodyId: "sun",
    }, "search");
  };
  (window as any).__selectM31 = () => {
    selectionController.select({
      kind: "deep_sky",
      resourceId: "deep_sky.opengc",
      resourceVersion: "v1",
      catalogIndex: 224,
      raDeg: 10.6847,
      decDeg: 41.2687,
    }, "search");
  };
  (window as any).__selectOrion = () => {
    selectionController.select({
      kind: "constellation",
      constellationId: "Ori",
      displayName: "Orion",
      raDeg: 83.82,
      decDeg: -5.39,
      angularRadiusDeg: 15.0,
      frame: "ICRS",
    }, "search");
  };
  (window as any).__selectTarget = (target: any) => {
    selectionController.select(target, "search");
  };

  let currentObserverLatitude = 41.38;
  let currentObserverElevationM: number | null = null;
  let lastStarTrailsState = "idle";
  let lastGroundLightsLat = 0;
  let lastGroundLightsLon = 0;
  let lastGroundLightsRequestTime = 0;
  
  let lastSkyglowLat = 0;
  let lastSkyglowLon = 0;
  let lastSkyglowRequestTime = 0;

  function checkFlightGroundLights(lat: number, lon: number): void {
    const now = performance.now();
    if (now - lastGroundLightsRequestTime < 2000) return;

    const dLat = (lat - lastGroundLightsLat) * 111_139;
    const dLon = (lon - lastGroundLightsLon) * 111_139 * Math.cos(lat * (Math.PI / 180));
    const distM = Math.hypot(dLat, dLon);

    if (distM >= 4_000) {
      lastGroundLightsLat = lat;
      lastGroundLightsLon = lon;
      lastGroundLightsRequestTime = now;
      // bridge.requestGroundLights(lat, lon, 25_000.0, 1); // Suspès
    }
  }

  function checkFlightSkyglow(lat: number, lon: number): void {
    if (atmosphereRenderer.getInstrumentationState().diagnosticMode !== 2) return;
    const now = performance.now();
    if (now - lastSkyglowRequestTime < 2000) return;

    const dLat = (lat - lastSkyglowLat) * 111_139;
    const dLon = (lon - lastSkyglowLon) * 111_139 * Math.cos(lat * (Math.PI / 180));
    const distM = Math.hypot(dLat, dLon);

    if (distM >= 10_000) {
      lastSkyglowLat = lat;
      lastSkyglowLon = lon;
      lastSkyglowRequestTime = now;
      bridge.requestSkyglowSnapshot(lat, lon, currentObserverElevationM ?? undefined);
    }
  }

  const temporalSceneCoordinator = new TemporalSceneCoordinator();
  const backendListener: BackendMessageListener = {
    onSetCameraPose(p) {
      cameraRig.animateTo(
        p.azimuthDeg,
        p.altitudeDeg,
        p.horizontalFovDeg,
        p.transitionMs ?? 600,
      );
    },
    onFocusDirection(f) {
      const currentPose = cameraRig.pose();
      cameraRig.animateTo(
        f.azimuthDeg,
        f.altitudeDeg,
        currentPose.horizontalFovDeg,
        f.transitionMs ?? 600,
      );
    },
    onObserverLocationChanged(lat, lon, elevation, heightOffset, effectiveHeight, elevationSource, navigation, angle) {
      currentObserverLatitude = lat;
      currentObserverElevationM = elevation;
      if (!navigation) {
        // A manual relocation rebuilds the terrain and re-anchors its ENU
        // world. Camera GPS updates must retain that persistent anchor.
        const changedAnchor = terrainWorldAnchor?.latitudeDeg !== lat
          || terrainWorldAnchor.longitudeDeg !== lon || terrainWorldHeightOffsetM !== heightOffset;
        const relocated = pendingRelocation?.lat === lat && pendingRelocation.lon === lon
          && pendingRelocation.height === heightOffset;
        if (relocated) pendingRelocation = null;
        terrainWorldAnchor = { latitudeDeg: lat, longitudeDeg: lon };
        terrainWorldHeightOffsetM = heightOffset;
        if (changedAnchor || relocated) {
          earthPage.clearHorizonProgress();
          cameraRig.resetToOrigin(heightOffset);
        }
        lastGroundLightsLat = lat;
        lastGroundLightsLon = lon;
        lastGroundLightsRequestTime = performance.now();
        lastSkyglowLat = lat;
        lastSkyglowLon = lon;
        lastSkyglowRequestTime = performance.now();
      }
      if (!navigation && pendingRelocation === null) {
        locationPage.updateConfiguredObserverInputs(lat, lon);
        locationPage.notifySuccess();
      }
      locationHUD.updateHUD(lat, lon, elevation, heightOffset, effectiveHeight, elevationSource);
      earthPage.updateObserver(lat, lon, elevation, heightOffset, effectiveHeight, elevationSource);
      // Phase 4: Update observer latitude for celestial equator
      sceneHost.setObserverLatitude(lat);
      // bridge.requestGroundLights(lat, lon, 25_000.0, 1); // Suspès
      
      // Request skyglow on manual relocation
      if (!navigation && atmosphereRenderer.getInstrumentationState().diagnosticMode === 2) {
          bridge.requestSkyglowSnapshot(lat, lon, elevation ?? undefined);
      }
      
      if (angle !== undefined) updateLocalHorizon(lat, lon, effectiveHeight ?? heightOffset + 1.7, angle, navigation);
      if (!navigation && trajectoryConfiguration.enabled) requestSelectedApparentTrajectory();
    },
    onGroundLightsSnapshot(snapshot) {
      // Pas 7.3 suspès: no s'actualitza el renderer visual.
      // Només es publica l'estat informatiu a la UI.
      earthPage.updateGroundLightsStatus({
        totalPoints: snapshot.totalPoints,
        totalProxy: snapshot.totalProxy,
        cellsCount: snapshot.cells.length,
      });
    },
    onNavigationCoordinatesChanged(lat, lon, eye, angle) {
      currentObserverLatitude = lat;
      locationHUD.updateNavigationCoordinates(lat, lon, undefined, eye);
      sceneHost.setObserverLatitude(lat);
      if (eye !== undefined && angle !== undefined) updateLocalHorizon(lat, lon, eye, angle, true);
      checkFlightGroundLights(lat, lon);
      checkFlightSkyglow(lat, lon);
    },
    onLocationError(msg) {
      pendingRelocation = null;
      locationPage.notifyError();
      alert("Error d'ubicació: " + msg);
    },
    onSimulationTimeSnapshot(currentTimeIso, julianDay, lstDeg, sunAltitudes, isRealtime) {
      if (!timeBar.updateState(currentTimeIso, sunAltitudes, isRealtime)) {
        return;
      }
      latestSimulationTimeIso = currentTimeIso;
      locationPage.updateTimeState(currentTimeIso, isRealtime);
      shell.updateRealtimeUI(isRealtime);
      sceneHost.setSiderealTime(lstDeg);
      starTrailRenderer.setCurrentSimulationTime(currentTimeIso);
      const coverage = sceneHost.getSolarSystemRenderer().updateApparentTrajectoryTime(currentTimeIso);
      skyPage.updateTrajectoryCoverage(coverage);
      const isOutside = coverage === "outside_interval";
      if (isOutside && trajectoryConfiguration.enabled && selectedTrajectoryTarget() !== null) {
        requestSelectedApparentTrajectory();
      }
    },
    onStarTrailsSnapshot(snapshot) {
      if (snapshot.state === "running" && lastStarTrailsState !== "running") {
        // Direct the camera view towards the Celestial Pole (Polaris at Az 0°, Alt = lat in North; SCP at Az 180°, Alt = |lat| in South)
        const lat = currentObserverLatitude;
        const az = lat >= 0 ? 0.0 : 180.0;
        const alt = Math.abs(lat);
        const currentPose = cameraRig.pose();
        cameraRig.animateTo(az, alt, currentPose.horizontalFovDeg, 1200);
      }
      lastStarTrailsState = snapshot.state;
      starTrailRenderer.applySnapshot(snapshot);
      const trailMetrics = starTrailRenderer.getMetrics();
      skyPage.updateStarTrailsSnapshot({
        ...snapshot,
        starCount: trailMetrics.starCount,
        segmentCount: trailMetrics.segmentCount,
        gpuBytes: trailMetrics.gpuBytes,
      });
    },
    onStarCatalogStatus(status) {
      observationController?.presentStarCatalog(status);
      if (lastStarCatalogVersion !== undefined && lastStarCatalogVersion !== status.catalogVersion) {
        const selected = selectionController.getState().selectedTarget;
        if (selected?.kind === "star" && selected.resourceId.startsWith("stars:deep:camera")) selectionController.clearSelection();
        observationController?.onStarCatalogChanged();
        starPickProvider.pruneIndices();
      }
      if (status.catalogVersion === null) {
        sceneHost.getStarFieldRenderer().disposeResource("stars:general");
        starPickProvider.disposeIndex("stars:general");
        if (selectionController.getState().selectedTarget?.kind === "star") selectionController.clearSelection();
      }
      lastStarCatalogVersion = status.catalogVersion;
      skyPage.updateStarCatalogStatus(status);
      for (const [id, empty] of [["stars:general", status.effectiveSource === "none"],
        ["stars:deep:camera", status.deepResidentCount === 0]] as const) {
        const resourceId=sceneHost.getStarFieldRenderer().getResource(id)?.resourceId;
        if (empty && resourceId) {
          sceneHost.getStarFieldRenderer().disposeResource(id);
          starPickProvider.disposeIndex(resourceId);
          selectionController.handleResourceEviction(resourceId);
        }
      }
    },
    onSurfaceProgress(msg) {
      console.info("MGP: main.onSurfaceProgress [INICI]");
      console.debug("[main.ts] onSurfaceProgress rebut:", msg);
      if (msg.cleared === true) {
        sceneHost.getDemTerrainLayerRenderer().landCoverManager.clear();
      } else if (msg.globalBounds && msg.resolution) {
        sceneHost.getDemTerrainLayerRenderer().landCoverManager.initGlobalBuffer(
          msg.globalBounds as [number, number, number, number],
          msg.resolution as number
        );
      }
      earthPage.updateTerrainSurface(msg);
      console.info("MGP: main.onSurfaceProgress [FI]");
    },
    onLandCoverLegend(msg) {
      console.info("MGP: main.onLandCoverLegend [INICI]");
      console.debug("[main.ts] onLandCoverLegend rebut:", msg);
      sceneHost.getDemTerrainLayerRenderer().landCoverManager.updateLegend(msg);
      console.info("MGP: main.onLandCoverLegend [FI]");
    },
    onCelestialFrameTransform(generation, matrix3x3, transitionMs) {
      celestialTransformState.update(generation, matrix3x3 as number[], transitionMs);
      observationController?.onScientificPointingChanged(cameraRig.pose());
    },
    onBinaryResourceReady(metadata, bufferPayload) {
      if (metadata.role === "terrain_tile") {
        const terrain = sceneHost.getDemTerrainLayerRenderer();
        if (terrain.applyTileResource(metadata, bufferPayload) && terrain.isActiveShadowTile(metadata.tileKey)) {
          sceneHost.getLightingController().invalidateShadowGeometry();
        }
        return;
      }
      if (metadata.role === "horizon_profile") {
        const horizonState = sceneHost.getHorizonOcclusionState();
        const applied = horizonState.applyBinaryResource(metadata, bufferPayload);
        if (applied) {
          navigationWorld.setTechnicalPresentationVisible(false);
          if (trajectoryConfiguration.enabled && selectedTrajectoryTarget() !== null) {
            requestSelectedApparentTrajectory();
          }
        }
        return;
      }
      if (metadata.role === "terrain_mesh" || metadata.role === "terrain_stream_chunk") {
        const demTerrain = sceneHost.getDemTerrainLayerRenderer();
        if (demTerrain.applyBinaryResource(metadata, bufferPayload)) {
          if (metadata.role === "terrain_mesh" && metadata.cleared === true) earthPage.clearTerrainProgress();
          earthPage.updateVisibleTerrain(demTerrain.getWideTerrainRadiusM());
          sceneHost.getLightingController().invalidateShadowGeometry();
          navigationWorld.setDemTerrainMesh(
            demTerrain.getNavigationMesh(),
            demTerrain.getNavigationSampling(),
          );
          navigationWorld.setStreamingDemTerrainMeshes(
            demTerrain.getStreamingNavigationLayers(),
          );
        }
        return;
      }
      if (metadata.role === "skyglow_snapshot" || metadata.role === "skyglow_angular_buffer") {
        lastSkyglowMetadata = metadata;
        const radLayout = metadata.bufferLayout?.radianceBuffer;
        if (radLayout) {
            lastSkyglowBuffer = new Float32Array(bufferPayload, radLayout.offset, radLayout.length / 4);
        } else {
            // Fallback backward compatibility just in case
            lastSkyglowBuffer = new Float32Array(bufferPayload);
        }
        atmosphereRenderer.updateSkyglowBuffer(metadata as any, bufferPayload);
        return;
      }
      if (metadata.role === "land_cover_tile") {
        console.info("MGP: main.onBinaryResourceReady.land_cover_tile [INICI]");
        console.debug("[main.ts] onBinaryResourceReady: land_cover_tile rebut!", metadata);
        sceneHost.getDemTerrainLayerRenderer().landCoverManager.addTile({
          ...metadata,
          tileKey: metadata.tileKey || metadata.resourceId || "land_cover_tile",
          data: new Uint16Array(bufferPayload),
        } as any);
        console.info("MGP: main.onBinaryResourceReady.land_cover_tile [FI]");
        return;
      }
      if (metadata.role === "solar_system_orbit") {
        sceneHost.getSolarSystemRenderer().registerOrbitResource(metadata, bufferPayload);
        return;
      }
      if (metadata.role === "apparent_trajectory") {
        const solarRenderer = sceneHost.getSolarSystemRenderer();
        solarRenderer.setApparentTrajectoryHiddenVisible(trajectoryConfiguration.showTerrainOccluded);
        solarRenderer.setApparentTrajectoryBelowHorizonVisible(trajectoryConfiguration.showBelowHorizon);
        const accepted = solarRenderer.registerApparentTrajectoryResource(
          metadata,
          bufferPayload,
        );
        if (accepted) {
          solarRenderer.updateApparentTrajectoryTime(latestSimulationTimeIso);
          skyPage.updateTrajectoryResult(metadata);
        }
        return;
      }
      if (metadata.role === "deep_sky_catalog") {
        sceneHost.getDeepSkyRenderer().registerBinaryResource(metadata, bufferPayload);
        return;
      }
      if (!observationController?.acceptsDeepResource(metadata) && metadata.role === "deep_tile") {
        return;
      }
      sceneHost.getStarFieldRenderer().registerBinaryResource(metadata, bufferPayload);
      const resourceId = metadata.resourceId as string;
      const entry = sceneHost.getStarFieldRenderer().getResource(resourceId);
      starPickProvider.pruneIndices();
      if (entry) starPickProvider.buildIndex(resourceId, entry);
      const target = selectionController.getState().selectedTarget;
      if (entry && target?.kind === "star" && (target.resourceId === resourceId && target.resourceVersion !== entry.version ||
        metadata.role==='deep_tile' && target.resourceId.startsWith('stars:deep:camera') && target.resourceId!==resourceId)) {
        selectionController.clearSelection();
      }
    },
    onHorizonStatus(status) {
      earthPage.updateHorizonStatus(status);
      if (
        trajectoryConfiguration.enabled
        && trajectoryConfiguration.horizonMode === "real"
        && (status.phase === "completed" || status.phase === "fallback")
      ) {
        const key = `${status.observerGeneration}:${status.settingsGeneration}:${status.generation}:${status.quality ?? ""}`;
        if (key !== lastTrajectoryHorizonKey) {
          lastTrajectoryHorizonKey = key;
          requestSelectedApparentTrajectory();
        }
      }
    },
    onTerrainStreamStatus(status) {
      earthPage.updateTerrainStreamStatus(status);
    },
    onTerrainTileLayout(layout) {
      const terrain = sceneHost.getDemTerrainLayerRenderer();
      if (terrain.applyTileLayout(layout)) {
        navigationWorld.setTerrainTiles(terrain.getResidentTiles());
        earthPage.updateVisibleTerrain(terrain.getWideTerrainRadiusM());
        sceneHost.getLightingController().invalidateShadowGeometry();
      }
    },
    onObservationSnapshot(snapshot) {
      observationController?.present(snapshot);
      atmosphereRenderer.setObservation(snapshot);
      lunarSkyEyeMode = snapshot.mode === "eye";
      if (lastSkyEnvironment) updateVisualStarExtinction(lastSkyEnvironment);
      sceneHost.getSolarSystemRenderer().setMoonEyeMode(lunarSkyEyeMode);
      refreshLunarSky();
      skyPage.presentObservationMode(snapshot.mode);
    },
    onObservationError(error) {
      observationController?.presentError(error);
    },
    onMeasurementSnapshot(snapshot) {
      measurementController?.present(snapshot);
    },
    onMeasurementError(error) {
      measurementController?.presentError(error);
    },
    onConstellationCatalog(snapshot) {
      constellationController?.presentCatalog(snapshot);
    },
    onConstellationDocument(snapshot) {
      constellationController?.present(snapshot);
    },
    onConstellationError(error) {
      constellationController?.presentError(error);
    },
    onStarPickResolved(msg) {
      if (!msg.star) return;
      pickingController.handleResolveResponse(msg as any);
      // Actualitzar l'Inspector amb la nova info de l'estrella resolta
      const state = selectionController.getState();
      if (state.selectedTarget?.kind === "star" && state.selectedTarget.sourceId === msg.star.sourceId
        && state.selectedTarget.resourceId === msg.star.resourceId
        && state.selectedTarget.catalogIndex === msg.star.catalogIndex) {
         // Re-render
         const model = buildInspectionModel(state, sceneHost);
         // Empeltem algunes dades que venen de msg.star (ex: BP-RP, magnitut refinada, sourceRole)
         if (model && model.fields) {
            model.fields.magnitude = msg.star.magnitude;
            model.fields.bpRp = msg.star.bpRp;
            model.fields.sourceRole = msg.star.sourceRole;
            model.fields.raDeg = msg.star.raDeg;
            model.fields.decDeg = msg.star.decDeg;
         }
          const isTracking = focusTrackingController.getTrackingState() !== "inactive";
          locationHUD.updateInspection(model, isTracking);
       }
    },
    onSkyEnvironmentSnapshot(snapshot) {
      if (lastSkyEnvironment !== null && snapshot.generation < lastSkyEnvironment.generation) return;
      lastSkyEnvironment = snapshot;
      currentSkyVisibilityState = snapshot.visibility;
      atmosphereRenderer.updateEnvironment(snapshot);
      refreshLunarSky();
      sceneHost.getSolarSystemRenderer().updateEnvironment(snapshot);
      updateVisualStarExtinction(snapshot);
      sceneHost.getDeepSkyRenderer().updateVisibilityUniforms(snapshot.visibility);
      sceneHost.getGalacticSkyRenderer().updateEnvironment(snapshot);
      // Passem qualsevol nova UI d'aquí a una funció que pugui actualizar LocationHUD o SkyPage
      (locationHUD as any).updateSkyEnvironment?.(snapshot);
      skyPage.updateSkyEnvironment(snapshot);
    },
    onSolarSystemSnapshot(snapshot) {
      const bridgeBytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
      sceneHost.getSolarSystemRenderer().updateSnapshot(snapshot, bridgeBytes);
      skyPage.updateSolarSystem(snapshot);
      diagnostics.updateSolarSystem(snapshot, sceneHost.getSolarSystemRenderer().metrics());
      trackingResolver.updateSolarSystemSnapshot(snapshot);
    },
    onTemporalSceneState(state) {
      if (!scrubPresentation.accepts(state.authority)
        || !temporalSceneCoordinator.accept(state)) return;
      if (state.authority === "authoritative") scrubPresentation.authoritativeAccepted();

      const solarRenderer = sceneHost.getSolarSystemRenderer();
      const lighting = sceneHost.getLightingController();
      const sky = state.skyEnvironment;

      // One synchronous transaction: no animation frame can observe mixed
      // positions, sky, eclipse photometry and local lights.
      lastSkyEnvironment = sky;
      currentSkyVisibilityState = sky.visibility;
      atmosphereRenderer.updateEnvironment(sky);
      refreshLunarSky();
      solarRenderer.updateEnvironment(sky);
      updateVisualStarExtinction(sky);
      sceneHost.getDeepSkyRenderer().updateVisibilityUniforms(sky.visibility);
      sceneHost.getGalacticSkyRenderer().updateEnvironment(sky);
      lighting.setEclipseAppearance(state.astronomicalEvent.sceneAppearance);

      const nowMs = performance.now();
      const transitionMs = state.authority === "preview" && state.celestialTransform
        ? scrubPresentation.transitionMs(Date.parse(state.simulationTime), nowMs, state.observerGeneration)
        : 0;
      if (state.celestialTransform) {
        const transform = state.celestialTransform;
        celestialTransformState.update(
          transform.generation, transform.matrix3x3, transitionMs, nowMs, transitionMs === 0,
        );
      }
      if (state.siderealTimeDeg !== undefined) sceneHost.setSiderealTime(state.siderealTimeDeg);
      if (state.authority === "preview") {
        solarRenderer.updatePreviewSnapshot(state.solarSystem, transitionMs, nowMs);
      } else {
        solarRenderer.updateSnapshot(state.solarSystem, 0, nowMs, state.scrubFinal);
        solarRenderer.updateEventSnapshot(state.astronomicalEvent);
        skyPage.updateSolarSystem(state.solarSystem);
        trackingResolver.updateSolarSystemSnapshot(state.solarSystem);
        // Centra amb les posicions del nou instant, no amb les del cel anterior.
        const focus = pendingEventFocus;
        if (focus && performance.now() > focus.expires) pendingEventFocus = null;
        else if (focus && Date.parse(state.simulationTime) === focus.instant) {
          pendingEventFocus = null;
          const primary = { kind: "solar_system", bodyId: focus.bodyId } as const;
          selectionController.select(primary, "search");
          if (focus.members.length > 1) focusTrackingController.startGroupTracking(primary, focus.members);
        }
      }
      const appliedLighting = lighting.applySnapshot(
        state.lightingEnvironment,
        0,
        nowMs,
        state.authority,
      );
      if (appliedLighting) diagnostics.updateLighting(state.lightingEnvironment, lighting.metrics());

      if (state.celestialTransform) observationController?.onScientificPointingChanged(cameraRig.pose());
      // Sincronitzar la UI des de la transacció atòmica sense esperar snapshots legacy
      skyPage.updateSkyEnvironment(sky);
      locationHUD.updateAstronomicalEvent(state.astronomicalEvent);
    },
    onAstronomicalEventSnapshot(snapshot) {
      sceneHost.getSolarSystemRenderer().updateEventSnapshot(snapshot);
      sceneHost.getLightingController().setEclipseAppearance(snapshot.sceneAppearance);
      locationHUD.updateAstronomicalEvent(snapshot);
      const eventType = snapshot.solar.classification !== "none"
        ? "solar"
        : snapshot.lunar.classification !== "none" ? "lunar" : null;
      if (eventType !== null) {
        const timestamp = Date.parse(snapshot.timestampUtc);
        const dayKey = `${eventType}:${snapshot.observerGeneration}:${snapshot.timestampUtc.slice(0, 10)}`;
        if (Number.isFinite(timestamp) && dayKey !== lastEventSearchKey) {
          lastEventSearchKey = dayKey;
          bridge.requestEventSearch(
            `event:${dayKey}`,
            eventType,
            new Date(timestamp - 12 * 3_600_000).toISOString(),
            new Date(timestamp + 12 * 3_600_000).toISOString(),
          );
        }
      }
    },
    onEventSearchResult(result) {
      locationHUD.updateEventSearchResult(result);
    },
    onAngularSeparationResult(result) {
      locationHUD.updateAngularSeparation(result);
    },
    onMoonSurfaceResource(resource) {
      const moonMetrics = sceneHost.getSolarSystemRenderer().configureMoonSurface(
        resource,
        sceneHost.renderer.capabilities.maxTextureSize,
      );
      skyPage.updateMoonSurfaceResource(resource, moonMetrics.selectedResource);
    },
    onPlanetTextureManifest(manifest) {
      sceneHost.getSolarSystemRenderer().configurePlanetTextures(
        manifest,
        sceneHost.renderer.capabilities.maxTextureSize,
      );
    },
    onSolarSystemCatalogManifest(manifest) {
      sceneHost.getSolarSystemRenderer().configureSatelliteCatalog(manifest);
      sceneHost.getSolarSystemLabels().configureSatelliteCatalog(manifest);
      skyPage.updateSatelliteCatalog(manifest);
    },
    onShutdownRequested() {
      renderLoop.stop();
      cameraRig.detach();
      measurementController?.dispose();
      constellationController?.dispose();
      gestureRouter.dispose();
      terrainGotoController.dispose();
      navigationWorld.dispose();
      atmosphereRenderer.dispose();
      if (trajectoryNavigationTimer !== null) clearTimeout(trajectoryNavigationTimer);
      observationController?.dispose();
      observationHUD.dispose();
      opticsPanel.dispose();
      atmosphereRenderer.dispose();
      sceneHost.dispose();
      diagnostics.dispose();
      locationPage.dispose();
      skyPage.dispose();
      earthPage.dispose();
      toolsPage.dispose();
      resourceManagerModal.dispose();
      locationHUD.dispose();
      bridge.dispose();
    },
  };

  bridge.addMessageListener(backendListener);

  // 5. Bridge state → diagnostics
  bridge.addStateListener(diagnostics);
  bridge.addStateListener({
    onBridgeStateChanged(state) {
      if (state === "connected") {
        bridge.setSatelliteSystems([...enabledSatelliteSystems]);
        diagnostics.updateSession(bridge.sessionId);
      } else {
        pendingEventFocus = null;
        scrubPresentation.reset();
      }
    }
  });

  bridge.connect();

  // 6. Render loop with deltaTime for navigation
  let fpsUpdateAccum = 0;
  let performanceUpdateAccum = 0;
  let hudUpdateAccum = 0;
  renderLoop.start((timestampMs: number) => {
    // Phase 3.5: Update navigation physics
    cameraRig.updateNavigation(timestampMs);

    // Avançar les interpolacions visuals (SolarSystem, Stars, DeepSky, StarTrails)
    sceneHost.updateVisualState(timestampMs);
    starTrailRenderer.update(timestampMs);

    // Actualitza el seguiment automàtic de càmera utilitzant l'estat visual ja interpolat
    observationController?.updateTracking();
    focusTrackingController.update();

    // Aplica les matrius finals de càmera
    cameraRig.updateMatrices();

    // Renderitza el frame (WebGL)
    sceneHost.renderFrame();

    // Actualitza el marker de selecció sobre la geometria ja calculada
    pickingController.updateMarker(sceneHost.camera, trackingResolver, focusTrackingController.getGroupMembers());

    // Update FPS display at ~1 Hz
    fpsUpdateAccum += 1;
    if (fpsUpdateAccum >= 30) {
      fpsUpdateAccum = 0;
      diagnostics.updateFps(renderLoop.fps, renderLoop.frameMetrics);
    }

    performanceUpdateAccum += 1;
    if (performanceUpdateAccum >= 300) {
      performanceUpdateAccum = 0;
      const frames = renderLoop.frameMetrics;
      const solar = sceneHost.getSolarSystemRenderer().metrics();
      const galactic = sceneHost.getGalacticSkyRenderer().metrics();
      const lighting = sceneHost.getLightingController().metrics();
      const navigation = navigationWorld.metrics();
      const rendererInfo = sceneHost.renderer.info;
      const horizon = sceneHost.getHorizonOcclusionState().metrics();
      const horizonLayer = sceneHost.getHorizonLayerRenderer().metrics();
      bridge.sendPerformanceMetrics({
        frameMsP50: frames.p50Ms,
        frameMsP95: frames.p95Ms,
        frameSampleCount: frames.sampleCount,
        solarSystemEntityBuildCount: solar.entityBuildCount,
        solarBodyGeometryBuildCount: solar.geometryBuildCount,
        solarBodyMaterialBuildCount: solar.materialBuildCount,
        solarSystemMaterialBuildCount: solar.materialBuildCount,
        solarSystemSnapshotApplyCount: solar.snapshotApplyCount,
        solarSystemStaleSnapshotCount: solar.staleSnapshotCount,
        solarSystemBridgeBytes: solar.lastBridgeBytes,
        planetTextureLoadCount: solar.planetTextureLoadCount,
        planetTextureUploadBytes: solar.planetTextureUploadBytes,
        satelliteCatalogCount: solar.satellites.catalogCount,
        satelliteStateCountPerTick: solar.satellites.stateCount,
        ringGeometryBuildCount: solar.rings.geometryBuildCount,
        ringMaterialBuildCount: solar.rings.materialBuildCount,
        orbitGeometryBuildCount: solar.orbits.geometryBuildCount,
        orbitBridgeBytes: solar.orbits.bridgeBytes,
        trajectoryGeometryBuildCount: solar.trajectories.geometryBuildCount,
        trajectoryMaterialBuildCount: solar.trajectories.materialBuildCount,
        trajectoryResourceApplyCount: solar.trajectories.resourceApplyCount,
        trajectoryStaleResourceCount: solar.trajectories.staleResourceCount,
        trajectoryBridgeBytes: solar.trajectories.bridgeBytes,
        solarTotalityGeometryBuildCount: solar.totality.geometryBuildCount,
        solarTotalityMaterialBuildCount: solar.totality.materialBuildCount,
        galacticGeometryBuildCount: galactic.geometryBuildCount,
        galacticMaterialBuildCount: galactic.materialBuildCount,
        milkyWayTextureLoadCount: galactic.milkyWayTextureLoadCount,
        planckTextureLoadCount: galactic.planckTextureLoadCount,
        galacticStaleTextureCount: galactic.staleTextureCount,
        galacticTextureUploadBytes: galactic.textureUploadBytes,
        galacticActiveTextureCount: galactic.activeTextureCount,
        gpuMemoryEstimateBytes: solar.planetTextureUploadBytes
          + solar.moon.textureUploadBytes
          + solar.rings.textureUploadBytes
          + solar.satellites.catalogCount * 3 * Float32Array.BYTES_PER_ELEMENT * 2
          + solar.orbits.bridgeBytes
          + galactic.textureUploadBytes,
        moonGeometryBuildCount: solar.moon.geometryBuildCount,
        moonMaterialBuildCount: solar.moon.materialBuildCount,
        moonAlbedoTextureLoadCount: solar.moon.albedoTextureLoadCount,
        moonNormalTextureLoadCount: solar.moon.normalTextureLoadCount,
        moonTextureUploadBytes: solar.moon.textureUploadBytes,
        moonBridgeTextureBytes: solar.moon.bridgeTextureBytes,
        sunLightBuildCount: lighting.sunLightBuildCount,
        moonLightBuildCount: lighting.moonLightBuildCount,
        diffuseLightBuildCount: lighting.diffuseLightBuildCount,
        pbrMaterialBuildCount: navigation.pbrMaterialBuildCount,
        sunShadowUpdateCount: lighting.shadow.sunShadowUpdateCount,
        moonShadowUpdateCount: lighting.shadow.moonShadowUpdateCount,
        lightingSnapshotCount: lighting.snapshotApplyCount,
        lightingStaleCount: lighting.staleSnapshotCount,
        lightingBridgeBytes: lighting.lastBridgeBytes,
        rendererRenderCalls: rendererInfo.render.calls,
        rendererMemoryGeometries: rendererInfo.memory.geometries,
        rendererMemoryTextures: rendererInfo.memory.textures,
        shadowMapEstimateBytes: lighting.shadow.shadowMapEstimateBytes,
        shadowOffFrameMsP50: lighting.shadow.timings.off.p50Ms,
        shadowOffFrameMsP95: lighting.shadow.timings.off.p95Ms,
        shadowMediumFrameMsP50: lighting.shadow.timings.medium.p50Ms,
        shadowMediumFrameMsP95: lighting.shadow.timings.medium.p95Ms,
        shadowHighFrameMsP50: lighting.shadow.timings.high.p50Ms,
        shadowHighFrameMsP95: lighting.shadow.timings.high.p95Ms,
        horizonUploadBytes: horizon.horizonUploadBytes,
        horizonTextureBuildCount: horizon.horizonTextureBuildCount,
        horizonGeometryBuildCount: horizonLayer.geometryBuildCount,
        horizonDrawCalls: horizonLayer.activeMeshCount,
        horizonLookupCpuP50: horizon.horizonLookupCpuP50,
        horizonLookupCpuP95: horizon.horizonLookupCpuP95,
      });
    }

    // Project labels only when their camera, viewport, content or scene transform changed.
    sceneHost.updateLabels();

    // Update HUD at ~4 Hz (not every frame)
    hudUpdateAccum += 1;
    if (hudUpdateAccum >= 8) {
      hudUpdateAccum = 0;
      const navPose = cameraRig.getNavigationPose();
      const motionState = cameraRig.getMotionState();

      const terrain = sceneHost.getDemTerrainLayerRenderer();
      if (terrain.getNavigationMesh()) {
        const ground = terrainSampler.sampleGround(navPose.positionEastM, navPose.positionNorthM, navPose.positionUpM);
        const clearanceM = navPose.positionUpM - (ground?.heightM ?? 0);
        if (terrain.updateLocalDetailVisibility(clearanceM)) {
          sceneHost.getLightingController().invalidateShadowGeometry();
        }
      }

      if (terrainWorldAnchor) {
        const geo = projectTerrainCoordinate(
          terrainWorldAnchor,
          navPose.positionEastM,
          navPose.positionNorthM,
        );
        if (geo) {
          locationHUD.updateNavigationCoordinates(
            geo.latitudeDeg,
            geo.longitudeDeg,
            navPose.positionUpM,
          );
          checkFlightGroundLights(geo.latitudeDeg, geo.longitudeDeg);
        }
      }

      locationHUD.updateCameraHUD(navPose, motionState);
      locationPage.updateNavigationState(
        navPose,
        motionState,
        navigationWorld.envelope.readiness,
      );
      const selState = selectionController.getState();
      if (selState.selectedTarget) {
        const isTracking = focusTrackingController.getTrackingState() !== "inactive";
        const model = buildInspectionModel(selState, sceneHost);
        locationHUD.updateInspection(model, isTracking);
      }
    }
  });

  // Diagnostics & debugging handle
  (window as any).__terraLab = {
    cameraRig,
    sceneHost,
    bridge,
    timeBar,
  };

  // 7. Resize handling
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        cameraRig.resize(width, height);
        sceneHost.resize(width, height);
        bridge.sendViewportResized(width, height, window.devicePixelRatio);
      }
    }
  });
  resizeObserver.observe(canvasContainer);

  // 9. Before-unload cleanup
  window.addEventListener("beforeunload", () => {
    resizeObserver.disconnect();
    renderLoop.stop();
    cameraRig.detach();
    measurementController?.dispose();
    constellationController?.dispose();
    gestureRouter.dispose();
    terrainGotoController.dispose();
    navigationWorld.dispose();
    atmosphereRenderer.dispose();
    sceneHost.dispose();
    diagnostics.dispose();
    resourceManagerModal.dispose();
    observationController?.dispose();
    observationHUD.dispose();
    opticsPanel.dispose();
    bridge.dispose();
  });
}

// Run when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", main);
} else {
  main();
}
