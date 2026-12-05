/**
 * Renderitzador del camp estel·lar cel·lar per a Three.js.
 *
 * Responsabilitats:
 * - Rep buffers binaris GPU-ready (`positions`, `magnitudes`, `colors`, `catalogIndices`).
 * - Manté els recursos persistents en memòria GPU (ZERO recàlcul de buffers per frame/moviment).
 * - S'afegix a `celestialRoot` (recentrat a càmera → zero paral·laxi local).
 * - Aplica la matriu de transformació equatorial→ENU `u_equatorialToENUMatrix` a tots els materials.
 * - Suporta toggles i limits de magnitud sense tocar la GPU.
 *
 * Pas 6 additions:
 * - `StarResourceEntry` ara inclou `version`, `catalogIndices` (Uint32Array canònic),
 *   `magnitudesArray` i `equatorialPositions` per al picking.
 * - Metadata tipada via `StarResourceMetadata`.
 * - Delegació de la matriu de transformació a `CelestialTransformState`.
 */

import * as THREE from "three";
import { LunarSkyUniforms } from "./LunarSkyUniforms";
import type { LunarSkyVisualState } from "../../domain/lunarSkyVisual";
import { STAR_FRAGMENT_SHADER, STAR_VERTEX_SHADER } from "./shaders/starShader";
import type { StarResourceMetadata } from "../../contracts/star_picking_contracts";
import type { SkyVisibilityState } from "../../contracts/sky_environment_contracts";
import { DEFAULT_SKY_VISIBILITY } from "../../contracts/sky_visibility_defaults";
import type { CelestialTransformState } from "./CelestialTransformState";
import type { HorizonOcclusionState } from "./HorizonOcclusionState";
import { CELESTIAL_SCENE_RADIUS } from "./celestialScenePolicy";
import { computeStarFovScale } from "./shaders/starVisualParams";
import type { ObservationSnapshotMessage } from "../../contracts/observation_contracts";
import {activeCapture} from '../../contracts/observation_contracts';
import {cameraPresentation,cameraUniforms,updateCameraUniforms,type CameraPresentation} from "./cameraPhotometry";

export interface StarResourceEntry {
  readonly resourceId: string;
  readonly version: string;
  readonly role: string;
  readonly starCount: number;
  readonly points: THREE.Points;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  /** Uint32Array canònic — identitat de picking, NEVER float. */
  readonly catalogIndices: Uint32Array;
  /** Float32Array de magnituds — per al càlcul de mida al picker. */
  readonly magnitudesArray: Float32Array;
  readonly visualMagnitudesArray?: Float32Array;
  /** Float32Array[N*3] de posicions equatorials — per al spatial index. */
  readonly equatorialPositions: Float32Array;
}

export class StarFieldRenderer {
  private readonly lunarSky = new LunarSkyUniforms();
  private lunarContrast: LunarSkyVisualState | null = null;
  private readonly rootGroup = new THREE.Group();
  /** xyz: direcció Three/ENU normalitzada; w: distància de corda al quadrat (-1 desactivat). */
  readonly lunarOccluder = new THREE.Vector4(0, 0, 0, -1);
  private readonly resources = new Map<string, StarResourceEntry>();
  private magnitudeLimit = 3.4e38; // Màxim finit float32; cap filtre de catàleg implícit.
  private observationLimit: number | null = null;
  private effectiveVisibilityState: SkyVisibilityState | null = null;
  private nakedEyeResponse = true;
  private telescopeVisualMode = false;
  private linearHdrOutput = false;
  private pointScale = 1.0;
  private fovPointScale = computeStarFovScale(60.0);
  private isVisible = true;
  private trailSuppressed = false;
  private devicePixelRatio = 1;
  private viewportWidth = 1280;
  private viewportHeight = 850;
  private observation:ObservationSnapshotMessage|null = null;
  private cameraPresentation:CameraPresentation|null = null;
  private maxPointSize=64;
  public setMaxPointSize(value:number):void {this.maxPointSize=value;}

  public setObservation(snapshot:ObservationSnapshotMessage):void {this.observation=snapshot;}
  public getCameraPresentation():CameraPresentation|null {return this.cameraPresentation;}
  public usesVisualMagnitude():boolean {return true;}

  /** Shared celestial transform and visibility state. */
  private transformState: CelestialTransformState | null = null;
  private appliedTransformRevision = -1;
  private currentVisibilityState: SkyVisibilityState | null = null;
  private readonly horizonUnsubscribe: (() => void) | null;
  private readonly viewRotation = new THREE.Matrix3();
  private readonly equatorialToView = new THREE.Matrix3();
  private readonly viewAnchorEquatorial = new THREE.Vector3();
  private readonly viewDirection = new THREE.Vector3();

  constructor(private readonly horizonState: HorizonOcclusionState | null = null) {
    this.rootGroup.name = "starFieldRoot";
    this.horizonUnsubscribe = horizonState?.subscribe(() => this.syncHorizonUniforms()) ?? null;
  }

  /** Connecta l'estat de transformació celeste compartit. */
  public setTransformState(state: CelestialTransformState): void {
    this.transformState = state;
    this.appliedTransformRevision = -1;
  }

  public attachToParent(parentGroup: THREE.Group): void {
    parentGroup.add(this.rootGroup);
  }

  public detachFromParent(): void {
    this.rootGroup.removeFromParent();
  }

  public setVisible(visible: boolean): void {
    this.isVisible = visible;
    this.syncVisibility();
  }

  /** Keep catalog/picking state alive while trails own the stellar appearance. */
  public setTrailSuppressed(suppressed: boolean): void {
    this.trailSuppressed = suppressed;
    this.syncVisibility();
  }

  public get visible(): boolean {
    return this.isVisible;
  }

  public isResourcePickable(resourceId: string): boolean {
    return this.isVisible && this.resources.has(resourceId)
      && !(resourceId === "stars:fallback" && this.resources.has("stars:general"));
  }

  public getMagnitudeLimit(): number {
    return this.magnitudeLimit;
  }

  public usesNakedEyeResponse(): boolean {
    return this.nakedEyeResponse;
  }

  public setNakedEyeResponse(enabled: boolean): void {
    if (this.nakedEyeResponse === enabled) return;
    this.nakedEyeResponse = enabled;
    for (const entry of this.resources.values()) {
      uniform<boolean>(entry.material, "u_nakedEyeResponse").value = enabled;
      uniform<boolean>(entry.material, "u_useVisualMagnitude").value = this.usesVisualMagnitude();
      uniform<number>(entry.material, "u_pointScale").value = this.getPointScale();
      entry.material.uniformsNeedUpdate = true;
    }
  }

  public setTelescopeVisualMode(enabled: boolean): void {
    if (this.telescopeVisualMode === enabled) return;
    this.telescopeVisualMode = enabled;
    for (const entry of this.resources.values()) {
      uniform<boolean>(entry.material, "u_telescopeVisualMode").value = enabled;
      entry.material.uniformsNeedUpdate = true;
    }
    if (this.currentVisibilityState) this.updateVisibilityUniforms(this.currentVisibilityState);
  }

  public setLinearHdrOutput(enabled: boolean): void {
    if (this.linearHdrOutput === enabled) return;
    this.linearHdrOutput = enabled;
    for (const entry of this.resources.values()) {
      uniform<boolean>(entry.material, "u_linearHdrOutput").value = enabled;
      entry.material.uniformsNeedUpdate = true;
    }
  }

  public getPointScale(): number {
    return this.pointScale * this.fovPointScale * (this.nakedEyeResponse ? 0.75 : 1.0);
  }

  public setMagnitudeLimit(limit: number): void {
    this.magnitudeLimit = limit;
    // Ara aquest límit actua com a "límit dur" (hard cutoff)
    // El límit efectiu (LP + extinció) es controla via u_zenithMagnitudeLimit
    for (const entry of this.resources.values()) {
      uniform<number>(entry.material, "u_magnitudeLimit").value = limit;
      entry.material.uniformsNeedUpdate = true;
    }
  }

  public setObservationMagnitudeLimit(limit: number | null): void {
    if (this.observationLimit === limit) return;
    this.observationLimit = limit;
    if (this.currentVisibilityState) this.updateVisibilityUniforms(this.currentVisibilityState);
  }

  public getVisibilityState(): SkyVisibilityState | null {
    if (!this.effectiveVisibilityState || !this.lunarContrast) return this.effectiveVisibilityState;
    return { ...this.effectiveVisibilityState, lunarContrast: this.lunarContrast };
  }

  public setLunarSky(state: LunarSkyVisualState | null): void {
    this.lunarContrast = state;
    this.lunarSky.update(state);
  }

  /** Actualitza els paràmetres de visibilitat atmosfèrica i contaminació lumínica. */
  public updateVisibilityUniforms(state: SkyVisibilityState): void {
    this.currentVisibilityState = state;
    const telescopeVisualRef = this.observationLimit !== null && activeCapture(this.observation) === null
      ? Math.max(-2.0, Math.min(17.0, this.observationLimit - 1.8))
      : undefined;
    state = this.observationLimit === null ? state : {
      ...state,
      zenithMagnitudeLimit: this.observationLimit,
      ...(telescopeVisualRef !== undefined ? { displayReferenceMagnitude: telescopeVisualRef } : {}),
    };
    this.effectiveVisibilityState = state;
    for (const entry of this.resources.values()) {
      uniform<number>(entry.material, "u_zenithMagnitudeLimit").value = state.zenithMagnitudeLimit;
      uniform<number>(entry.material, "u_extinctionCoefficient").value = state.extinctionCoefficient;
      uniform<number>(entry.material, "u_twilightSuppression").value = state.twilightSuppression;
      uniform<number>(entry.material, "u_fadeWidthMag").value = state.fadeWidthMag;
      uniform<number>(entry.material, "u_displayReferenceMagnitude").value = state.displayReferenceMagnitude ?? 5.8;
      entry.material.uniformsNeedUpdate = true;
    }
  }

  public updateCelestialTransform(generation: number, matrix3x3: number[]): void {
    if (!matrix3x3 || matrix3x3.length !== 9) return;

    // Si tenim transformState compartit, delegar-hi l'update
    if (this.transformState) {
      this.transformState.update(generation, matrix3x3);
    } else {
      // Si no tenim transformState compartit, fer-ho manualment (només usat en tests)
      for (const entry of this.resources.values()) {
        const mat3 = uniform<THREE.Matrix3>(entry.material, "u_equatorialToENUMatrix").value;
        const matrix = matrix3x3 as [number, number, number, number, number, number, number, number, number];
        mat3.set(
          matrix[0], matrix[1], matrix[2],
          matrix[3], matrix[4], matrix[5],
          matrix[6], matrix[7], matrix[8],
        );
        entry.material.uniformsNeedUpdate = true;
      }
    }
  }

  /** Consume the shared transform after its owner has advanced it for this frame. */
  public syncTransform(): boolean {
    if (!this.transformState || !this.transformState.isValid) return false;
    if (this.appliedTransformRevision === this.transformState.visualRevision) return false;

    for (const entry of this.resources.values()) {
      const mat3 = uniform<THREE.Matrix3>(entry.material, "u_equatorialToENUMatrix").value;
      mat3.copy(this.transformState.equatorialToThree);
      entry.material.uniformsNeedUpdate = true;
    }
    this.appliedTransformRevision = this.transformState.visualRevision;
    return true;
  }

  /**
   * Prepare a camera-relative angular projection for the next draw.
   *
   * Subtracting the equatorial direction at the centre of the view before the
   * GPU matrix multiply is the angular equivalent of a floating origin. It
   * keeps sub-arcsecond offsets representable at telescope FOVs without
   * rebuilding or transforming the resident catalogue on CPU.
   */
  public prepareView(camera: THREE.PerspectiveCamera): boolean {
    this.updateCameraFov(horizontalFovDeg(camera));
    this.cameraPresentation=cameraPresentation(this.observation,camera,this.viewportHeight,this.devicePixelRatio);
    if (!this.transformState?.isValid) return false;

    camera.updateMatrixWorld(true);
    camera.getWorldDirection(this.viewDirection);
    this.viewAnchorEquatorial
      .copy(this.viewDirection)
      .applyMatrix3(this.transformState.threeToEquatorial)
      .normalize();
    this.viewRotation.setFromMatrix4(camera.matrixWorldInverse);
    this.equatorialToView.multiplyMatrices(
      this.viewRotation,
      this.transformState.equatorialToThree,
    );

    for (const entry of this.resources.values()) {
      uniform<THREE.Matrix3>(entry.material, "u_equatorialToViewMatrix")
        .value.copy(this.equatorialToView);
      updateCameraUniforms(entry.material.uniforms,this.cameraPresentation,this.viewportWidth*this.devicePixelRatio,this.viewportHeight*this.devicePixelRatio);
      entry.material.uniforms.u_photoMaxPointSize!.value=this.maxPointSize;
      uniform<boolean>(entry.material,"u_useVisualMagnitude").value=this.usesVisualMagnitude();
      uniform<THREE.Vector3>(entry.material, "u_equatorialViewAnchor")
        .value.copy(this.viewAnchorEquatorial);
      entry.material.uniformsNeedUpdate = true;
    }
    return true;
  }

  public registerBinaryResource(metadata: StarResourceMetadata | any, payloadBuffer: ArrayBuffer): void {
    const resourceId = metadata.resourceId as string;
    const version = (metadata.version ?? "") as string;
    const role = metadata.role as string;
    const starCount = metadata.starCount as number;
    const layout = metadata.bufferLayout;

    if (!resourceId || !version || !Number.isSafeInteger(starCount) || starCount <= 0 ||
        !layout || metadata.byteLength !== payloadBuffer.byteLength) {
      console.error("MGP: [StarFieldRenderer] [registerBinaryResource] [Metadata binària invàlida]", metadata);
      return;
    }

    const attributes: [string, string, number, number][] = [
      ["positions", "float32", 3, 4], ["magnitudes", "float32", 1, 4],
      ["colors", "uint8", 3, 1], ["catalogIndices", "uint32", 1, 4],
    ];
    if (layout.visualMagnitudes) attributes.push(["visualMagnitudes", "float32", 1, 4]);
    let end = 0;
    for (const [name, dtype, components, width] of attributes) {
      const entry = layout[name];
      if (!entry || entry.dtype !== dtype || entry.components !== components ||
          !Number.isSafeInteger(entry.offset) || entry.offset < end || entry.offset % width !== 0 ||
          entry.length !== starCount * components * width || entry.offset + entry.length > payloadBuffer.byteLength) {
        console.error("Disposició invàlida del buffer estel·lar", name);
        return;
      }
      end = entry.offset + entry.length;
    }
    if (end !== payloadBuffer.byteLength) return;

    // La geometria vigent es conserva fins a validar la nova versió.
    if (this.resources.has(resourceId)) {
      const existing = this.resources.get(resourceId)!;
      if (existing.version === version) {
        // Mateixa versió — registre idempotent, no reupload
        console.log(
          `MGP: [StarFieldRenderer] [registerBinaryResource] [Recurs ${resourceId} v${version} ja registrat — idempotent]`,
        );
        return;
      }
    }

    // Desglossar buffers des de l'ArrayBuffer segons el layout
    const posOffset = layout.positions.offset;
    const posLen = layout.positions.length;
    const magOffset = layout.magnitudes.offset;
    const magLen = layout.magnitudes.length;
    const colOffset = layout.colors.offset;
    const colLen = layout.colors.length;
    const idxOffset = layout.catalogIndices.offset;
    const idxLen = layout.catalogIndices.length;

    const positions = new Float32Array(payloadBuffer, posOffset, posLen / 4);
    const magnitudes = new Float32Array(payloadBuffer, magOffset, magLen / 4);
    const visual = layout.visualMagnitudes;
    const visualMagnitudes = visual
      ? new Float32Array(payloadBuffer, visual.offset, visual.length / 4)
      : magnitudes;

    // Color del catàleg arriba en sRGB uint8. Convertim una sola vegada a
    // linear-sRGB perquè el shader faci exactament una codificació de sortida.
    const u8Colors = new Uint8Array(payloadBuffer, colOffset, colLen);
    const floatColors = new Float32Array(starCount * 3);
    for (let i = 0; i < u8Colors.length; i++) {
      floatColors[i] = srgbChannelToLinear(u8Colors[i]! / 255.0);
    }

    // Catalog indices: conservar Uint32Array canònic per al picking.
    // `payloadBuffer` is an exclusive slice owned by this resource, so the
    // render attributes and CPU indices can safely share its immutable views.
    const u32Indices = new Uint32Array(payloadBuffer, idxOffset, idxLen / 4);

    // Crear BufferGeometry
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("magnitude", new THREE.BufferAttribute(magnitudes, 1));
    geometry.setAttribute("visualMagnitude", visual ? new THREE.BufferAttribute(visualMagnitudes, 1) : geometry.getAttribute("magnitude"));
    geometry.setAttribute("color", new THREE.BufferAttribute(floatColors, 3));

    // Crear Matriu 3x3 inicial des de CelestialTransformState o identitat
    const mat3 = new THREE.Matrix3();
    if (this.transformState && this.transformState.isValid) {
      mat3.copy(this.transformState.equatorialToThree);
    }

    // Crear ShaderMaterial
    const material = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        ...cameraUniforms(),
        ...this.lunarSky.uniforms,
        u_equatorialToENUMatrix: { value: mat3 },
        u_equatorialToViewMatrix: { value: new THREE.Matrix3() },
        u_equatorialViewAnchor: { value: new THREE.Vector3(0, 0, -1) },
        u_magnitudeLimit: { value: this.magnitudeLimit },
        u_useVisualMagnitude: { value: this.usesVisualMagnitude() },
        u_nakedEyeResponse: { value: this.nakedEyeResponse },
        u_telescopeVisualMode: { value: this.telescopeVisualMode },
        u_linearHdrOutput: { value: this.linearHdrOutput },
        u_pointScale: { value: this.getPointScale() },
        u_devicePixelRatio: { value: this.devicePixelRatio },
        u_radius: { value: CELESTIAL_SCENE_RADIUS.distantSky },
        u_lunarOccluder: { value: this.lunarOccluder },
        u_horizonTexture: { value: this.horizonState?.gpuUniformValues().texture ?? null },
        u_horizonSampleCount: { value: this.horizonState?.gpuUniformValues().sampleCount ?? 0 },
        u_horizonTextureWidth: { value: this.horizonState?.gpuUniformValues().textureWidth ?? 1 },
        u_horizonTextureHeight: { value: this.horizonState?.gpuUniformValues().textureHeight ?? 1 },
        u_horizonEnabled: { value: this.horizonState?.gpuUniformValues().enabled ?? 0 },
        u_geometricHorizonDeg: { value: this.horizonState?.gpuUniformValues().geometricElevationDeg ?? 0 },
        // Visibilitat (Pas 7) - valors per defecte o l'últim rebut
        u_zenithMagnitudeLimit: { value: this.effectiveVisibilityState?.zenithMagnitudeLimit ?? DEFAULT_SKY_VISIBILITY.zenithMagnitudeLimit },
        u_extinctionCoefficient: { value: this.currentVisibilityState?.extinctionCoefficient ?? DEFAULT_SKY_VISIBILITY.extinctionCoefficient },
        u_twilightSuppression: { value: this.currentVisibilityState?.twilightSuppression ?? DEFAULT_SKY_VISIBILITY.twilightSuppression },
        u_fadeWidthMag: { value: this.currentVisibilityState?.fadeWidthMag ?? DEFAULT_SKY_VISIBILITY.fadeWidthMag },
        u_displayReferenceMagnitude: { value: this.effectiveVisibilityState?.displayReferenceMagnitude ?? 5.8 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.name = `starPoints_${resourceId}`;
    points.frustumCulled = false; // No cullar a nivell d'objecte; el shader retalla

    this.rootGroup.add(points);

    const entry: StarResourceEntry = {
      resourceId,
      version,
      role,
      starCount,
      points,
      geometry,
      material,
      catalogIndices: u32Indices,
      magnitudesArray: magnitudes,
      visualMagnitudesArray: visualMagnitudes,
      equatorialPositions: positions,
    };
    const previous=role==='deep_tile'?this.getResource('stars:deep:camera'):this.resources.get(resourceId);
    this.resources.set(resourceId, entry);
    if(previous){
      if(previous.resourceId!==resourceId)this.resources.delete(previous.resourceId);
      previous.points.removeFromParent();
      previous.geometry.dispose();
      previous.material.dispose();
    }
    this.syncCatalogueVisibility();

    console.log(
      `MGP: [StarFieldRenderer] [registerBinaryResource] [Recurs registrat a VRAM: ${resourceId} v${version} (${starCount} estrelles, role=${role})]`,
    );
  }

  public updateViewport(dpr: number,width=this.viewportWidth,height=this.viewportHeight): void {
    this.devicePixelRatio = dpr;
    this.viewportWidth=width;this.viewportHeight=height;
    for (const entry of this.resources.values()) {
      uniform<number>(entry.material, "u_devicePixelRatio").value = dpr;
      entry.material.uniformsNeedUpdate = true;
    }
  }

  /** Actualitza només el factor visual; no reconstrueix geometria ni buffers. */
  public updateCameraFov(horizontalFovDeg: number): void {
    const nextScale = computeStarFovScale(horizontalFovDeg);
    if (Math.abs(nextScale - this.fovPointScale) < 1e-6) return;

    this.fovPointScale = nextScale;
    const effectivePointScale = this.getPointScale();
    for (const entry of this.resources.values()) {
      uniform<number>(entry.material, "u_pointScale").value = effectivePointScale;
      entry.material.uniformsNeedUpdate = true;
    }
  }

  /** Retorna tots els recursos registrats (lectura). */
  public getResources(): ReadonlyMap<string, StarResourceEntry> {
    return this.resources;
  }

  /** Retorna un recurs per ID, o undefined. */
  public getResource(resourceId: string): StarResourceEntry | undefined {
    return this.resources.get(resourceId) ?? (resourceId==='stars:deep:camera'
      ? [...this.resources.values()].find(entry=>entry.role==='deep_tile') : undefined);
  }

  public disposeResource(resourceId: string): void {
    const entry = this.getResource(resourceId);
    if (!entry) return;

    entry.points.removeFromParent();
    entry.geometry.dispose();
    entry.material.dispose();
    this.resources.delete(entry.resourceId);
    this.syncCatalogueVisibility();
  }

  public dispose(): void {
    this.horizonUnsubscribe?.();
    for (const resourceId of Array.from(this.resources.keys())) {
      this.disposeResource(resourceId);
    }
    this.lunarSky.dispose();
    this.rootGroup.removeFromParent();
  }

  private syncVisibility(): void {
    this.rootGroup.visible = this.isVisible && !this.trailSuppressed;
  }

  private syncCatalogueVisibility(): void {
    const fallback = this.resources.get("stars:fallback");
    if (fallback) fallback.points.visible = !this.resources.has("stars:general");
  }

  private syncHorizonUniforms(): void {
    if (this.horizonState === null) return;
    const values = this.horizonState.gpuUniformValues();
    for (const entry of this.resources.values()) {
      uniform<THREE.DataTexture>(entry.material, "u_horizonTexture").value = values.texture;
      uniform<number>(entry.material, "u_horizonSampleCount").value = values.sampleCount;
      uniform<number>(entry.material, "u_horizonTextureWidth").value = values.textureWidth;
      uniform<number>(entry.material, "u_horizonTextureHeight").value = values.textureHeight;
      uniform<number>(entry.material, "u_horizonEnabled").value = values.enabled;
      uniform<number>(entry.material, "u_geometricHorizonDeg").value = values.geometricElevationDeg;
      entry.material.uniformsNeedUpdate = true;
    }
  }
}

function uniform<T>(material: THREE.ShaderMaterial, name: string): THREE.IUniform<T> {
  const value = material.uniforms[name];
  if (value === undefined) throw new Error(`Missing star shader uniform: ${name}`);
  return value as THREE.IUniform<T>;
}

export function srgbChannelToLinear(value: number): number {
  return value <= 0.04045
    ? value / 12.92
    : Math.pow((value + 0.055) / 1.055, 2.4);
}

function horizontalFovDeg(camera: THREE.PerspectiveCamera): number {
  const verticalFovRad = THREE.MathUtils.degToRad(camera.fov);
  return THREE.MathUtils.radToDeg(
    2.0 * Math.atan(Math.tan(verticalFovRad / 2.0) * camera.aspect),
  );
}
