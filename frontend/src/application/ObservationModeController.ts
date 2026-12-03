import * as THREE from "three";
import type { WebSocketBridge } from "../bridge/WebSocketBridge";
import type {
  CameraCaptureSnapshot,
  ObservationErrorMessage,
  ObservationMode,
  ObservationSnapshotMessage,
  TelescopeSnapshot,
} from "../contracts/observation_contracts";
import type { CameraPose } from "../view/three/CameraRig";
import type { CameraRigImpl } from "../view/three/CameraRigImpl";
import type { CelestialTransformState } from "../view/three/CelestialTransformState";
import { setThreeFromAzimuthAltitude } from "../view/three/celestialCoordinates";
import type { ThreeSceneHostImpl } from "../view/three/ThreeSceneHostImpl";
import type { StarTrailLayerRendererImpl } from "../view/three/layers/StarTrailLayerRendererImpl";
import type { TrackingTargetResolver } from "../view/three/picking/TrackingTargetResolver";
import type { FocusTrackingController } from "../view/three/picking/FocusTrackingController";
import type { LocationPage } from "../view/ui/drawer_pages/LocationPage";
import type { OpticsPanelImpl } from "../view/ui/panels/OpticsPanelImpl";
import type { ObservationHUD } from "../view/ui/panels/ObservationHUD";
import type { CameraProfileMessage } from "../contracts/observation_contracts";
import type { CelestialTargetRef } from "../contracts/celestial_selection_contracts";
import type { StarCatalogStatusMessage } from "../contracts/bridge_messages";
import {activeCapture} from '../contracts/observation_contracts';

export function cameraDeepQueryKey(
  instrumentalDiagonalDeg: number,
  photometricLimit: number,
): string {
  return [
    instrumentalDiagonalDeg.toFixed(6), photometricLimit.toFixed(4),
  ].join(":");
}

export class ObservationModeController {
  private snapshot: ObservationSnapshotMessage | null = null;
  private deepQueryRevision = 0;
  private gotoRevision = 0;
  private pendingDeepTimer: number | null = null;
  private lastDeepKey = "";
  private deepActive = false;
  private selectedTarget: CelestialTargetRef | null = null;
  private pendingCamera: CameraCaptureSnapshot | null = null;
  private cameraMutationTimer: number | null = null;
  private readonly direction = new THREE.Vector3();
  private readonly lastDeepEquatorial = new THREE.Vector3();
  private catalogLimit = 0;
  private cameraAnchor: Extract<CelestialTargetRef,{kind:'coordinate'}> | null = null;
  private cameraNeedsAnchor = false;
  private loadedDeepRadiusDeg = 0;
  private pendingDeepRadiusDeg = 0;

  constructor(
    private readonly bridge: WebSocketBridge,
    private readonly sceneHost: ThreeSceneHostImpl,
    private readonly cameraRig: CameraRigImpl,
    private readonly transform: CelestialTransformState,
    private readonly trackingResolver: TrackingTargetResolver,
    private readonly focusTrackingController: FocusTrackingController,
    private readonly trailRenderer: StarTrailLayerRendererImpl,
    private readonly locationPage: LocationPage,
    private readonly panel: OpticsPanelImpl,
    private readonly hud: ObservationHUD,
  ) {
    // Els controls oberts poden consumir Esc abans de l'acció global.
    window.addEventListener("keydown", this.onGlobalKeyDown);
    this.sceneHost.renderer.domElement.addEventListener("wheel", this.onInstrumentWheel, { capture: true, passive: false });
    this.sceneHost.getImagingPreviewLayerRenderer().attachRotationInteraction(
      this.sceneHost.renderer.domElement,
      rotationDeg => this.updateCamera({ frameRotationDeg: rotationDeg }),
    );
  }

  requestMode(mode: ObservationMode): void {
    if (mode === "eye") this.focusTrackingController.stopTracking();
    this.bridge.setObservationMode(mode, (this.snapshot?.observationRevision ?? 0) + 1);
  }

  configureCamera(camera: CameraCaptureSnapshot): void {
    this.bridge.configureCamera(camera, (this.snapshot?.observationRevision ?? 0) + 1);
  }

  configureTelescope(telescope: TelescopeSnapshot): void {
    this.bridge.configureTelescope(telescope, (this.snapshot?.observationRevision ?? 0) + 1);
  }

  mutateProfile(message: Omit<CameraProfileMessage, "type" | "observationRevision">): void {
    this.bridge.mutateCameraProfile({
      ...message,
      observationRevision: (this.snapshot?.observationRevision ?? 0) + 1,
    });
  }

  present(snapshot: ObservationSnapshotMessage): void {
    // Els controls instrumentals són compartits; la profunditat és de cada vista.
    if(snapshot.viewId && snapshot.viewId!==this.bridge.sessionId)return;
    if(!snapshot.viewId && this.snapshot)snapshot={...snapshot,deepCatalog:this.snapshot.deepCatalog};
    if (this.snapshot && snapshot.observationRevision < this.snapshot.observationRevision) return;
    if (snapshot.deepCatalog.deepQueryRevision < (this.snapshot?.deepCatalog.deepQueryRevision ?? 0)) return;
    // El servidor conserva la revisió entre recàrregues del navegador.
    this.deepQueryRevision = Math.max(this.deepQueryRevision,snapshot.deepCatalog.deepQueryRevision);
    const capture=activeCapture(snapshot);
    const wasTracking=!!activeCapture(this.snapshot)?.trackingEnabled;
    const willTrack=!!capture?.trackingEnabled;
    if(willTrack && !wasTracking){this.cameraAnchor=null;this.cameraNeedsAnchor=true;}
    if(!willTrack){this.cameraAnchor=null;this.cameraNeedsAnchor=false;}
    this.snapshot = snapshot;
    this.cameraRig.setInstrumentRoll(capture!==null);
    if(wasTracking && !willTrack) this.focusTrackingController.stopTracking(capture===null);
    if(snapshot.deepCatalog.state==='ready' && snapshot.deepCatalog.selectedStarCount===0)
      this.sceneHost.getStarFieldRenderer().disposeResource('stars:deep:camera');
    this.panel.present(snapshot);
    this.hud.present(snapshot);
    this.locationPage.presentObservationMode(snapshot.mode);
    this.sceneHost.presentObservation(snapshot);
    if (this.cameraMutationTimer === null) this.pendingCamera = null;
    this.syncInstrumentTracking();

    const telescopeVisual = snapshot.mode === "telescope" && capture === null;
    const cameraPreview = capture!==null && !capture.trackingEnabled;
    this.trailRenderer.setCameraPreview(
      cameraPreview,
      capture?.exposureSeconds??0,
      snapshot.queryMagnitudeLimit ?? this.catalogLimit,
    );
    this.sceneHost.getStarFieldRenderer().setMagnitudeLimit(
      capture!==null || telescopeVisual
        ? snapshot.queryMagnitudeLimit ?? this.catalogLimit
        : this.catalogLimit,
    );
    this.sceneHost.getStarFieldRenderer().setObservationMagnitudeLimit(
      capture!==null || telescopeVisual ? snapshot.queryMagnitudeLimit ?? null : null);
    this.sceneHost.getStarFieldRenderer().setNakedEyeResponse(snapshot.mode === "eye");
    this.sceneHost.getStarFieldRenderer().setTelescopeVisualMode?.(telescopeVisual);
    this.scheduleDeepQuery(this.cameraRig.pose());
  }

  presentError(error: ObservationErrorMessage): void {
    if (error.requestedRevision <= (this.snapshot?.observationRevision ?? 0)) return;
    this.panel.presentError(error);
  }

  onScientificPointingChanged(pose: CameraPose): void {
    this.scheduleDeepQuery(pose);
  }

  onSelectionChanged(target: CelestialTargetRef | null): void {
    this.selectedTarget = target;
    this.syncInstrumentTracking();
  }

  /** El pan reancora la muntura; el zoom conserva la coordenada seguida. */
  isPhotographic():boolean {return activeCapture(this.snapshot)!==null;}
  isCameraTracking():boolean {return !!activeCapture(this.snapshot)?.trackingEnabled;}

  onUserInteraction(): boolean {
    if(!this.isCameraTracking()) return false;
    this.focusTrackingController.stopTracking(false);
    this.cameraAnchor=null;
    this.cameraNeedsAnchor=true;
    return true;
  }

  updateTracking(): void {
    if(!this.cameraNeedsAnchor || !this.transform.isValid || this.cameraRig.isAnimating()) return;
    const pose=this.cameraRig.pose();
    this.cameraAnchor=this.pointingCoordinate(pose.azimuthDeg,pose.altitudeDeg);
    this.cameraNeedsAnchor=false;
    this.focusTrackingController.startTracking(this.cameraAnchor,true,true);
  }

  private pointingCoordinate(azimuthDeg:number,altitudeDeg:number): Extract<CelestialTargetRef,{kind:'coordinate'}> {
    const eq=setThreeFromAzimuthAltitude(this.direction,azimuthDeg,altitudeDeg)
      .applyMatrix3(this.transform.threeToEquatorial).normalize();
    return {kind:'coordinate',frame:'J2000',raDeg:(THREE.MathUtils.radToDeg(Math.atan2(eq.y,eq.x))+360)%360,
      decDeg:THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(eq.z,-1,1)))};
  }

  manualGoto(raDeg: number, decDeg: number): void {
    const revision = ++this.gotoRevision;
    const resolved = this.trackingResolver.resolve({ kind: "coordinate", raDeg, decDeg, frame: "J2000" });
    if (!resolved || revision !== this.gotoRevision) return;
    this.onUserInteraction();
    this.cameraRig.animateTo(
      resolved.azimuthDeg, resolved.altitudeDeg,
      this.cameraRig.pose().horizontalFovDeg, 600,
    );
  }

  gotoTarget(target: CelestialTargetRef | null): void {
    const revision = ++this.gotoRevision;
    const resolved = this.trackingResolver.resolve(target);
    if (!resolved || revision !== this.gotoRevision) return;
    this.onUserInteraction();
    this.cameraRig.animateTo(
      resolved.azimuthDeg, resolved.altitudeDeg,
      this.cameraRig.pose().horizontalFovDeg, 600,
    );
  }

  acceptsDeepResource(metadata: { role?: string; deepQueryRevision?: number;viewId?:string }): boolean {
    const accepted = metadata.role !== "deep_tile" ||
      ((!metadata.viewId || metadata.viewId===this.bridge.sessionId) && metadata.deepQueryRevision === this.deepQueryRevision);
    if (accepted && metadata.role === "deep_tile" && (this.pendingDeepRadiusDeg ?? 0) > 0) {
      this.loadedDeepRadiusDeg = this.pendingDeepRadiusDeg;
    }
    return accepted;
  }

  dispose(): void {
    this.cancelDeepQuery();
    if (this.cameraMutationTimer !== null) window.clearTimeout(this.cameraMutationTimer);
    window.removeEventListener("keydown", this.onGlobalKeyDown);
    this.sceneHost.renderer.domElement.removeEventListener("wheel", this.onInstrumentWheel, true);
    this.sceneHost.getImagingPreviewLayerRenderer().detachRotationInteraction();
    this.trailRenderer.setCameraPreview(false, 0, 8.0);
  }

  private syncInstrumentTracking(): void {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.mode === "eye") return;

    const capture=activeCapture(snapshot);
    if(capture?.trackingEnabled){
      this.updateTracking();
      if(this.cameraAnchor && this.focusTrackingController.getTrackingState()==='inactive')
        this.focusTrackingController.startTracking(this.cameraAnchor,true,true);
    }else if (snapshot.mode==='telescope' && !capture && this.selectedTarget) {
      this.focusTrackingController.startTracking(this.selectedTarget, true);
    } else if (capture && !capture.trackingEnabled) {
      this.focusTrackingController.stopTracking(false);
    }
  }

  private updateCamera(update: Partial<CameraCaptureSnapshot>): void {
    const base = this.pendingCamera ?? activeCapture(this.snapshot);
    if (!base) return;
    this.pendingCamera = { ...base, ...update };
    if (this.cameraMutationTimer !== null) window.clearTimeout(this.cameraMutationTimer);
    this.cameraMutationTimer = window.setTimeout(() => {
      this.cameraMutationTimer = null;
      const camera = this.pendingCamera;
      if (!camera) return;
      this.pendingCamera = null;
      if(this.snapshot?.mode==='telescope')this.configureTelescope({...this.snapshot.telescope,photography:camera});
      else this.configureCamera(camera);
    }, 80);
  }

  private readonly onGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    this.focusTrackingController.stopTracking();
    if (this.snapshot?.mode !== "eye") this.requestMode("eye");
  };

  private readonly onInstrumentWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey || this.snapshot?.mode !== "camera") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const base = this.pendingCamera?.focalLengthMm ?? this.snapshot.camera.focalLengthMm;
    const focalLengthMm = THREE.MathUtils.clamp(base * Math.exp(-event.deltaY * 0.0015), 0.1, 100_000);
    this.updateCamera({ focalLengthMm });
  };

  private scheduleDeepQuery(pose: CameraPose): void {
    const snapshot = this.snapshot;
    const field = snapshot?.field;
    const capture = activeCapture(snapshot);
    const baseLimit = snapshot?.queryMagnitudeLimit ?? this.catalogLimit;
    const limit = Math.min(this.catalogLimit, capture !== null ? baseLimit + 1.0 : baseLimit);
    if (!snapshot || limit <= 0) {
      this.cancelDeepQuery();
      return;
    }
    if (!this.transform.isValid) return;
    const radius = field ? (field.diagonalDeg ?? field.widthDeg)*0.55 : Math.min(180,
      THREE.MathUtils.radToDeg(Math.atan(Math.hypot(Math.tan(THREE.MathUtils.degToRad(pose.horizontalFovDeg/2)),
        Math.tan(THREE.MathUtils.degToRad(this.sceneHost.camera.fov/2)))))*1.05);
    const equatorial = setThreeFromAzimuthAltitude(this.direction,pose.azimuthDeg,pose.altitudeDeg)
      .applyMatrix3(this.transform.scientificThreeToEquatorial ?? this.transform.threeToEquatorial).normalize();
    if(this.cameraAnchor){
      const ra=THREE.MathUtils.degToRad(this.cameraAnchor.raDeg),dec=THREE.MathUtils.degToRad(this.cameraAnchor.decDeg);
      equatorial.set(Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec));
    }
    // Marge cobert pel con: evita reconsultar a cada tick, però invalida salts
    // temporals o d'ubicació encara que la càmera visual no s'hagi mogut.
    const margin=Math.max(.02,radius*.025);
    const effectiveRadius=Math.min(180,radius+2*margin);
    const key = snapshot.observationRevision + ":" + snapshot.mode + ":" + cameraDeepQueryKey(
      radius,
      limit,
    );
    if (key === this.lastDeepKey && THREE.MathUtils.radToDeg(equatorial.angleTo(this.lastDeepEquatorial))<margin) return;
    if ((this.loadedDeepRadiusDeg ?? 0) > 0 && effectiveRadius > (this.loadedDeepRadiusDeg ?? 0) * 1.35) {
      this.sceneHost.getStarFieldRenderer().disposeResource("stars:deep:camera");
      this.loadedDeepRadiusDeg = 0;
    }
    this.lastDeepKey = key;
    this.lastDeepEquatorial.copy(equatorial);
    const raDeg = (THREE.MathUtils.radToDeg(Math.atan2(equatorial.y,equatorial.x))+360)%360;
    const decDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(equatorial.z,-1,1)));
    if (this.pendingDeepTimer !== null) window.clearTimeout(this.pendingDeepTimer);
    if (this.deepActive) {
      this.deepActive = false;
      this.bridge.cancelCameraDepth(++this.deepQueryRevision);
    }
    // Conservar el camp resident fins a rebre la nova versió completa, tret quan
    // el radi efectiu s'amplia molt (>1,35x) perquè un con petit no quedi com una rodona central.
    this.pendingDeepTimer = window.setTimeout(() => {
      this.pendingDeepTimer = null;
      // Un canvi d'estat de descàrrega no invalida el mateix camp científic.
      if (this.snapshot?.observationRevision !== snapshot.observationRevision ||
        this.snapshot?.mode !== snapshot.mode || this.lastDeepKey !== key) return;
      const revision = ++this.deepQueryRevision;
      this.deepActive = true;
      this.pendingDeepRadiusDeg = effectiveRadius;
      this.bridge.requestCameraDepth({
        observationRevision: snapshot.observationRevision,
        deepQueryRevision: revision,
        raDeg, decDeg,
        radiusDeg: effectiveRadius,
        photometricLimit: limit,
      });
    }, 300);
  }

  private cancelDeepQuery(): void {
    this.loadedDeepRadiusDeg = 0;
    this.pendingDeepRadiusDeg = 0;
    if (!this.deepActive && this.pendingDeepTimer === null) return;
    if (this.pendingDeepTimer !== null) window.clearTimeout(this.pendingDeepTimer);
    this.pendingDeepTimer = null;
    this.lastDeepKey = "";
    const revision = ++this.deepQueryRevision;
    this.deepActive = false;
    this.bridge.cancelCameraDepth(revision);
    this.sceneHost.getStarFieldRenderer().disposeResource("stars:deep:camera");
  }

  onStarCatalogChanged(): void {
    this.cancelDeepQuery();
    this.lastDeepKey = "";
    this.loadedDeepRadiusDeg = 0;
    this.pendingDeepRadiusDeg = 0;
    this.sceneHost.getStarFieldRenderer().disposeResource("stars:deep:camera");
    this.scheduleDeepQuery(this.cameraRig.pose());
  }

  presentStarCatalog(status: StarCatalogStatusMessage): void {
    this.panel.presentStarCatalog(status);
    const limit = status.catalogMagnitudeLimit ?? status.residentMagnitudeLimit ?? 0;
    if (limit === this.catalogLimit) return;
    this.catalogLimit = limit;
    if (this.snapshot) {
      const hasInstrumentLimit = activeCapture(this.snapshot)!==null || this.snapshot.mode === "telescope";
      this.sceneHost.getStarFieldRenderer().setMagnitudeLimit(hasInstrumentLimit
        ? this.snapshot.queryMagnitudeLimit ?? limit : limit);
      this.scheduleDeepQuery(this.cameraRig.pose());
    }
  }
}
