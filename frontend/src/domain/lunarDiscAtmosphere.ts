/** Extinció visual aproximada del disc lunar a ull nu, sense Three.js. */

const MAGNITUDE_TO_OPTICAL_DEPTH = Math.log(10) / 2.5;
const REFERENCE_WAVELENGTH_NM = 550;
const RGB_SAMPLE_WAVELENGTHS_NM = [650, REFERENCE_WAVELENGTH_NM, 460] as const;
const SEA_LEVEL_RAYLEIGH_DEPTH_V = 0.097;
const REFERENCE_TURBIDITY = 2.5;
const AEROSOL_ANGSTROM_EXPONENT = 1.3;

export interface LunarDiscAtmosphere {
  readonly atmosphereEnabled: boolean;
  /** Terbolesa visual del model atmosfèric, no una mesura d'AOD. */
  readonly turbidity: number;
  /** Extinció zenital en magnituds per massa d'aire, banda V. */
  readonly extinctionCoefficient: number;
}

/** Kasten–Young, com a l'extinció estel·lar; la carena no intervé. */
export function lunarDiscAirMass(altitudeDeg: number): number {
  const h = Number.isFinite(altitudeDeg) ? Math.max(0, Math.min(90, altitudeDeg)) : 90;
  return h >= 90 ? 1 : 1 / (
    Math.sin(h * Math.PI / 180) + 0.50572 * Math.pow(h + 6.07995, -1.6364)
  );
}

export function prepareLunarOpticalDepth(atmosphere: LunarDiscAtmosphere): readonly [number, number, number] {
  if (!atmosphere.atmosphereEnabled || !Number.isFinite(atmosphere.extinctionCoefficient)) return [0, 0, 0];
  const depthV = Math.max(0, atmosphere.extinctionCoefficient) * MAGNITUDE_TO_OPTICAL_DEPTH;
  const molecular = Math.min(SEA_LEVEL_RAYLEIGH_DEPTH_V, depthV);
  const turbidity = Number.isFinite(atmosphere.turbidity)
    ? Math.max(1, Math.min(10, atmosphere.turbidity))
    : REFERENCE_TURBIDITY;
  const aerosol = (depthV - molecular) * turbidity / REFERENCE_TURBIDITY;
  const depthAt = (wavelength: number) => {
    const ratio = REFERENCE_WAVELENGTH_NM / wavelength;
    return molecular * ratio ** 4 + aerosol * ratio ** AEROSOL_ANGSTROM_EXPONENT;
  };
  return [depthAt(RGB_SAMPLE_WAVELENGTHS_NM[0]), depthAt(RGB_SAMPLE_WAVELENGTHS_NM[1]), depthAt(RGB_SAMPLE_WAVELENGTHS_NM[2])];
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
