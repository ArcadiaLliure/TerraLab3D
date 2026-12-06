/** Extinció visual aproximada del disc lunar a ull nu, sense Three.js. */

/** Kasten–Young, com a l'extinció estel·lar; la carena no intervé. */
export function lunarDiscAirMass(altitudeDeg: number): number {
  const h = Number.isFinite(altitudeDeg) ? Math.max(0, Math.min(90, altitudeDeg)) : 90;
  return h >= 90 ? 1 : 1 / (
    Math.sin(h * Math.PI / 180) + 0.50572 * Math.pow(h + 6.07995, -1.6364)
  );
}

/** T absoluta: substitueix, no multiplica, cap atenuació escalar del disc. */
export function lunarDiscTransmission(
  opticalDepth: readonly [number, number, number],
  altitudeDeg: number,
  output: [number, number, number] = [1, 1, 1],
): readonly [number, number, number] {
  const x = lunarDiscAirMass(altitudeDeg);
  output[0] = Math.exp(-x * opticalDepth[0]);
  output[1] = Math.exp(-x * opticalDepth[1]);
  output[2] = Math.exp(-x * opticalDepth[2]);
  return output;
}

/** El mateix coeficient V de la columna lunar, en magnituds per massa d'aire. */
export function eyeAtmosphericExtinction(sky: {
  readonly atmosphereEnabled: boolean;
  readonly lunarOpticalDepthRGB?: readonly [number, number, number] | null;
  readonly visibility: {readonly extinctionCoefficient: number};
}): number {
  if (!sky.atmosphereEnabled) return 0;
  const depth = sky.lunarOpticalDepthRGB?.[1];
  return depth !== undefined && Number.isFinite(depth) && depth >= 0
    ? depth * 2.5 / Math.LN10 : sky.visibility.extinctionCoefficient;
}
