import type { LunarSkySnapshot } from "../contracts/sky_environment_contracts";
import {
  LUNAR_REFERENCE_SKY_NL, LUNAR_SKY_EXTINCTION, LUNAR_SKY_MODEL,
  LUNAR_SKY_SAMPLES, LUNAR_SKY_TABLE,
} from "./lunarSkyTable";

export const DEFAULT_LUNAR_SKY_ENABLED = true;
export const LUNAR_VISUAL_CONTRAST_COEFFICIENT = 1.25;

export interface LunarSkyVisualState {
  readonly directionENU: readonly [number, number, number];
  readonly scaleRelative: number;
  readonly forwardTransmission: number;
  readonly zenithNanoLamberts: number;
  readonly adaptationZenithNanoLamberts: number;
}

export function lunarSkyVisualState(
  snapshot: LunarSkySnapshot | null | undefined, nightFactor: number,
): LunarSkyVisualState | null {
  if (!snapshot || snapshot.model !== LUNAR_SKY_MODEL
      || Math.abs(snapshot.extinction - LUNAR_SKY_EXTINCTION) > 1e-8
      || !Number.isFinite(snapshot.scaleNanoLamberts) || snapshot.scaleNanoLamberts <= 0
      || !Number.isFinite(snapshot.forwardTransmission) || snapshot.forwardTransmission < 0
      || snapshot.forwardTransmission > 1
      || !Number.isFinite(snapshot.zenithNanoLamberts) || snapshot.zenithNanoLamberts < 0
      || !Number.isFinite(snapshot.adaptationZenithNanoLamberts) || snapshot.adaptationZenithNanoLamberts < 0
      || !Number.isFinite(nightFactor) || nightFactor <= 0) return null;
  const weight = Math.min(1, nightFactor);
  return {
    directionENU: snapshot.directionENU,
    scaleRelative: snapshot.scaleNanoLamberts * weight / LUNAR_REFERENCE_SKY_NL,
    forwardTransmission: snapshot.forwardTransmission,
    zenithNanoLamberts: snapshot.zenithNanoLamberts * weight,
    adaptationZenithNanoLamberts: snapshot.adaptationZenithNanoLamberts * weight,
  };
}

export function lunarRelativeBrightness(
  state: LunarSkyVisualState, east: number, up: number, north: number,
): number {
  if (up < 0) return 0;
  const [e, u, n] = state.directionENU;
  const dot = Math.max(-1, Math.min(1, e * east + u * up + n * north));
  const position = Math.acos(dot) / Math.PI;
  const broad = sample(2, position);
  const scattering = broad + state.forwardTransmission * (sample(0, position) - broad);
  return state.scaleRelative * scattering * sample(1, Math.min(1, up));
}

export function lunarContrastPenalty(
  state: LunarSkyVisualState, east: number, up: number, north: number,
): number {
  // Resposta relativa inicial (arrel del fons), no fotometria de detecció calibrada.
  return LUNAR_VISUAL_CONTRAST_COEFFICIENT
    * Math.log10(1 + lunarRelativeBrightness(state, east, up, north));
}

function sample(channel: 0 | 1 | 2, t: number): number {
  const pos = t * (LUNAR_SKY_SAMPLES - 1);
  const a = Math.floor(pos);
  const b = Math.min(a + 1, LUNAR_SKY_SAMPLES - 1);
  const from = LUNAR_SKY_TABLE[4 * a + channel]!;
  return from + (pos - a) * (LUNAR_SKY_TABLE[4 * b + channel]! - from);
}
