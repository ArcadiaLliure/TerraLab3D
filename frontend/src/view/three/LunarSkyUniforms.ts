import * as THREE from "three";
import { LUNAR_SKY_SAMPLES, LUNAR_SKY_TABLE } from "../../domain/lunarSkyTable";
import type { LunarSkyVisualState } from "../../domain/lunarSkyVisual";
import { setThreeFromEnu } from "./celestialCoordinates";

/** Taula estàtica d'ús local al renderitzador; no torna a pujar amb el rellotge. */
export class LunarSkyUniforms {
  private readonly table = new THREE.DataTexture(
    new Float32Array(LUNAR_SKY_TABLE), LUNAR_SKY_SAMPLES, 1, THREE.RGBAFormat, THREE.FloatType,
  );
  readonly uniforms = {
    u_lunarSkyLut: { value: this.table },
    u_lunarSkyDirection: { value: new THREE.Vector3(0, 1, 0) },
    u_lunarSkyScale: { value: 0 },
    u_lunarSkyForwardTransmission: { value: 1 },
  };

  constructor() {
    this.table.minFilter = THREE.NearestFilter;
    this.table.magFilter = THREE.NearestFilter;
    this.table.needsUpdate = true;
  }

  update(state: LunarSkyVisualState | null): void {
    this.uniforms.u_lunarSkyScale.value = state?.scaleRelative ?? 0;
    this.uniforms.u_lunarSkyForwardTransmission.value = state?.forwardTransmission ?? 1;
    if (state) setThreeFromEnu(this.uniforms.u_lunarSkyDirection.value, state.directionENU);
  }

  dispose(): void { this.table.dispose(); }
}
