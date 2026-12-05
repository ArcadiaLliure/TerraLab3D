import { LUNAR_REFERENCE_SKY_NL } from "./lunarSkyTable";

/** Pantalla sRGB de referència; no és una lectura del monitor. */
const DISPLAY_WHITE_CDM2 = 80;
const DISPLAY_ADAPTATION_CDM2 = DISPLAY_WHITE_CDM2 / 2;
const NANOLAMBERT_TO_CDM2 = 1e-5 / Math.PI;
const REFERENCE_SKY_CDM2 = LUNAR_REFERENCE_SKY_NL * NANOLAMBERT_TO_CDM2;

/**
 * Aproximació de pantalla segons Ward (1994), no un model complet de la visió nocturna.
 * El zenit és una referència d'adaptació estable que no canvia en girar la càmera.
 * Retorna RGB lineal neutre per cada unitat de fons natural de referència en banda V.
 */
export function naturalNightLinearExposure(lunarZenithNanoLamberts: number): number {
  const zenithMoonCdm2 = Number.isFinite(lunarZenithNanoLamberts)
    ? Math.max(0, lunarZenithNanoLamberts) * NANOLAMBERT_TO_CDM2 : 0;
  const adaptationCdm2 = REFERENCE_SKY_CDM2 + zenithMoonCdm2;
  const contrastScale = ((1.219 + DISPLAY_ADAPTATION_CDM2 ** 0.4) /
    (1.219 + adaptationCdm2 ** 0.4)) ** 2.5;
  return REFERENCE_SKY_CDM2 * contrastScale / DISPLAY_WHITE_CDM2;
}
