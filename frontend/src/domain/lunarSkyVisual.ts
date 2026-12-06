import type { LunarSkySnapshot, SkyEnvironmentSnapshot } from "../contracts/sky_environment_contracts";
import {
  LUNAR_AEROSOL_ALBEDO, LUNAR_AEROSOL_G, LUNAR_ISOTROPIC_PHASE,
  LUNAR_SKY_AIRMASS, LUNAR_SKY_MODEL, LUNAR_SKY_SAMPLES,
} from "./lunarSkyTable";

import { REFERENCE_SKY_CDM2 } from "./naturalNightDisplay";

export const DEFAULT_LUNAR_SKY_ENABLED = true;
// Crumey (2014), eq. (26–27, 32–33). Sota 0,005 cd/m², tram escotòpic.
// Per sobre, continuació monòtona amb el pendent fotòpic i un factor d'unió.
export const CRUMEY_POINT = [6.505e-4, -8.461e-4, 1.772e-4, 7.167e-5] as const;
export const SCOTOPIC_MAX_CDM2 = .005;
export const CRUMEY_JOIN_SCALE = (CRUMEY_POINT[0] + CRUMEY_POINT[1] * SCOTOPIC_MAX_CDM2 ** .25) /
  (CRUMEY_POINT[2] + CRUMEY_POINT[3] * SCOTOPIC_MAX_CDM2 ** .25);
// Geometria de capa emissora de referència (Van Rhijn, altura efectiva de 90 km).
export const AIRGLOW_EARTH_RADIUS_RATIO_SQUARED = (6371 / (6371 + 90)) ** 2;

export function lunarBackgroundZenithReference(sky: SkyEnvironmentSnapshot): number {
  if (!sky.lightPollutionEnabled) return 1;
  let sqm = sky.sqmZenith;
  if (sqm === null && (sky.lightPollutionSource === "manual_bortle" ||
      sky.lightPollutionSource === "manual_magnitude")) {
    // Inversa de la relació NELM–SQM d'Unihedron ja documentada al backend.
    const limit = Math.max(3, Math.min(7.6, sky.visibility.zenithMagnitudeLimit));
    sqm = 5 * (4.316 - Math.log10(10 ** ((7.93 - limit) / 5) - 1));
  }
  return sqm === null || !Number.isFinite(sqm) ? 1 : 10 ** (.4 * Math.max(0, Math.min(10, 21.5 - sqm)));
}

export interface LunarSkyVisualState {
  readonly directionENU: readonly [number, number, number];
  readonly scaleRelative: number;
  readonly moonAirmass: number;
  readonly backgroundZenithRelative: number;
  readonly molecularDepthRGB: readonly [number, number, number];
  readonly aerosolDepthRGB: readonly [number, number, number];
  readonly zenithNanoLamberts: number;
  readonly adaptationZenithNanoLamberts: number;
}

export function lunarSkyVisualState(
  snapshot: LunarSkySnapshot | null | undefined, nightFactor: number, backgroundZenithRelative = 1,
): LunarSkyVisualState | null {
  if (!snapshot || snapshot.model !== LUNAR_SKY_MODEL
      || !Number.isFinite(snapshot.incidentRatio) || snapshot.incidentRatio <= 0
      || !Number.isFinite(snapshot.moonAirmass) || snapshot.moonAirmass < 1
      || !snapshot.directionENU.every(Number.isFinite)
      || !snapshot.molecularDepthRGB?.every(v => Number.isFinite(v) && v >= 0)
      || !snapshot.aerosolDepthRGB?.every(v => Number.isFinite(v) && v >= 0)
      || !Number.isFinite(snapshot.zenithNanoLamberts) || snapshot.zenithNanoLamberts < 0
      || !Number.isFinite(snapshot.adaptationZenithNanoLamberts) || snapshot.adaptationZenithNanoLamberts < 0
      || !Number.isFinite(nightFactor) || nightFactor <= 0) return null;
  const weight = Math.min(1, nightFactor);
  return {
    directionENU: snapshot.directionENU,
    scaleRelative: snapshot.incidentRatio * weight,
    moonAirmass: snapshot.moonAirmass,
    backgroundZenithRelative,
    molecularDepthRGB: snapshot.molecularDepthRGB,
    aerosolDepthRGB: snapshot.aerosolDepthRGB,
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
  const g = LUNAR_AEROSOL_G;
  const r = .75 * (1 + dot * dot) * LUNAR_ISOTROPIC_PHASE;
  const m = (1 - g * g) * LUNAR_ISOTROPIC_PHASE / (1 + g * g - 2 * g * dot) ** 1.5;
  const molecular = state.molecularDepthRGB[1];
  const aerosol = state.aerosolDepthRGB[1];
  const x = sightlineAirmass(up);
  const depth = molecular + aerosol;
  const delta = depth * Math.abs(x - state.moonAirmass);
  const mean = delta < 1e-4 ? 1 - delta / 2 + delta * delta / 6 : -Math.expm1(-delta) / delta;
  return state.scaleRelative * x * Math.exp(-depth * Math.min(x, state.moonAirmass)) * mean
    * (molecular * r + aerosol * LUNAR_AEROSOL_ALBEDO * m);
}

export function lunarContrastPenalty(
  state: LunarSkyVisualState, east: number, up: number, north: number,
  extinctionCoefficient = 0,
): number {
  if (up < 0) return 0;
  const background = moonlessRelativeBrightness(up, extinctionCoefficient, state.backgroundZenithRelative);
  const localMoon = lunarRelativeBrightness(state, east, up, north);
  return 5 * Math.log10(
    crumeyThresholdRoot((background + localMoon) * REFERENCE_SKY_CDM2) /
    crumeyThresholdRoot(background * REFERENCE_SKY_CDM2),
  );
}

export function moonlessRelativeBrightness(up: number, extinctionCoefficient: number, zenith: number): number {
  const u = Math.max(0, Math.min(1, up));
  const projection = 1 / Math.sqrt(1 - AIRGLOW_EARTH_RADIUS_RATIO_SQUARED * (1 - u * u));
  const relativeTransmission = 10 ** (-.4 * extinctionCoefficient * (sightlineAirmass(u) - 1));
  // La capa d'airglow no és tot el cel. La referència natural és el mínim
  // del model (fons dispersat no resolt); no l'extrapolem com si fos una mesura.
  return Math.max(1, projection * relativeTransmission) + Math.max(0, zenith - 1);
}

export function crumeyThresholdRoot(luminanceCdm2: number): number {
  const x = Math.sqrt(Math.sqrt(Math.max(1e-5, luminanceCdm2)));
  const [a, b, c, d] = CRUMEY_POINT;
  return x * (luminanceCdm2 <= SCOTOPIC_MAX_CDM2 ? a + x*b : CRUMEY_JOIN_SCALE * (c + x*d));
}

function sightlineAirmass(up: number): number {
  const pos = Math.sqrt(Math.min(1, up)) * (LUNAR_SKY_SAMPLES - 1);
  const a = Math.floor(pos);
  const b = Math.min(a + 1, LUNAR_SKY_SAMPLES - 1);
  const from = LUNAR_SKY_AIRMASS[a]!;
  return from + (pos - a) * (LUNAR_SKY_AIRMASS[b]! - from);
}
