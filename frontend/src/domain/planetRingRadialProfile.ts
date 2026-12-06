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

type RadialVertex = readonly [x: number, y: number, radiusKm: number];

/** Retalla el quadrat del píxel per una isoradial del model afí local. */
function clipRadial(
  polygon: readonly RadialVertex[], radiusKm: number, keepOutside: boolean,
): RadialVertex[] {
  const clipped: RadialVertex[] = [];
  if (polygon.length === 0) return clipped;
  let previous = polygon[polygon.length - 1]!;
  let previousInside = keepOutside ? previous[2] >= radiusKm : previous[2] <= radiusKm;
  for (const current of polygon) {
    const currentInside = keepOutside ? current[2] >= radiusKm : current[2] <= radiusKm;
    if (previousInside !== currentInside) {
      const t = (radiusKm - previous[2]) / (current[2] - previous[2]);
      clipped.push([previous[0] + t * (current[0] - previous[0]),
        previous[1] + t * (current[1] - previous[1]), radiusKm]);
    }
    if (currentInside) clipped.push(current);
    previous = current;
    previousInside = currentInside;
  }
  return clipped;
}

function integrateLinearStrip(
  pixel: readonly RadialVertex[], lo: number, hi: number, lowValue: number, highValue: number,
): number {
  const polygon = clipRadial(clipRadial(pixel, lo, true), hi, false);
  if (polygon.length < 3) return 0;
  const first = polygon[0]!;
  const value = (radius: number): number =>
    lowValue + (highValue - lowValue) * Math.max(0, Math.min(1, (radius - lo) / (hi - lo)));
  let sum = 0;
  for (let i = 1; i + 1 < polygon.length; i++) {
    const b = polygon[i]!, c = polygon[i + 1]!;
    const area = 0.5 * Math.abs((b[0] - first[0]) * (c[1] - first[1]) -
      (b[1] - first[1]) * (c[0] - first[0]));
    // Una funció afí s'integra exactament amb el valor mitjà dels tres vèrtexs.
    sum += area * (value(first[2]) + value(b[2]) + value(c[2])) / 3;
  }
  return sum;
}

/**
 * Mitjana del perfil sobre el quadrat d'un píxel projectat. radiusKm i el
 * gradient (km per píxel) són els del perfil local, després de desprojectar.
 * Integració exacta per a un radi afí dins d'aquest píxel; la curvatura del
 * radi i les oclusions dins de píxel requereixen subdivisió al consumidor.
 * Un rang min/max amb pesos uniformes no és equivalent a aquest integral:
 * en diagonal, menys àrea del píxel cau prop dels extrems.
 */
export function meanRadialProfileOverPixel(
  profile: RingRadialProfile, radiusKm: number, radiusDx: number, radiusDy: number,
): number {
  const {innerKm, outerKm, radialIntegralKm} = profile;
  const width = outerKm - innerKm;
  if (![width, radiusKm, radiusDx, radiusDy, radialIntegralKm].every(Number.isFinite) ||
      !(width > 0 && radialIntegralKm > 0)) return 0;
  const halfSpan = (Math.abs(radiusDx) + Math.abs(radiusDy)) * 0.5;
  if (radiusKm + halfSpan < innerKm || radiusKm - halfSpan > outerKm) return 0;
  const density = radialIntegralKm / width;
  if (profile.kind === "triangle" && !(profile.peakKm > innerKm && profile.peakKm < outerKm)) return 0;

  // Amb el gradient zero, retornem el valor local; evita regió nul·la a
  // la discontinuïtat si el radi és el mateix a tot el píxel.
  if (radiusKm + halfSpan === radiusKm - halfSpan) {
    if (profile.kind === "uniform") return density;
    return 2 * density * (radiusKm <= profile.peakKm ?
      (radiusKm - innerKm) / (profile.peakKm - innerKm) :
      (outerKm - radiusKm) / (outerKm - profile.peakKm));
  }
  const corner = (x: number, y: number): RadialVertex => [x, y, radiusKm + radiusDx * x + radiusDy * y];
  const pixel = [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)];
  if (profile.kind === "uniform") return integrateLinearStrip(pixel, innerKm, outerKm, density, density);
  const peak = 2 * density;
  return integrateLinearStrip(pixel, innerKm, profile.peakKm, 0, peak) +
    integrateLinearStrip(pixel, profile.peakKm, outerKm, peak, 0);
}
