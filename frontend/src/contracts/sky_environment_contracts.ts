import type { LunarSkyVisualState } from "../domain/lunarSkyVisual";

/**
 * Contractes tipats per a l'estat complet de l'entorn del cel,
 * atmosfera, contaminació lumínica i visibilitat.
 * 
 * Rebut via WebSocket des del backend (SkyEnvironmentSnapshot).
 */

export interface SkyVisibilityState {
  readonly zenithMagnitudeLimit: number;
  /** Extinció fotomètrica de banda V, en mag/massa d’aire. */
  readonly extinctionCoefficient: number;
  readonly twilightSuppression: number;
  readonly fadeWidthMag: number;
  readonly skyBrightnessNormalized: number;
  readonly useVisualMagnitude?: boolean;
  readonly lunarContrast?: LunarSkyVisualState;
  readonly displayReferenceMagnitude?: number;
}

export interface AutomaticLightPollutionEstimate {
  readonly heuristic: boolean;
  readonly empiricalSupport?: boolean | null;
  readonly relativeIndex: number | null;
  readonly cause: string | null;
  readonly product: string | null;
  readonly sha256: string | null;
  readonly modelVersion: string | null;
  readonly calibrationId: string | null;
  readonly limitingMagnitudeV: number | null;
  readonly uncertaintyMag: number | null;
  readonly sampledCoverage: number | null;
}

export interface LunarSkySnapshot {
  readonly model: string;
  readonly directionENU: readonly [number, number, number];
  readonly incidentRatio: number;
  readonly moonAirmass: number;
  readonly molecularDepthRGB: readonly [number, number, number];
  readonly aerosolDepthRGB: readonly [number, number, number];
  readonly zenithNanoLamberts: number;
  readonly adaptationZenithNanoLamberts: number;
}

export interface SkyEnvironmentSnapshot {
  readonly generation: number;
  readonly solarSystemGeneration: number;
  
  // Solar / Twilight
  readonly sunAltitudeDeg: number;
  readonly sunAzimuthDeg: number;
  readonly sunDirectionENU: readonly [number, number, number];
  readonly twilightPhase: "day" | "civil" | "nautical" | "astronomical" | "night";
  readonly twilightFactor: number;
  
  // Atmosphere
  readonly atmosphereEnabled: boolean;
  /** Terbolesa visual (2 clar, 10 boirós); independent de Bortle. */
  readonly turbidity: number;
  readonly horizonHaze: number;
  /** Profunditat òptica zenital RGB. El canal verd aproxima V per al disc directe, no per a la dispersió del cel. */
  readonly lunarOpticalDepthRGB?: readonly [number, number, number];
  readonly lunarSky?: LunarSkySnapshot | null;
  
  // Light Pollution
  readonly lightPollutionEnabled: boolean;
  readonly lightPollutionMode: "automatic" | "bortle" | "magnitude";
  readonly lightPollutionSource: "dataset" | "manual_bortle" | "manual_magnitude" | "fallback" | "unavailable";
  readonly bortleClass: number | null;
  readonly sqmZenith: number | null;
  readonly configuredMagnitudeLimit: number | null;
  readonly automaticEstimate?: AutomaticLightPollutionEstimate | null;
  readonly artificialBrightnessNormalized?: number;
  
  // Computed visibility parameters
  readonly visibility: SkyVisibilityState;

  // Shared linear-sRGB palette: authoritative input for both sky rendering
  // and the renderer-side diffuse-light approximation.
  readonly zenithColorLinear: readonly [number, number, number];
  readonly horizonColorLinear: readonly [number, number, number];
  readonly groundColorLinear: readonly [number, number, number];
  readonly skyDiffuseIntensity: number;
  /** Scientific disc geometry and separate atmospheric response. */
  readonly solarDiscTransmission: number;
  readonly skyEclipseDimmingFactor: number;
}
