/** Perfils radials en km. La mitjana sobre la petjada no eixampla la banda. */
export type RingRadialProfile =
  | { kind: "uniform"; innerKm: number; outerKm: number; radialIntegralKm: number }
  | { kind: "triangle"; innerKm: number; peakKm: number; outerKm: number; radialIntegralKm: number };

/**
 * Integral d'un perfil uniforme o triangular sobre un interval radial, dividida
 * per l'amplada mostrejada. El tipus de magnitud (I/F normalitzat o τ) l'escull
 * el consumidor: no es fa cap conversió de brillantor en profunditat.
 */
export function meanRadialProfile(profile: RingRadialProfile, fromKm: number, toKm: number): number {
  const {innerKm, outerKm, radialIntegralKm} = profile;
  const width = outerKm - innerKm;
  const a = Math.max(fromKm, innerKm);
  const b = Math.min(toKm, outerKm);
  if (!Number.isFinite(width) || !Number.isFinite(toKm - fromKm) ||
      !Number.isFinite(radialIntegralKm) || !(b > a && width > 0 && radialIntegralKm > 0)) return 0;
  if (profile.kind === "uniform") return radialIntegralKm / width * ((b - a) / (toKm - fromKm));
  const {peakKm} = profile;
  if (!(peakKm > innerKm && peakKm < outerKm)) return 0;
  const peak = 2 * radialIntegralKm / width;
  const leftEnd = Math.min(b, peakKm);
  const rightStart = Math.max(a, peakKm);
  let normalizedArea = 0;
  if (leftEnd > a) {
    normalizedArea += (leftEnd - a) * ((leftEnd - innerKm) + (a - innerKm)) / (2 * (peakKm - innerKm));
  }
  if (b > rightStart) {
    normalizedArea += (b - rightStart) * ((outerKm - b) + (outerKm - rightStart)) / (2 * (outerKm - peakKm));
  }
  return peak * (normalizedArea / (toKm - fromKm));
}

/** Radi d'una el·lipse focal. L'anomalia es mesura des del periàpside, no des del meridià de la textura. */
export function eccentricRingRadiusKm(semiMajorKm: number, eccentricity: number, trueAnomalyRad: number): number {
  if (!(Number.isFinite(semiMajorKm) && semiMajorKm > 0 &&
    eccentricity >= 0 && eccentricity < 1 && Number.isFinite(trueAnomalyRad))) return NaN;
  return semiMajorKm * (1 - eccentricity * eccentricity) / (1 + eccentricity * Math.cos(trueAnomalyRad));
}
