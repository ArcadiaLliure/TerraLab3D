import { REFERENCE_SKY_CDM2 } from "./naturalNightDisplay";

const ARCSEC_PER_RAD = 180 * 3600 / Math.PI;
const REFERENCE_SKY_MAG_V = 21.5;

/** Mitjana V Lambertiana al disc, vista frontal selenogràfica (0°, 0°), mapa LROC 2025 sRGB. */
export const LROC_REFERENCE_ALBEDO_V = .3774;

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

/** Resposta d'un píxel del detector a una superfície resolta d'1 cd/m² en V.
 * L'escala angular és la del sensor, no els píxels de la previsualització.
 */
export function lunarDetectorResponse(
  zeroMagnitudeElectrons: number, pixelScaleArcsec: number, digitalGain: number, fullWellElectrons: number,
): number {
  if (![zeroMagnitudeElectrons, pixelScaleArcsec, digitalGain, fullWellElectrons]
      .every(x => Number.isFinite(x) && x > 0)) return 0;
  const fluxPerArcsec2 = 10 ** (-.4 * REFERENCE_SKY_MAG_V) / REFERENCE_SKY_CDM2;
  return fluxPerArcsec2 * zeroMagnitudeElectrons * pixelScaleArcsec ** 2 * digitalGain / fullWellElectrons;
}
