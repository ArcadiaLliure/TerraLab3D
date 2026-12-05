import { LUNAR_REFERENCE_SKY_NL } from "./lunarSkyTable";

const ARCSEC_PER_RAD = 180 * 3600 / Math.PI;
const REFERENCE_SKY_MAG_V = 21.5;
const REFERENCE_SKY_CDM2 = LUNAR_REFERENCE_SKY_NL * 1e-5 / Math.PI;

/** Mitjana V Lambertiana al disc, vista frontal selenogràfica (0°, 0°), mapa LROC 2025 sRGB. */
export const LROC_REFERENCE_ALBEDO_V = .3774;
export const LUNAR_DISPLAY_WHITE_CDM2 = 80;
export const LUNAR_DISPLAY_SHOULDER = 1.4;
export const LUNAR_DISPLAY_MEAN_CEILING = .70;
export const LUNAR_HIGHLIGHT_KNEE = .78;
export const LUNAR_HIGHLIGHT_SPAN = .20;

export function lunarDiscMeanLuminance(
  apparentMagnitude: number | null, angularRadiusDeg: number,
): number | null {
  if (apparentMagnitude === null || !Number.isFinite(apparentMagnitude) || apparentMagnitude < -18
      || apparentMagnitude > 10 || !Number.isFinite(angularRadiusDeg)
      || angularRadiusDeg < .05 || angularRadiusDeg > 1) return null;
  const radiusRad = angularRadiusDeg * Math.PI / 180;
  const areaArcsec2 = 4 * Math.PI * Math.sin(radiusRad / 2) ** 2 * ARCSEC_PER_RAD ** 2;
  return REFERENCE_SKY_CDM2 * 10 ** (-.4 * (apparentMagnitude - REFERENCE_SKY_MAG_V)) / areaArcsec2;
}

/** Compensa la fase mitjana del mapa Lambert; la magnitud ja incorpora la fase i la distància. */
export function lunarDiscPhotometricGain(
  magnitude: number | null, angularRadius: number, phaseAngle: number,
): {readonly scale: number; readonly mean: number; readonly weight: number} {
  const mean = lunarDiscMeanLuminance(magnitude, angularRadius);
  if (mean === null || !Number.isFinite(phaseAngle) || phaseAngle < 0 || phaseAngle >= 175) {
    return {scale: 0, mean: 0, weight: 0};
  }
  const phi = phaseAngle * Math.PI / 180;
  const meanLambert = (2 / 3) * (Math.sin(phi) + (Math.PI - phi) * Math.cos(phi)) / Math.PI;
  // Fora del domini útil d'un Lambert de referència, retorn progressiu a la presentació existent.
  const t = Math.max(0, Math.min(1, (175 - phaseAngle) / 10));
  return {scale: mean / meanLambert, mean, weight: t * t * (3 - 2 * t)};
}
