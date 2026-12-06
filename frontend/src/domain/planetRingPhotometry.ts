/** Radiància de les partícules i conversió al detector, abans del revelat. */

export interface RingPlaneLighting {
  readonly normalOpticalDepth: number;
  /** Producte espectral de l'albedo de dispersió simple per la funció de fase, normalitzada a 4π. */
  readonly singleScatterTimesPhase: number;
  /** Sinus de l'elevació del Sol i de l'observador sobre el mateix pla. */
  readonly solarOpeningSine: number;
  readonly observerOpeningSine: number;
}

/**
 * Solució d'una làmina homogènia de dispersió simple, reflexió i transmissió.
 * Ciarniello et al. (2019), Icarus 317, equació del costat il·luminat. No és una llei
 * calibrada per a Urà: cal ajustar els termes espectrals amb dades de cada família.
 * La resposta exactament de cantell és un límit radiomètric, no una amplada de píxel.
 */
export function ringSingleScatteringIOverF(lighting: RingPlaneLighting): number | null {
  const {normalOpticalDepth: tau, singleScatterTimesPhase: omegaP,
    solarOpeningSine: sun, observerOpeningSine: observer} = lighting;
  if (![tau, omegaP, sun, observer].every(Number.isFinite) ||
      tau < 0 || omegaP < 0 || Math.abs(sun) > 1 || Math.abs(observer) > 1) return null;
  if (tau === 0 || sun === 0 || omegaP === 0) return 0;
  const mu0 = Math.abs(sun), mu = Math.abs(observer);
  const amplitude = omegaP / 4;
  if (mu === 0) return null; // la projecció de cantell requereix perfil vertical o límit integrat
  if (Math.sign(sun) === Math.sign(observer)) {
    return amplitude * (mu0 / (mu0 + mu)) * -Math.expm1(-(tau / mu0 + tau / mu));
  }
  // Integral de transmissió amb el límit analític quan les dues obertures coincideixen.
  const pathDifference = Math.abs(mu0 - mu) / Math.max(mu0, mu);
  const smallestDepth = tau / Math.max(mu0, mu);
  const largestDepth = tau / Math.min(mu0, mu);
  const attenuation = Math.exp(-smallestDepth);
  if (attenuation === 0) return 0;
  if (pathDifference === 0) return amplitude * attenuation * smallestDepth;
  const difference = largestDepth * pathDifference;
  const relative = difference === 0 ? 1 : -Math.expm1(-difference) / difference;
  if (!Number.isFinite(difference)) {
    // Equivalent sense dividir per una diferència infinita quan μ o μ₀ és minúscul.
    return amplitude * attenuation * (Math.min(mu0, mu) / mu) / pathDifference;
  }
  return amplitude * attenuation * (tau / mu) * relative;
}

const ARCSEC_IN_RAD = Math.PI / (180 * 3600);
/** NASA NSSDC, Sun Fact Sheet: V(1,0) = −26,74 en el sistema visual. */
const SUN_V_MAG_AT_ONE_AU = -26.74;

export interface RingVDetectorCalibration {
  readonly zeroMagnitudeElectronsAboveAtmosphere: number;
  readonly pixelScaleArcsec: number;
  readonly digitalGain: number;
  readonly fullWellElectrons: number;
  readonly atmosphericTransmissionV: number;
}

/**
 * Excés de senyal V lineal sobre el pedestal. I/F = π·I/Fsolar.
 * Rep el factor de radiància ja integrat per PSF/cobertura en cada píxel.
 * El zero de magnitud incorpora el temps de subpresa; no multipliquem per
 * exposició ni apilat aquí. Aquest model no converteix filtres IR en RGB.
 */
export function ringDetectorVSignal(
  iOverF: number, heliocentricDistanceAu: number, calibration: RingVDetectorCalibration,
): number | null {
  const {zeroMagnitudeElectronsAboveAtmosphere: zero, pixelScaleArcsec: scale,
    digitalGain: gain, fullWellElectrons: capacity, atmosphericTransmissionV: transmission} = calibration;
  if (![iOverF, heliocentricDistanceAu, zero, scale, gain, capacity, transmission].every(Number.isFinite) ||
      iOverF < 0 || heliocentricDistanceAu <= 0 || zero <= 0 || scale <= 0 || gain <= 0 || capacity <= 0 ||
      transmission < 0 || transmission > 1) return null;
  const skySolidAngle = (scale * ARCSEC_IN_RAD) ** 2;
  const sunFluxInZeroUnits = 10 ** (-0.4 * SUN_V_MAG_AT_ONE_AU) / (heliocentricDistanceAu ** 2);
  return iOverF * sunFluxInZeroUnits * skySolidAngle / Math.PI * transmission * zero * gain / capacity;
}
