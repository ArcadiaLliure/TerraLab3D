import * as THREE from "three";
import { LunarSkyUniforms } from "./LunarSkyUniforms";
import { eyeAtmosphericExtinction } from "../../domain/lunarDiscAtmosphere";
import { naturalNightLinearExposure } from "../../domain/naturalNightDisplay";
import { lunarBackgroundZenithReference, type LunarSkyVisualState } from "../../domain/lunarSkyVisual";

import type { SkyEnvironmentSnapshot } from "../../contracts/sky_environment_contracts";
import type { ObservationSnapshotMessage } from "../../contracts/observation_contracts";
import {activeCapture} from '../../contracts/observation_contracts';
import type { SkyglowAngularMetadata } from "../../contracts/skyglow_contracts";
import { setThreeFromEnu } from "./celestialCoordinates";
import { skyFragmentShader, skyVertexShader } from "./shaders/skyShader";

// The atmosphere is a background pass. It must run before the DEM horizon,
// whose depth-writing curtain masks sky and celestial objects below the ridge.
export const ATMOSPHERE_RENDER_ORDER = -2_000;

export class AtmosphereRenderer {
  private readonly lunarSky = new LunarSkyUniforms();
  private readonly eyeSky = { value: true };
  private readonly naturalNightExposure = { value: naturalNightLinearExposure(1) };
  private readonly skyExtinction = { value: 0.25 };
  private backgroundZenith = 1;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly sunDirection = { value: new THREE.Vector3(0, -1, 0) };
  private readonly sunAltitude = { value: -90.0 };
  private readonly skyInverseProjection = { value: new THREE.Matrix4() };
  private readonly skyCameraToWorld = { value: new THREE.Matrix4() };
  private readonly solarDiscTransmission = { value: 1.0 };
  private readonly skyEclipseDimmingFactor = { value: 1.0 };
  private readonly twilight = { value: 1.0 };
  private readonly turbidity = { value: 2.5 };
  private readonly artificialBrightness = { value: 0.15 };
  private readonly atmosphereEnabled = { value: true };
  private readonly lightPollutionEnabled = { value: true };
  private readonly pureColors = { value: false };
  private readonly zenithColor = { value: new THREE.Color(0, 0, 0) };
  private readonly horizonColor = { value: new THREE.Color(0, 0, 0) };
  private readonly groundColor = { value: new THREE.Color(0, 0, 0) };
  private readonly diagnosticMode = { value: 0 };
  
  // Skyglow uniforms
  private readonly u_skyglowTexture = { value: null as THREE.DataTexture | null };
  private readonly u_skyglowAzimuths = { value: 0 };
  private readonly u_skyglowElevations = { value: 0 };
  private readonly u_skyglowElevationStart = { value: -5.0 };
  private readonly u_skyglowElevationStep = { value: 2.0 };
  
  private disposed = false;

  constructor(private readonly parent: THREE.Object3D) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: skyVertexShader,
      fragmentShader: skyFragmentShader,
      uniforms: {
        ...this.lunarSky.uniforms,
        u_eyeSky: this.eyeSky,
        u_naturalNightExposure: this.naturalNightExposure,
        u_skyExtinction: this.skyExtinction,
        u_skyInverseProjection: this.skyInverseProjection,
        u_skyCameraToWorld: this.skyCameraToWorld,
        u_solarGlowVisible: { value: true },
        u_sunDirectionENU: this.sunDirection,
        u_sunAltitudeDeg: this.sunAltitude,
        u_solarDiscTransmission: this.solarDiscTransmission,
        u_skyEclipseDimmingFactor: this.skyEclipseDimmingFactor,
        u_twilightFactor: this.twilight,
        u_turbidity: this.turbidity,
        u_artificialBrightness: this.artificialBrightness,
        u_atmosphereEnabled: this.atmosphereEnabled,
        u_lightPollutionEnabled: this.lightPollutionEnabled,
        u_pureColors: this.pureColors,
        u_zenithColorLinear: this.zenithColor,
        u_horizonColorLinear: this.horizonColor,
        u_groundColorLinear: this.groundColor,
        u_geometricHorizonDeg: { value: 0 },
        u_diagnosticMode: this.diagnosticMode,
        u_photoSkyLevel: {value:-1},
        u_skyglowTexture: this.u_skyglowTexture,
        u_skyglowAzimuths: this.u_skyglowAzimuths,
        u_skyglowElevations: this.u_skyglowElevations,
        u_skyglowElevationStart: this.u_skyglowElevationStart,
        u_skyglowElevationStep: this.u_skyglowElevationStep,
      },
      depthWrite: false,
      depthTest: false,
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      -1, -1, 0, 3, -1, 0, -1, 3, 0,
    ], 3));
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.skyInverseProjection.value = camera.projectionMatrixInverse;
      this.skyCameraToWorld.value = camera.matrixWorld;
      this.material.uniformsNeedUpdate = true;
    };
    this.mesh.name = "atmosphere";
    this.mesh.renderOrder = ATMOSPHERE_RENDER_ORDER;
    this.mesh.frustumCulled = false;
    this.parent.add(this.mesh);
  }

  /** Referències persistents: el cel és el propietari de les textures i de l'estat. */
  getDirectionalSkyUniforms(): Readonly<Record<string, THREE.IUniform>> {
    return this.material.uniforms;
  }

  setGeometricHorizon(elevationDeg: number): void {
    this.material.uniforms.u_geometricHorizonDeg!.value = elevationDeg;
  }

  setObservation(snapshot: ObservationSnapshotMessage): void {
    this.eyeSky.value = snapshot.mode === "eye";
    const p=snapshot.photographicPreview;
    this.material.uniforms.u_photoSkyLevel!.value=activeCapture(snapshot) && p?.referenceDetector
      ? p.skyElectronsPerPixel!*p.digitalGain!/p.fullWellElectrons! : -1;
  }

  updateEnvironment(snapshot: SkyEnvironmentSnapshot): void {
    setThreeFromEnu(this.sunDirection.value, snapshot.sunDirectionENU);
    this.sunAltitude.value = snapshot.sunAltitudeDeg;
    this.twilight.value = snapshot.twilightFactor;
    this.turbidity.value = snapshot.turbidity;
    this.skyExtinction.value = eyeAtmosphericExtinction(snapshot);
    this.backgroundZenith = lunarBackgroundZenithReference(snapshot);
    this.updateNightDisplay();
    this.solarDiscTransmission.value = snapshot.solarDiscTransmission;
    this.skyEclipseDimmingFactor.value = snapshot.skyEclipseDimmingFactor;
    if (snapshot.lightPollutionEnabled && snapshot.bortleClass !== null) {
      const linear = (snapshot.bortleClass - 1.0) / 8.0;
      this.artificialBrightness.value = snapshot.artificialBrightnessNormalized ?? linear * linear * (3.0 - 2.0 * linear);
    } else {
      this.artificialBrightness.value = 0.0;
    }
    this.lightPollutionEnabled.value = snapshot.lightPollutionEnabled;
    this.atmosphereEnabled.value = snapshot.atmosphereEnabled;
    this.zenithColor.value.setRGB(...snapshot.zenithColorLinear);
    this.horizonColor.value.setRGB(...snapshot.horizonColorLinear);
    this.groundColor.value.setRGB(...snapshot.groundColorLinear);

  }

  setSolarGlowVisible(visible: boolean): void {
    this.material.uniforms.u_solarGlowVisible!.value = visible;
  }

  setLunarSky(state: LunarSkyVisualState | null): void {
    this.lunarSky.update(state);
    this.updateNightDisplay();
  }

  private updateNightDisplay(): void {
    const zenith = this.diagnosticMode.value === 1 ? 1 : this.backgroundZenith;
    this.lunarSky.uniforms.u_lunarSkyBackgroundZenith.value = zenith;
    this.naturalNightExposure.value = naturalNightLinearExposure(zenith);
  }

  setPureColors(enabled: boolean): void {
    this.pureColors.value = enabled;
  }

  setDiagnosticMode(mode: number): void {
    this.diagnosticMode.value = mode;
    this.updateNightDisplay();
    this.u_skyglowElevations.value = mode === 2 ? this.u_skyglowTexture.value?.image.height ?? 0 : 0;
  }

  updateSkyglowBuffer(metadata: any, buffer: ArrayBuffer): void {
    const radLayout = metadata.bufferLayout?.radianceBuffer;
    
    let data: Float32Array;
    if (radLayout) {
        data = new Float32Array(buffer, radLayout.offset, radLayout.length / 4);
    } else {
        data = new Float32Array(buffer);
    }
    
    if (!this.u_skyglowTexture.value) {
      // Initialize texture
      const texture = new THREE.DataTexture(
        data,
        metadata.grid.nAzimuth, // width = az
        metadata.grid.nElevation,   // height = el
        THREE.RedFormat,
        THREE.FloatType
      );
      // Interpolació bilineal suau
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      // El domini azimutal [0, 2pi) és periòdic
      texture.wrapS = THREE.RepeatWrapping;
      // El domini zenital no ho és
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      this.u_skyglowTexture.value = texture;
    } else {
      // Update existing
      (this.u_skyglowTexture.value.image.data as Float32Array).set(data);
      this.u_skyglowTexture.value.needsUpdate = true;
    }
    
    this.u_skyglowAzimuths.value = metadata.grid.nAzimuth;
    this.u_skyglowElevations.value = this.diagnosticMode.value === 2 ? metadata.grid.nElevation : 0;
    this.u_skyglowElevationStart.value = metadata.grid.elevationStartDeg;
    this.u_skyglowElevationStep.value = metadata.grid.elevationStepDeg;
  }

  getInstrumentationState() {
    return {
      diagnosticMode: this.diagnosticMode.value,
      lightPollutionEnabled: this.lightPollutionEnabled.value,
      atmosphereEnabled: this.atmosphereEnabled.value,
      hasSkyglowTexture: this.u_skyglowTexture.value !== null,
      skyglowElevations: this.u_skyglowElevations.value,
      artificialBrightnessFallback: this.artificialBrightness.value,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.lunarSky.dispose();
    if (this.u_skyglowTexture.value) {
      this.u_skyglowTexture.value.dispose();
      this.u_skyglowTexture.value = null;
    }
  }
}
