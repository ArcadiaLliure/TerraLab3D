import { Group, Mesh, ShaderMaterial } from "three";
import { lunarContrastPenalty, lunarRelativeBrightness, lunarSkyVisualState } from "../domain/lunarSkyVisual";
import { naturalNightLinearExposure } from "../domain/naturalNightDisplay";
import { AtmosphereRenderer } from "../view/three/AtmosphereRenderer";
import { StarFieldRenderer } from "../view/three/StarFieldRenderer";
import { StarVisibilityEvaluator } from "../view/three/picking/StarVisibilityEvaluator";
import { DEFAULT_SKY_VISIBILITY } from "../contracts/sky_visibility_defaults";

function assert(condition: unknown, message = "regressió del model lunar"): asserts condition {
  if (!condition) throw new Error(message);
}

const up = Math.SQRT1_2;
const snapshot = {
  model: "lunar-single-scatter-v1", incidentRatio: 936.33, moonAirmass: 1.4126,
  molecularDepthRGB: [.04971, .097, .19864] as const,
  aerosolDepthRGB: [.10726, .1332585093, .16771] as const,
  directionENU: [0, up, up] as const, zenithNanoLamberts: 1000, adaptationZenithNanoLamberts: 600,
};
const state = lunarSkyVisualState(snapshot, 1);
assert(state);
assert(!lunarSkyVisualState(snapshot, 0));
assert(!lunarSkyVisualState({...snapshot, moonAirmass: NaN}, 1));
assert(!lunarSkyVisualState({...snapshot, aerosolDepthRGB: [0, -1, 0]}, 1));
assert(!lunarSkyVisualState({...snapshot, zenithNanoLamberts: NaN}, 1));
assert(lunarSkyVisualState(snapshot, .5)?.zenithNanoLamberts === 500);
assert(lunarSkyVisualState(snapshot, .5)?.adaptationZenithNanoLamberts === 300);
const moonlessExposure = naturalNightLinearExposure(0);
assert(moonlessExposure > 0 && moonlessExposure < .001, "el cel natural fosc no és negre");
assert(naturalNightLinearExposure(NaN) === moonlessExposure);
const skyExposure = naturalNightLinearExposure(snapshot.adaptationZenithNanoLamberts);
assert(skyExposure < moonlessExposure, "l’adaptació no augmenta l’exposició quan el zenit s’aclareix");
const close = lunarRelativeBrightness(state, 0, up, up);
assert(close > lunarRelativeBrightness(state, 0, up, -up));
assert(lunarRelativeBrightness(state, 0, -up, up) === 0);
const fromZenith = {...state, directionENU: [0, 1, 0] as const, moonAirmass: 1};
const at = (separation: number) => {
  const rad = separation * Math.PI / 180;
  return lunarRelativeBrightness(fromZenith, Math.sin(rad), Math.cos(rad), 0);
};
assert(at(0) / at(.6) < 1.002 && at(5) > at(25), "gradient continu, sense nucli afegit");
assert(Math.abs(close - 80.805) < .15, "mateixa integració de la columna que al backend");
const hazy = {...state, aerosolDepthRGB: [.24, .32, .40] as const};

const skyRoot = new Group();
const atmosphere = new AtmosphereRenderer(skyRoot);
const uniforms = ((skyRoot.children[0] as Mesh).material as ShaderMaterial).uniforms;
const texture = uniforms.u_lunarSkyLut!.value;
const revision = texture.version;
atmosphere.setLunarSky(state);
assert(uniforms.u_lunarSkyScale!.value > 0);
assert(uniforms.u_naturalNightExposure!.value === skyExposure);
assert(uniforms.u_lunarSkyDirection!.value.equals({ x: 0, y: up, z: -up }));
atmosphere.setLunarSky(hazy);
assert(uniforms.u_lunarSkyAerosolDepth!.value.y === .32);
assert(texture.version === revision);
atmosphere.setLunarSky(null);
assert(Number(uniforms.u_lunarSkyScale!.value) === 0);
assert(uniforms.u_naturalNightExposure!.value === moonlessExposure);

const field = new StarFieldRenderer();
field.updateVisibilityUniforms(DEFAULT_SKY_VISIBILITY);
field.setLunarSky(state);
const direction = {x: 0, y: up, z: -up};
const base = StarVisibilityEvaluator.evaluate(1, 45, DEFAULT_SKY_VISIBILITY, true, direction);
const withMoon = StarVisibilityEvaluator.evaluate(1, 45, field.getVisibilityState()!, true, direction);
assert(withMoon.visible);
assert(Math.abs(base.effectiveLimit - withMoon.effectiveLimit - lunarContrastPenalty(state, 0, up, up)) < 1e-10);
const faintMag = Math.min(withMoon.effectiveLimit + 0.05, base.effectiveLimit - .1);
assert(StarVisibilityEvaluator.evaluate(faintMag, 45, DEFAULT_SKY_VISIBILITY, true, direction).visible);
assert(!StarVisibilityEvaluator.evaluate(faintMag, 45, field.getVisibilityState()!, true, direction).visible);
field.setLunarSky(null);
assert(field.getVisibilityState() === DEFAULT_SKY_VISIBILITY);
field.dispose();
let disposed = false;
texture.addEventListener("dispose", () => { disposed = true; });
atmosphere.dispose();
assert(disposed);
console.log("7.1-E: taula persistent, marc ENU i contrast/selecció verificats.");
