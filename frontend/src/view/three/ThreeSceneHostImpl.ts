/**
 * Concrete Three.js scene host with celestialRoot / worldRoot / overlayRoot
 * separation for correct parallax behaviour (Phase 3.5 + Phase 4).
 *
 * World conventions:
 *   Y = up (Three.js native)
 *   North = -Z,  East = +X,  South = +Z,  West = -X
 *
 * Scene tree:
 *   scene
 *   ├── celestialRoot  (recentred to camera position → no translational parallax)
 *   │   ├── horizontalGridRoot   (azimut-altitud grid, fixed in ENU)
 *   │   ├── equatorialReferenceRoot (celestial equator, rotates with LST)
 *   │   └── celestialSphere      (meridians, rotates with LST — legacy)
 *   ├── worldRoot      (stays at origin → real parallax for terrain/objects)
 *   │   ├── terrain     (from NavigationWorld)
 *   │   ├── horizon
 *   │   ├── ground
 *   │   └── localReferenceObjects (from NavigationWorld)
 *   ├── lightingRoot   (persistent local-world Sun, Moon and diffuse sky)
 *   └── cameraRig / camera (managed by CameraRigImpl)
 *
 * Phase 4 additions:
 *   - HorizontalGrid with LOD (replaces old diagnostic sphere + altitude circles)
 *   - CelestialLabels (replaces old cardinal HTML labels)
 *   - CelestialEquator (TerraLab's equator curve)
 *   - Toggle API for grid/compass/labels
 *   - Metrics tracking
 */

import * as THREE from "three";
import type { ObservationSnapshotMessage } from "../../contracts/observation_contracts";
import {activeCapture} from '../../contracts/observation_contracts';
import type { MeasurementDocumentSnapshot } from "../../contracts/measurement_contracts";
import type { ConstellationCatalogSnapshot, ConstellationDocumentSnapshot } from "../../contracts/constellation_contracts";
import { MeasurementLayerRendererImpl } from "./layers/MeasurementLayerRenderer";
import { ConstellationLayerRendererImpl } from "./layers/ConstellationLayerRenderer";
import { ScopeLayerRendererImpl } from "./layers/ScopeLayerRenderer";
import { ImagingPreviewLayerRendererImpl } from "./layers/ImagingPreviewLayerRenderer";
import { HorizontalGrid } from "./HorizontalGrid";
import { CelestialLabels } from "./CelestialLabels";
import { CelestialEquator } from "./CelestialEquator";
import { StarFieldRenderer } from "./StarFieldRenderer";
import { DeepSkyRenderer } from "./DeepSkyRenderer";
import { GalacticSkyRenderer } from "./GalacticSkyRenderer";
import {CameraImageRenderer} from './CameraImageRenderer';
import { SolarSystemRenderer } from "./SolarSystemRenderer";
import { SolarSystemLabels } from "./SolarSystemLabels";
import { SceneLightingController } from "./lighting/SceneLightingController";
import { applyRendererColorPolicy } from "./rendererColorPolicy";
import { HorizonOcclusionState } from "./HorizonOcclusionState";
import { HorizonLayerRenderer } from "./layers/HorizonLayerRenderer";
import { DemTerrainLayerRenderer } from "./layers/DemTerrainLayerRenderer";
import { GroundLightsLayerRenderer } from "./layers/GroundLightsLayerRenderer";
import type { GroundLightsSnapshot } from "../../contracts/ground_lights_contracts";
import { computeRenderPixelRatio } from "./renderResolutionPolicy";
import type { CelestialTransformState } from "./CelestialTransformState";

const LOG_PREFIX = "MGP: [ThreeSceneHost]";

const HORIZON_RADIUS = 100;
const HORIZON_SEGMENTS = 256;
const BACKGROUND_COLOR = 0x02040a;

/** Visibility state for overlay toggles. */
export interface OverlayVisibility {
  grid: boolean;
  compass: boolean;
  labels: boolean;
  equator: boolean;
  bounds: boolean;
  stars: boolean;
}

export class ThreeSceneHostImpl {
  private readonly cameraImageRenderer=new CameraImageRenderer();
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  // ─── Scene tree roots ──────────────────────────────────────────────
  private readonly celestialRoot: THREE.Group;
  private readonly worldRoot: THREE.Group;
  private readonly lightingController: SceneLightingController;

  // ─── Phase 4 components ────────────────────────────────────────────
  private readonly horizontalGrid: HorizontalGrid;
  private readonly celestialLabels: CelestialLabels;
  private readonly celestialEquator: CelestialEquator;
  private readonly starFieldRenderer: StarFieldRenderer;
  private readonly deepSkyRenderer: DeepSkyRenderer;
  private readonly galacticSkyRenderer: GalacticSkyRenderer;
  private readonly solarSystemRenderer: SolarSystemRenderer;
  private readonly solarSystemLabels: SolarSystemLabels;
  private readonly horizonOcclusionState: HorizonOcclusionState;
  private readonly horizonLayerRenderer: HorizonLayerRenderer;
  private readonly demTerrainLayerRenderer: DemTerrainLayerRenderer;
  private readonly groundLightsLayerRenderer: GroundLightsLayerRenderer;

  // ─── Legacy celestial sphere (meridians that rotate with LST) ──────
  private readonly celestialSphere: THREE.Group;
  private targetLstRad = 0;
  private currentLstRad = 0;

  // ─── Phase 21: Measurements ───────────────────────────────────────
  private measurementLayerRenderer!: MeasurementLayerRendererImpl;
  private constellationLayerRenderer!: ConstellationLayerRendererImpl;

  // ─── Phase 19: Observation Overlays ────────────────────────────────
  private readonly scopeLayerRenderer = new ScopeLayerRendererImpl();
  private readonly imagingPreviewLayerRenderer = new ImagingPreviewLayerRendererImpl();

  // ─── State ─────────────────────────────────────────────────────────
  private container: HTMLElement | null = null;
  private disposed = false;
  private currentFovDeg = 60;
  private observationSnapshot: ObservationSnapshotMessage | null = null;
  private labelsInitialized = false;
  private labelViewportRevision = 0;
  private lastLabelViewportRevision = -1;
  private lastCelestialLabelRevision = -1;
  private lastSolarLabelRevision = -1;
  private lastSolarSceneRevision = -1;
  private lastDeepSkyLabelRevision = -1;
  private deepSkyTransformAvailable = false;
  private readonly lastLabelCameraMatrix = new Float64Array(16);
  private readonly lastLabelProjectionMatrix = new Float64Array(16);
  private readonly lastDeepSkyTransform = new Float64Array(9);
  private celestialTransformState: CelestialTransformState | null = null;

  private navigationWorld: { setBoundsVisible(visible: boolean): void } | null = null;

  // ─── Overlay visibility ────────────────────────────────────────────
  private overlayVisibility: OverlayVisibility = {
    grid: true,
    compass: true,
    labels: true,
    equator: true,
    bounds: false,
    stars: true,
  };

  // ─── Metrics ───────────────────────────────────────────────────────
  private _transformUpdateCount = 0;
  get transformUpdateCount(): number { return this._transformUpdateCount; }

  constructor() {
    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BACKGROUND_COLOR);

    // ─── Scene tree roots ────────────────────────────────────────────
    this.celestialRoot = new THREE.Group();
    this.celestialRoot.name = "celestialRoot";
    this.scene.add(this.celestialRoot);

    this.worldRoot = new THREE.Group();
    this.worldRoot.name = "worldRoot";
    this.scene.add(this.worldRoot);

    // ─── Terra Esfèrica Base ─────────────────────────────────────────
    // Camera (initial values; CameraRigImpl manages pose)
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 2000000);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(computeRenderPixelRatio(window.devicePixelRatio, 1, 1));
    applyRendererColorPolicy(this.renderer);
    this.lightingController = new SceneLightingController(this.scene, this.renderer);
    this.horizonOcclusionState = new HorizonOcclusionState(
      this.renderer.capabilities.maxTextureSize,
    );
    this.horizonLayerRenderer = new HorizonLayerRenderer(
      this.celestialRoot,
      this.horizonOcclusionState,
    );
    this.demTerrainLayerRenderer = new DemTerrainLayerRenderer(this.worldRoot);
    this.groundLightsLayerRenderer = new GroundLightsLayerRenderer(this.worldRoot);

    // ─── Pas 10: skydome galàctic persistent ────────────────────────
    this.galacticSkyRenderer = new GalacticSkyRenderer(
      this.celestialRoot,
      this.renderer.capabilities.maxTextureSize,
    );

    // ─── Phase 5 & 11: Star Field & Deep Sky Renderers ───────────────
    this.starFieldRenderer = new StarFieldRenderer(this.horizonOcclusionState);
    const gl=this.renderer.getContext();
    this.starFieldRenderer.setMaxPointSize(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]);
    this.starFieldRenderer.attachToParent(this.celestialRoot);
    this.deepSkyRenderer = new DeepSkyRenderer(this.horizonOcclusionState);
    this.deepSkyRenderer.attachToParent(this.celestialRoot);

    this.solarSystemRenderer = new SolarSystemRenderer(
      this.celestialRoot,
      undefined,
      this.horizonOcclusionState,
    );
    this.solarSystemLabels = new SolarSystemLabels(this.solarSystemRenderer);

    // ─── Phase 4: Horizontal Grid ────────────────────────────────────
    this.horizontalGrid = new HorizontalGrid();
    this.celestialRoot.add(this.horizontalGrid.root);

    // ─── Phase 4: Celestial Equator ──────────────────────────────────
    this.celestialEquator = new CelestialEquator();
    this.celestialRoot.add(this.celestialEquator.root);

    // ─── Phase 4: Celestial Labels ───────────────────────────────────
    this.celestialLabels = new CelestialLabels();

    // Phase 4: Horizontal grid (celestialRoot) replaces legacy horizon/ground rings

    // ─── Celestial Sphere (rotates with LST) ────────────────────────
    this.celestialSphere = new THREE.Group();
    this.celestialSphere.name = "celestialSphere_lstRotating";
    this.celestialRoot.add(this.celestialSphere);

    this.constellationLayerRenderer = new ConstellationLayerRendererImpl(this.celestialSphere);
    this.measurementLayerRenderer = new MeasurementLayerRendererImpl(this.celestialRoot, this.celestialSphere);

    console.debug(`${LOG_PREFIX} [constructor] [Escena inicialitzada amb grid horitzontal, equador celeste i etiquetes]`);
  }

  // ─── Public access to roots ────────────────────────────────────────

  /** World root for terrain, objects, navigation bounds (shows parallax). */
  getWorldRoot(): THREE.Group {
    return this.worldRoot;
  }

  // ─── Measurements ──────────────────────────────────────────────────

  getMeasurementLayerRenderer(): MeasurementLayerRendererImpl {
    return this.measurementLayerRenderer;
  }

  getConstellationLayerRenderer(): ConstellationLayerRendererImpl {
    return this.constellationLayerRenderer;
  }

  presentConstellationCatalog(snapshot: ConstellationCatalogSnapshot): void {
    this.constellationLayerRenderer.presentCatalog(snapshot);
  }

  presentConstellationDocument(snapshot: ConstellationDocumentSnapshot): void {
    this.constellationLayerRenderer.presentDocument(snapshot);
  }

  presentMeasurements(snapshot: MeasurementDocumentSnapshot): void {
    this.measurementLayerRenderer.presentDocument(snapshot);
  }

  getCelestialSphereQuaternion(): THREE.Quaternion {
    if (this.celestialTransformState?.isValid) {
      return this.celestialTransformState.quaternion;
    }
    return this.celestialSphere.quaternion;
  }

  getScopeLayerRenderer(): ScopeLayerRendererImpl {
    return this.scopeLayerRenderer;
  }

  getImagingPreviewLayerRenderer(): ImagingPreviewLayerRendererImpl {
    return this.imagingPreviewLayerRenderer;
  }

  presentObservation(snapshot: ObservationSnapshotMessage): void {
    this.observationSnapshot = snapshot;
    this.starFieldRenderer.setObservation(snapshot);
    this.galacticSkyRenderer.setPhotographicMode(activeCapture(snapshot)!==null);
    this.galacticSkyRenderer.setObservation(snapshot);
    this.cameraImageRenderer.setObservation(snapshot);
    this.solarSystemRenderer.setMoonPhotographicPreview(activeCapture(snapshot) ? snapshot.photographicPreview ?? null : null);
    this.updateObservationOverlays();
  }

  getCameraImageMetrics(){return this.cameraImageRenderer.metrics();}

  private updateObservationOverlays(): void {
    if (!this.observationSnapshot) return;
    const aspect = this.camera.aspect || 1;
    const fovH = this.currentFovDeg;
    const mode = this.observationSnapshot.mode;
    const field = this.observationSnapshot.field;

    const capture=activeCapture(this.observationSnapshot);
    const isCamera = capture!==null;
    const isTelescope = mode === "telescope" && !isCamera;

    this.imagingPreviewLayerRenderer.setVisible(isCamera);
    if (isCamera && field) {
      this.imagingPreviewLayerRenderer.present(
        field,
        fovH,
        aspect,
        capture?.frameRotationDeg??0,
      );
    }

    this.scopeLayerRenderer.setVisible(isTelescope);
    if (isTelescope && field) {
      this.scopeLayerRenderer.present(field, fovH, aspect);
    }
  }

  /**
   * Called automatically by `applyDelta` to update scene graph positions.
   */
  getCelestialRoot(): THREE.Group {
    return this.celestialRoot;
  }

  /** Access the persistent star field renderer. */
  getStarFieldRenderer(): StarFieldRenderer {
    return this.starFieldRenderer;
  }

  getDeepSkyRenderer(): DeepSkyRenderer {
    return this.deepSkyRenderer;
  }

  getGalacticSkyRenderer(): GalacticSkyRenderer {
    return this.galacticSkyRenderer;
  }

  getSolarSystemRenderer(): SolarSystemRenderer {
    return this.solarSystemRenderer;
  }

  getSolarSystemLabels(): SolarSystemLabels {
    return this.solarSystemLabels;
  }

  getHorizonOcclusionState(): HorizonOcclusionState {
    return this.horizonOcclusionState;
  }

  getHorizonLayerRenderer(): HorizonLayerRenderer {
    return this.horizonLayerRenderer;
  }

  getDemTerrainLayerRenderer(): DemTerrainLayerRenderer {
    return this.demTerrainLayerRenderer;
  }

  getGroundLightsRenderer(): GroundLightsLayerRenderer {
    return this.groundLightsLayerRenderer;
  }

  updateGroundLights(snapshot: GroundLightsSnapshot): void {
    this.groundLightsLayerRenderer.updateSnapshot(snapshot);
  }

  setGroundLightsEnabled(enabled: boolean): void {
    this.groundLightsLayerRenderer.setVisible(enabled);
  }

  setGroundLightsDiagnosticOnly(diagnosticOnly: boolean): void {
    this.groundLightsLayerRenderer.setDiagnosticOnly(diagnosticOnly);
    this.starFieldRenderer.setVisible(!diagnosticOnly && this.overlayVisibility.stars);
    this.deepSkyRenderer.setVisible(!diagnosticOnly);
    this.galacticSkyRenderer.setMilkyWayVisible(!diagnosticOnly);
    this.galacticSkyRenderer.setPlanckDustVisible(!diagnosticOnly);
    this.horizontalGrid.setVisible(!diagnosticOnly && this.overlayVisibility.grid);
  }

  getLightingController(): SceneLightingController {
    return this.lightingController;
  }

  setCelestialTransformState(state: CelestialTransformState): void {
    this.celestialTransformState = state;
    this.starFieldRenderer.setTransformState(state);
    this.deepSkyRenderer.setTransformState(state);
    this.galacticSkyRenderer.setTransformState(state);
  }

  mount(container: HTMLElement): void {
    this.container = container;
    const rect = container.getBoundingClientRect();
    this.renderer.setPixelRatio(
      computeRenderPixelRatio(window.devicePixelRatio, rect.width, rect.height),
    );
    this.renderer.setSize(rect.width, rect.height);
    this.starFieldRenderer.updateViewport(this.renderer.getPixelRatio(),rect.width,rect.height);
    container.appendChild(this.renderer.domElement);

    // Phase 4: Mount celestial labels
    this.celestialLabels.mount(container);
    this.solarSystemLabels.mount(container);
    this.deepSkyRenderer.labels.mount(container);
    this.measurementLayerRenderer.mountLabels(container);
  }

  resize(widthPx: number, heightPx: number): void {
    const renderPixelRatio = computeRenderPixelRatio(
      window.devicePixelRatio,
      widthPx,
      heightPx,
    );
    this.renderer.setPixelRatio(renderPixelRatio);
    this.renderer.setSize(widthPx, heightPx);
    this.starFieldRenderer.updateViewport(renderPixelRatio,widthPx,heightPx);
    this.labelViewportRevision++;
    this.updateObservationOverlays();
  }

  updateVisualState(timestampMs: number): void {
    if (this.disposed) return;

    this.solarSystemRenderer.update(timestampMs);
    this.celestialTransformState?.interpolate(timestampMs);
    this.starFieldRenderer.syncTransform();
    this.deepSkyRenderer.syncTransform();
    this.galacticSkyRenderer.syncTransform();
    this.lightingController.update(timestampMs, this.camera.position);
    // This is a retained fog boundary derived from the indexed DEM coverage.
    // Only its top edge follows the observer's 0° line; no terrain geometry is
    // rebuilt in the render loop.
    this.demTerrainLayerRenderer.updateCoverageFogTop(this.camera.position.y);
    this.groundLightsLayerRenderer.updateCamera(this.camera);

    // ─── Celestial rotation (legacy LST sphere) ──────────────────────
    const diff = this.targetLstRad - this.currentLstRad;
    let shortest = diff % (Math.PI * 2);
    if (shortest > Math.PI) shortest -= Math.PI * 2;
    if (shortest < -Math.PI) shortest += Math.PI * 2;
    this.currentLstRad += shortest * 0.1;
    
    if (this.celestialTransformState?.isValid) {
      this.celestialSphere.quaternion.copy(this.celestialTransformState.quaternion);
    } else {
      this.celestialSphere.rotation.set(0, -this.currentLstRad, 0);
    }

    // ─── Recentre celestialRoot to camera position ───────────────────
    // This eliminates translational parallax for sky objects.
    this.celestialRoot.position.copy(this.camera.position);
    this.horizontalGrid.root.position.y = 0;

    this._transformUpdateCount++;

    // ─── Phase 4: LOD update based on current FOV ────────────────────
    this.horizontalGrid.updateLOD(this.currentFovDeg);
    this.solarSystemRenderer.updateCamera(this.currentFovDeg, this.renderer.domElement.clientHeight);

    // ─── Phase 4: Celestial equator update ───────────────────────────
    this.celestialEquator.update();

    // ─── Phase 7: Ground lights update ───────────────────────────────
    this.groundLightsLayerRenderer.updateCamera(this.camera);

  }

  renderFrame(): void {
    if (this.disposed) return;
    this.solarSystemRenderer.updateStellarLunarOcclusion(this.starFieldRenderer.lunarOccluder);
    this.starFieldRenderer.prepareView(this.camera);
    if (this.measurementLayerRenderer) {
      this.measurementLayerRenderer.updateTime(performance.now(), this.getCelestialSphereQuaternion());
    }
    this.renderer.autoClear = true;
    if(activeCapture(this.observationSnapshot)){
      this.starFieldRenderer.setLinearHdrOutput(false);
      this.cameraImageRenderer.setLunarDevelop(this.starFieldRenderer.lunarOccluder,
        this.solarSystemRenderer.lunarPhotographicMean());
      this.cameraImageRenderer.render(this.renderer,this.scene,this.camera,this.solarSystemRenderer.uranusCameraRingInput());
    }else if(this.cameraImageRenderer.supportsHdr(this.renderer)){
      this.starFieldRenderer.setLinearHdrOutput(true);
      try{
        if(!this.cameraImageRenderer.renderLinearDisplay(this.renderer,this.scene,this.camera)){
          this.starFieldRenderer.setLinearHdrOutput(false);
          this.renderer.render(this.scene, this.camera);
        }
      }finally{
        this.starFieldRenderer.setLinearHdrOutput(false);
      }
    }else{
      this.starFieldRenderer.setLinearHdrOutput(false);
      this.renderer.render(this.scene, this.camera);
    }

    this.renderer.autoClear = false;
    this.deepSkyRenderer.renderOverlay(this.renderer,this.scene,this.camera);
    this.imagingPreviewLayerRenderer.render(this.renderer);
    this.scopeLayerRenderer.render(this.renderer);
    this.renderer.autoClear = true;
  }

  /** Project only label groups invalidated by camera, viewport or scene data. */
  updateLabels(): void {
    if (this.disposed) return;
    const firstUpdate = !this.labelsInitialized;
    const cameraMatrixChanged = copyChangedElements(
      this.camera.matrixWorld.elements,
      this.lastLabelCameraMatrix,
    );
    const projectionMatrixChanged = copyChangedElements(
      this.camera.projectionMatrix.elements,
      this.lastLabelProjectionMatrix,
    );
    const cameraChanged = cameraMatrixChanged || projectionMatrixChanged;
    const viewportChanged = this.labelViewportRevision !== this.lastLabelViewportRevision;
    const celestialRevision = this.celestialLabels.revision;
    const solarLabelRevision = this.solarSystemLabels.revision;
    const solarSceneRevision = this.solarSystemRenderer.labelRevision;
    const deepSkyLabelRevision = this.deepSkyRenderer.labels.revision;
    const dsMatrix = this.deepSkyRenderer.getTransformMatrix();
    let deepSkyTransformChanged = this.deepSkyTransformAvailable;
    if (dsMatrix !== null) {
      const matrixChanged = copyChangedElements(dsMatrix.elements, this.lastDeepSkyTransform);
      deepSkyTransformChanged = !this.deepSkyTransformAvailable || matrixChanged;
    }

    if (
      firstUpdate
      || cameraChanged
      || viewportChanged
      || celestialRevision !== this.lastCelestialLabelRevision
    ) {
      this.celestialLabels.update(this.camera, this.camera.position);
    }
    if (
      firstUpdate
      || cameraChanged
      || viewportChanged
      || solarLabelRevision !== this.lastSolarLabelRevision
      || solarSceneRevision !== this.lastSolarSceneRevision
    ) {
      this.solarSystemLabels.update(this.camera);
    }
    if (dsMatrix && (
      firstUpdate
      || cameraChanged
      || viewportChanged
      || deepSkyTransformChanged
      || deepSkyLabelRevision !== this.lastDeepSkyLabelRevision
    )) {
      this.deepSkyRenderer.labels.update(this.camera, dsMatrix);
    }

    if (this.measurementLayerRenderer && this.container) {
      this.measurementLayerRenderer.updateLabels(this.camera, this.container.getBoundingClientRect(), this.getCelestialSphereQuaternion());
    }

    this.labelsInitialized = true;
    this.lastLabelViewportRevision = this.labelViewportRevision;
    this.lastCelestialLabelRevision = celestialRevision;
    this.lastSolarLabelRevision = solarLabelRevision;
    this.lastSolarSceneRevision = solarSceneRevision;
    this.lastDeepSkyLabelRevision = deepSkyLabelRevision;
    this.deepSkyTransformAvailable = dsMatrix !== null;
  }

  setSiderealTime(lstDeg: number): void {
    this.targetLstRad = THREE.MathUtils.degToRad(lstDeg);
    // Also update celestial equator
    this.celestialEquator.setLST(lstDeg);
  }

  /** Set observer latitude for celestial equator calculation. */
  setObserverLatitude(latDeg: number): void {
    this.celestialEquator.setLatitude(latDeg);
  }

  /** Called from CameraRig when FOV changes. */
  setCurrentFov(fovDeg: number): void {
    this.currentFovDeg = fovDeg;
    this.starFieldRenderer.updateCameraFov(fovDeg);
    this.updateObservationOverlays();
  }

  setNavigationWorld(world: { setBoundsVisible(visible: boolean): void }): void {
    this.navigationWorld = world;
  }

  // ─── Phase 4: Overlay Toggles ──────────────────────────────────────

  setOverlayVisibility(key: keyof OverlayVisibility, visible: boolean): void {
    this.overlayVisibility[key] = visible;

    switch (key) {
      case "grid":
        this.horizontalGrid.setVisible(visible);
        break;
      case "compass":
        this.celestialLabels.setCardinalVisible(visible);
        break;
      case "labels":
        this.celestialLabels.setTicksVisible(visible);
        break;
      case "equator":
        this.celestialEquator.setVisible(visible);
        break;
      case "bounds":
        this.navigationWorld?.setBoundsVisible(visible);
        break;
      case "stars":
        this.starFieldRenderer.setVisible(visible);
        break;
    }

    console.debug(`${LOG_PREFIX} [setOverlayVisibility] [${key}=${visible}]`);
  }

  getOverlayVisibility(): Readonly<OverlayVisibility> {
    return { ...this.overlayVisibility };
  }

  // ─── Phase 4: Metrics ──────────────────────────────────────────────

  getGridMetrics(): {
    geometryBuildCount: number;
    lodSwitchCount: number;
    bufferUploadBytes: number;
    activeLOD: string;
    labelTotal: number;
    labelVisible: number;
    labelCulled: number;
    equatorBuildCount: number;
  } {
    const labelCounts = this.celestialLabels.getCounts();
    return {
      geometryBuildCount: this.horizontalGrid.geometryBuildCount,
      lodSwitchCount: this.horizontalGrid.lodSwitchCount,
      bufferUploadBytes: this.horizontalGrid.bufferUploadBytes,
      activeLOD: this.horizontalGrid.getActiveLOD(),
      labelTotal: labelCounts.total,
      labelVisible: labelCounts.visible,
      labelCulled: labelCounts.culled,
      equatorBuildCount: this.celestialEquator.geometryBuildCount,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // Phase 4 & Phase 5: Dispose components
    this.horizontalGrid.dispose();
    this.celestialLabels.dispose();
    this.solarSystemLabels.dispose();
    this.horizonLayerRenderer.dispose();
    this.demTerrainLayerRenderer.dispose();
    this.groundLightsLayerRenderer.dispose();
    this.celestialEquator.dispose();
    this.starFieldRenderer.dispose();
    this.deepSkyRenderer.dispose();
    this.galacticSkyRenderer.dispose();
    this.solarSystemRenderer.dispose();
    this.horizonOcclusionState.dispose();
    this.lightingController.dispose();
    this.scopeLayerRenderer.dispose();
    this.imagingPreviewLayerRenderer.dispose();
    this.cameraImageRenderer.dispose();
    this.measurementLayerRenderer?.dispose();
    this.constellationLayerRenderer?.dispose();

    this.scene.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh ||
        obj instanceof THREE.LineSegments ||
        obj instanceof THREE.LineLoop ||
        obj instanceof THREE.Line
      ) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    this.renderer.dispose();
    this.renderer.domElement.remove();

    console.debug(`${LOG_PREFIX} [dispose] [Escena alliberada]`);
  }
}

function copyChangedElements(source: readonly number[], target: Float64Array): boolean {
  let changed = false;
  for (let index = 0; index < source.length; index++) {
    const value = source[index]!;
    if (target[index] !== value) changed = true;
    target[index] = value;
  }
  return changed;
}
