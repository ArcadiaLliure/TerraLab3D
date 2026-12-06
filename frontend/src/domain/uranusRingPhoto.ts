import type { RingRadialProfile } from "./planetRingRadialProfile";
import type { UranusRingPhotoSample } from "../contracts/uranus_ring_contracts";

const ids = new Set(["6", "5", "4", "alpha", "beta", "eta", "gamma", "delta", "lambda",
  "epsilon", "zeta", "mu", "nu", "eta-c", "delta-c", "zeta-c", "zeta-cc"]);
export type Vec3 = readonly [number, number, number];

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** Tanca per defecte amb perfils provisionals, staleness o banda no compatible. */
export function validUranusPhotoSample(
  p: UranusRingPhotoSample | null | undefined, timestampMs: number, observerGeneration: number,
): p is UranusRingPhotoSample {
  if (p?.schema !== "terralab.uranus-ring-photo.v1" || p.status !== "validated" || p.band !== "V" ||
      !Number.isFinite(timestampMs) || Date.parse(p.timestampUtc) !== timestampMs ||
      p.observerGeneration !== observerGeneration || typeof p.provenance !== "string" ||
      p.provenance.trim().length === 0 || !finitePositive(p.heliocentricDistanceAu) ||
      !Array.isArray(p.sunDirectionENU) || p.sunDirectionENU.length !== 3 ||
      !p.sunDirectionENU.every(Number.isFinite) || Math.abs(Math.hypot(...p.sunDirectionENU) - 1) > 1e-6 ||
      !Array.isArray(p.components) || p.components.length === 0 || p.components.length > ids.size) return false;
  const seen = new Set<string>();
  for (const c of p.components as readonly UranusRingPhotoSample["components"][number][]) {
    if (!c || !ids.has(c.id) || seen.has(c.id) || !finitePositive(c.semiMajorKm) ||
        !Number.isFinite(c.eccentricity) || c.eccentricity < 0 || c.eccentricity >= 1 ||
        !Array.isArray(c.focalToENUQuaternion) || c.focalToENUQuaternion.length !== 4 ||
        Math.abs(Math.hypot(...c.focalToENUQuaternion) - 1) > 1e-6 ||
        !c.focalToENUQuaternion.every(Number.isFinite)) return false;
    seen.add(c.id);
    const v = c.radiance, apo = c.radianceAtApoapsis;
    if (!validProfile(v) || (apo !== undefined && (!validProfile(apo) || v.kind !== apo.kind)) ||
        Math.max(v.radialIntegralKm,apo?.radialIntegralKm ?? 0) <= 0) return false;
  }
  return true;
}

function validProfile(v: RingRadialProfile): boolean {
  return !!v && finitePositive(v.innerKm) && finitePositive(v.outerKm) && v.outerKm > v.innerKm &&
    Number.isFinite(v.radialIntegralKm) && v.radialIntegralKm >= 0 &&
    (v.kind === "uniform" || (v.kind === "triangle" && v.peakKm > v.innerKm && v.peakKm < v.outerKm));
}

export function radialProfileAtAnomaly(
  peri: RingRadialProfile, apo: RingRadialProfile | undefined, cosAnomaly: number,
): RingRadialProfile {
  if (!apo) return peri;
  const t = (1 - Math.max(-1,Math.min(1,cosAnomaly))) / 2;
  const mix = (a: number,b: number) => a+(b-a)*t;
  const innerKm = mix(peri.innerKm,apo.innerKm), outerKm = mix(peri.outerKm,apo.outerKm);
  const radialIntegralKm = mix(peri.radialIntegralKm,apo.radialIntegralKm);
  return peri.kind === "triangle" && apo.kind === "triangle" ?
    {kind:"triangle",innerKm,outerKm,peakKm:mix(peri.peakKm,apo.peakKm),radialIntegralKm} :
    {kind:"uniform",innerKm,outerKm,radialIntegralKm};
}

/** Semieix equivalent al radi focal mesurat en el pla, en km. */
export function focalRadiusKm(x: number, y: number, eccentricity: number): number {
  return (Math.hypot(x, y) + eccentricity * x) / (1 - eccentricity * eccentricity);
}

/** Intersecció positiva del raig amb el pla focal z=0. */
export function intersectFocalPlane(ray: Vec3, center: Vec3): Vec3 | null {
  if (Math.abs(ray[2]) < 1e-12) return null;
  const scale = center[2] / ray[2];
  return scale > 0 ? [scale * ray[0] - center[0], scale * ray[1] - center[1], 0] : null;
}

/** Ocultació paral·lela en el marc del cos: reutilitzable per observador i Sol. */
export function ellipsoidBlocks(point: Vec3, toSource: Vec3, inverseRadii: Vec3): boolean {
  const x = point[0] * inverseRadii[0], y = point[1] * inverseRadii[1], z = point[2] * inverseRadii[2];
  const vx = toSource[0] * inverseRadii[0], vy = toSource[1] * inverseRadii[1], vz = toSource[2] * inverseRadii[2];
  const t = x * vx + y * vy + z * vz;
  if (t >= 0) return false;
  const f = t / (vx * vx + vy * vy + vz * vz);
  return (x - f * vx)**2 + (y - f * vy)**2 + (z - f * vz)**2 < 1;
}

/** Convolució separable del nucli PSF de la càmera. El marge es reserva abans. */
export function ringGaussianCore(values: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma < 0.1) return values;
  const radius = Math.ceil(4 * sigma);
  const weights = Array.from({length: 2 * radius + 1}, (_, i) => Math.exp(-0.5 * ((i - radius) / sigma)**2));
  const sum = weights.reduce((s, v) => s + v, 0);
  const horizontal = new Float32Array(values.length), output = new Float32Array(values.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let light = 0;
    for (let k = Math.max(-radius, -x); k <= Math.min(radius, width - x - 1); k++) {
      light += weights[k + radius]! * values[y * width + x + k]!;
    }
    horizontal[y * width + x] = light / sum;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let light = 0;
    for (let k = Math.max(-radius, -y); k <= Math.min(radius, height - y - 1); k++) {
      light += weights[k + radius]! * horizontal[(y + k) * width + x]!;
    }
    output[y * width + x] = light / sum;
  }
  return output;
}
