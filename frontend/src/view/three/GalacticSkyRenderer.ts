import * as THREE from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";

import type { SkyEnvironmentSnapshot } from "../../contracts/sky_environment_contracts";
import type {ObservationSnapshotMessage} from '../../contracts/observation_contracts';
import type { CelestialTransformState } from "./CelestialTransformState";
import {
  GALACTIC_FRAGMENT_SHADER,
  GALACTIC_VERTEX_SHADER,
} from "./shaders/galacticShader";
import { CELESTIAL_SCENE_RADIUS } from "./celestialScenePolicy";

export interface GalacticTextureResource {
  readonly resourceId: "sky.milky_way" | "sky.planck_dust" | "sky.milky_way.diffuse";
  readonly version: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

export interface GalacticTextureLoader {
  loadMilkyWay(url: string): Promise<THREE.Texture>;
  loadPlanckDust(url: string): Promise<THREE.Texture>;
}

export interface GalacticRendererMetrics {
  readonly geometryBuildCount: number;
  readonly materialBuildCount: number;
  readonly milkyWayTextureLoadCount: number;
  readonly planckTextureLoadCount: number;
  readonly staleTextureCount: number;
  readonly textureUploadBytes: number;
  readonly activeTextureCount: number;
  readonly diffuseTextureLoadCount:number;
}

export interface GalacticLayerVisibility {
  readonly localFrameReady: boolean;
  readonly milkyWayVisible: boolean;
  readonly planckDustVisible: boolean;
  readonly diffuseVisible:boolean;
}

class ThreeGalacticTextureLoader implements GalacticTextureLoader {
  async loadMilkyWay(url: string): Promise<THREE.Texture> {
    return new EXRLoader().loadAsync(url);
  }

  async loadPlanckDust(url: string): Promise<THREE.Texture> {
    return new THREE.TextureLoader().loadAsync(url);
  }
}

interface ResidentTexture {
  readonly version: string;
  readonly texture: THREE.Texture;
  readonly estimatedBytes: number;
}

const SKY_RADIUS = CELESTIAL_SCENE_RADIUS.solarSystem;

export class GalacticSkyRenderer {
  private readonly geometry: THREE.SphereGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly emptyMilkyWayTexture = blackTexture();
  private readonly emptyDustTexture = blackTexture();
  private transformState: CelestialTransformState | null = null;
  private appliedTransformRevision = -1;
  private milkyWay: ResidentTexture | null = null;
  private diffuse:ResidentTexture|null=null;
  private diffuseRevision=0;
  private diffuseTextureLoadCount=0;
  private readonly pendingLoads=new Map<string,Promise<void>>();
  private async loadOnce(resource:GalacticTextureResource,load:()=>Promise<void>):Promise<void>{
    const key=resource.resourceId+':'+resource.version;
    const pending=this.pendingLoads.get(key);if(pending)return pending;
    const task=load();this.pendingLoads.set(key,task);
    try{await task;}finally{this.pendingLoads.delete(key);}
  }
  private planckDust: ResidentTexture | null = null;
  private milkyWayRequestedVisible = true;
  private planckDustRequestedVisible = false;
  private milkyWayRevision = 0;
  private planckRevision = 0;
  private disposed = false;
  private photographicMode = false;
  private _milkyWayTextureLoadCount = 0;
  private _planckTextureLoadCount = 0;
  private _staleTextureCount = 0;

  constructor(
    parent: THREE.Object3D,
    private readonly maxTextureSize: number,
    private readonly loader: GalacticTextureLoader = new ThreeGalacticTextureLoader(),
  ) {
    this.geometry = new THREE.SphereGeometry(1, 128, 64);
    this.material = new THREE.ShaderMaterial({
      vertexShader: GALACTIC_VERTEX_SHADER,
      fragmentShader: GALACTIC_FRAGMENT_SHADER,
      uniforms: {
        u_equatorialToThree: { value: new THREE.Matrix3() },
        u_radius: { value: SKY_RADIUS },
        u_milkyWayTexture: { value: this.emptyMilkyWayTexture },
        u_planckDustTexture: { value: this.emptyDustTexture },
        u_diffuseTexture:{value:this.emptyMilkyWayTexture},u_diffuseEnabled:{value:false},
        u_diffuseScale:{value:0},u_diffuseExtinction:{value:0},
        u_milkyWayEnabled: { value: true },
        u_planckDustEnabled: { value: false },
        u_milkyWayOpacity: { value: 0.72 },
        u_dustDensityStrength: { value: 0.32 },
        u_dustExtinctionStrength: { value: 0.65 },
        u_skyVisibility: { value: 1.0 },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = "galacticSkydome";
    this.mesh.renderOrder = -900;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  setTransformState(state: CelestialTransformState): void {
    this.transformState = state;
    this.appliedTransformRevision = -1;
    this.syncTransform();
  }

  syncTransform(): boolean {
    if (!this.transformState?.isValid) {
      this.syncLayerVisibility();
      return false;
    }
    if (this.appliedTransformRevision === this.transformState.visualRevision) return false;
    uniform<THREE.Matrix3>(this.material, "u_equatorialToThree")
      .value.copy(this.transformState.equatorialToThree);
    this.appliedTransformRevision = this.transformState.visualRevision;
    this.syncLayerVisibility();
    return true;
  }

  updateEnvironment(snapshot: SkyEnvironmentSnapshot): void {
    uniform<number>(this.material, "u_skyVisibility").value = galacticVisibilityFactor(snapshot);
    uniform<number>(this.material,'u_diffuseExtinction').value=snapshot.visibility.extinctionCoefficient;
  }

  setObservation(snapshot:ObservationSnapshotMessage):void {
    const p=snapshot.photographicPreview;
    uniform<number>(this.material,'u_diffuseScale').value=p
      ? (p.diffuseReferenceElectronsPerPixel??0)*(p.digitalGain??1)/(p.fullWellElectrons??50000):0;
  }

  async installDiffuse(resource:GalacticTextureResource):Promise<void>{
    return this.loadOnce(resource,()=>this.loadDiffuse(resource));
  }
  private async loadDiffuse(resource:GalacticTextureResource):Promise<void>{
    if(this.diffuse?.version===resource.version)return;
    this.validateTexture(resource);const revision=++this.diffuseRevision;
    const texture=await this.loader.loadPlanckDust(resource.url);
    configureScientificTexture(texture);texture.colorSpace=THREE.SRGBColorSpace;
    texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.needsUpdate=true;
    if(this.disposed || revision!==this.diffuseRevision){texture.dispose();this._staleTextureCount++;return;}
    this.diffuse?.texture.dispose();this.diffuse={version:resource.version,texture,estimatedBytes:resource.width*resource.height*4*4/3};
    this.diffuseTextureLoadCount++;
    uniform<THREE.Texture>(this.material,'u_diffuseTexture').value=texture;
    this.syncLayerVisibility();
  }

  /** El panorama NASA inclou estrelles febles: no és un fons radiomètric. */
  setPhotographicMode(active: boolean): void {
    this.photographicMode = active;
    this.syncLayerVisibility();
  }

  setMilkyWayVisible(visible: boolean): void {
    this.milkyWayRequestedVisible = visible;
    this.syncLayerVisibility();
  }

  setPlanckDustVisible(visible: boolean): void {
    this.planckDustRequestedVisible = visible;
    this.syncLayerVisibility();
  }

  async installMilkyWay(resource: GalacticTextureResource): Promise<void> {
    return this.loadOnce(resource,()=>this.loadMilkyWay(resource));
  }
  private async loadMilkyWay(resource: GalacticTextureResource): Promise<void> {
    if (this.milkyWay?.version === resource.version) return;
    this.validateTexture(resource);
    const revision = ++this.milkyWayRevision;
    const texture = await this.loader.loadMilkyWay(resource.url);
    configureScientificTexture(texture);
    if (this.disposed || revision !== this.milkyWayRevision) {
      texture.dispose();
      this._staleTextureCount++;
      return;
    }
    this.milkyWay?.texture.dispose();
    this.milkyWay = {
      version: resource.version,
      texture,
      estimatedBytes: resource.width * resource.height * 8,
    };
    uniform<THREE.Texture>(this.material, "u_milkyWayTexture").value = texture;
    this._milkyWayTextureLoadCount++;
    this.syncLayerVisibility();
  }

  async installPlanckDust(resource: GalacticTextureResource): Promise<void> {
    return this.loadOnce(resource,()=>this.loadPlanckDust(resource));
  }
  private async loadPlanckDust(resource: GalacticTextureResource): Promise<void> {
    if (this.planckDust?.version === resource.version) return;
    this.validateTexture(resource);
    const revision = ++this.planckRevision;
    const texture = await this.loader.loadPlanckDust(resource.url);
    configureScientificTexture(texture);
    if (this.disposed || revision !== this.planckRevision) {
      texture.dispose();
      this._staleTextureCount++;
      return;
    }
    this.planckDust?.texture.dispose();
    this.planckDust = {
      version: resource.version,
      texture,
      estimatedBytes: resource.width * resource.height * 4,
    };
    uniform<THREE.Texture>(this.material, "u_planckDustTexture").value = texture;
    this._planckTextureLoadCount++;
    this.syncLayerVisibility();
  }

  metrics(): GalacticRendererMetrics {
    return {
      geometryBuildCount: 1,
      materialBuildCount: 1,
      milkyWayTextureLoadCount: this._milkyWayTextureLoadCount,
      planckTextureLoadCount: this._planckTextureLoadCount,
      staleTextureCount: this._staleTextureCount,
      textureUploadBytes: (this.milkyWay?.estimatedBytes ?? 0) + (this.planckDust?.estimatedBytes ?? 0) + (this.diffuse?.estimatedBytes??0),
      activeTextureCount: Number(this.milkyWay !== null) + Number(this.planckDust !== null) + Number(this.diffuse!==null),
      diffuseTextureLoadCount:this.diffuseTextureLoadCount,
    };
  }

  getTransformMatrix(): THREE.Matrix3 {
    return uniform<THREE.Matrix3>(this.material, "u_equatorialToThree").value.clone();
  }

  getLayerVisibility(): GalacticLayerVisibility {
    return {
      localFrameReady: this.transformState?.isValid ?? false,
      milkyWayVisible: uniform<boolean>(this.material, "u_milkyWayEnabled").value,
      planckDustVisible: uniform<boolean>(this.material, "u_planckDustEnabled").value,
      diffuseVisible:uniform<boolean>(this.material,'u_diffuseEnabled').value,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.milkyWayRevision++;
    this.planckRevision++;
    this.diffuseRevision++;
    this.mesh.removeFromParent();
    this.milkyWay?.texture.dispose();
    this.planckDust?.texture.dispose();
    this.diffuse?.texture.dispose();this.diffuse=null;
    this.emptyMilkyWayTexture.dispose();
    this.emptyDustTexture.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.milkyWay = null;
    this.planckDust = null;
  }

  private validateTexture(resource: GalacticTextureResource): void {
    if (resource.width <= 0 || resource.height <= 0) {
      throw new Error(`Dimensions invàlides per a ${resource.resourceId}`);
    }
    if (resource.width > this.maxTextureSize || resource.height > this.maxTextureSize) {
      throw new Error(
        `${resource.width}×${resource.height} supera el límit GPU ${this.maxTextureSize}px`,
      );
    }
  }

  private syncLayerVisibility(): void {
    const localFrameReady = this.transformState?.isValid ?? false;
    uniform<boolean>(this.material, "u_milkyWayEnabled").value =
      !this.photographicMode && localFrameReady && this.milkyWayRequestedVisible && this.milkyWay !== null;
    uniform<boolean>(this.material, "u_planckDustEnabled").value =
      !this.photographicMode && localFrameReady && this.planckDustRequestedVisible && this.planckDust !== null;
    uniform<boolean>(this.material,'u_diffuseEnabled').value=this.photographicMode && localFrameReady && this.milkyWayRequestedVisible && this.diffuse!==null;
  }
}

export function galacticVisibilityFactor(snapshot: SkyEnvironmentSnapshot): number {
  if (snapshot.lightPollutionMode === "automatic" && snapshot.lightPollutionSource === "dataset") {
    // El contrast difús cau abans que el dels punts estel·lars. Empra el mateix
    // límit NELM de la sessió, amb un únic factor continu de crepuscle.
    const darkness = clamp01((snapshot.visibility.zenithMagnitudeLimit - 5.1) / 1.7);
    return darkness * darkness * (3 - 2 * darkness) * snapshot.twilightFactor;
  }
  const darkness = clamp01(1 - snapshot.visibility.skyBrightnessNormalized);
  return Math.pow(darkness, 1.6);
}

function configureScientificTexture(texture: THREE.Texture): void {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
}

function blackTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function uniform<T>(material: THREE.ShaderMaterial, name: string): THREE.IUniform<T> {
  const found = material.uniforms[name];
  if (found === undefined) throw new Error(`Missing galactic shader uniform: ${name}`);
  return found as THREE.IUniform<T>;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
