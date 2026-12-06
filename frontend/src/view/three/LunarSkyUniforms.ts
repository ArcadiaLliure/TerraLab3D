import * as THREE from "three";
import { LUNAR_SKY_SAMPLES, LUNAR_SKY_AIRMASS } from "../../domain/lunarSkyTable";
import type { LunarSkyVisualState } from "../../domain/lunarSkyVisual";
import { setThreeFromEnu } from "./celestialCoordinates";

/** Taula estàtica d'ús local al renderitzador; no torna a pujar amb el rellotge. */
export class LunarSkyUniforms {
  private readonly table = new THREE.DataTexture(
    new Float32Array(LUNAR_SKY_AIRMASS), LUNAR_SKY_SAMPLES, 1, THREE.RedFormat, THREE.FloatType,
  );
  readonly uniforms = {
    u_lunarSkyLut: { value: this.table },
    u_lunarSkyDirection: { value: new THREE.Vector3(0, 1, 0) },
    u_lunarSkyScale: { value: 0 },
    u_lunarSkyAirmass: { value: 1 },
    u_lunarSkyBackgroundZenith: { value: 1 },
    u_lunarSkyMolecularDepth: { value: new THREE.Vector3() },
    u_lunarSkyAerosolDepth: { value: new THREE.Vector3() },
  };

  constructor() {
    this.table.minFilter = THREE.NearestFilter;
    this.table.magFilter = THREE.NearestFilter;
    this.table.needsUpdate = true;
  }

  update(state: LunarSkyVisualState | null): void {
    this.uniforms.u_lunarSkyScale.value = state?.scaleRelative ?? 0;
    if (state) {
      this.uniforms.u_lunarSkyAirmass.value = state.moonAirmass;
      this.uniforms.u_lunarSkyBackgroundZenith.value = state.backgroundZenithRelative;
      this.uniforms.u_lunarSkyMolecularDepth.value.set(...state.molecularDepthRGB);
      this.uniforms.u_lunarSkyAerosolDepth.value.set(...state.aerosolDepthRGB);
      setThreeFromEnu(this.uniforms.u_lunarSkyDirection.value, state.directionENU);
    }
  }

  dispose(): void { this.table.dispose(); }
}
