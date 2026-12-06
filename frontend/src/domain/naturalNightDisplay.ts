import { LUNAR_REFERENCE_SKY_NL } from "./lunarSkyTable";

/** Pantalla sRGB de referència; no és una lectura del monitor. */
export const DISPLAY_WHITE_CDM2 = 80;
export const NANOLAMBERT_TO_CDM2 = 1e-5 / Math.PI;
export const REFERENCE_SKY_CDM2 = LUNAR_REFERENCE_SKY_NL * NANOLAMBERT_TO_CDM2;
export const WARD_COEFFICIENT = 1.219;
export const WARD_DISPLAY_NUMERATOR = WARD_COEFFICIENT + (DISPLAY_WHITE_CDM2 / 2) ** .4;
export const WARD_DISPLAY_PEAK = WARD_DISPLAY_NUMERATOR ** 2.5 / DISPLAY_WHITE_CDM2;

/** Ward (1994): guany lineal de pantalla per cd/m² de l'escena. */
export function wardDisplayGain(adaptationCdm2: number): number {
  return (WARD_DISPLAY_NUMERATOR / (WARD_COEFFICIENT + Math.max(0, adaptationCdm2) ** .4)) ** 2.5
    / DISPLAY_WHITE_CDM2;
}

/** Adaptació difusa, fixada al fons zenital sense Lluna en la comparació del commutador. */
export function naturalNightLinearExposure(backgroundZenithRelative: number): number {
  const relative = Number.isFinite(backgroundZenithRelative) ? Math.max(1, backgroundZenithRelative) : 1;
  return REFERENCE_SKY_CDM2 * wardDisplayGain(REFERENCE_SKY_CDM2 * relative);
}
