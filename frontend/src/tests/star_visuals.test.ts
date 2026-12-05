import {
  computeStarFovScale,
  computeStarPointSizeDevicePx,
} from "../view/three/shaders/starVisualParams";
import { DEFAULT_SKY_VISIBILITY } from "../contracts/sky_visibility_defaults";
import { StarVisibilityEvaluator } from "../view/three/picking/StarVisibilityEvaluator";
import { STAR_VERTEX_SHADER } from "../view/three/shaders/starShader";
import { StarFieldRenderer } from "../view/three/StarFieldRenderer";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) passed++;
  else {
    failed++;
    console.error(`FAIL: ${message}`);
  }
}

function approximately(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

const referenceScale = computeStarFovScale(45.0);
const wideScale = computeStarFovScale(120.0);
const telescopeScale = computeStarFovScale(13.2);

assert(approximately(referenceScale, 1.0, 1e-12), "45° is the neutral star-size FOV");
assert(wideScale < referenceScale, "wide FOV reduces stellar point diameter");
assert(telescopeScale > referenceScale, "narrow FOV increases stellar point diameter");
assert(
  computeStarFovScale(0.0001) === 1.2,
  "extreme telescope FOV is capped",
);
assert(
  computeStarFovScale(179.0) === 0.72,
  "extreme wide FOV keeps a visible lower bound",
);
assert(
  computeStarFovScale(1.0) <= 1.2 && computeStarFovScale(0.8) === computeStarFovScale(0.5),
  "narrow zoom does not inflate stars beyond the tight cap",
);

const magnitude = 2.0;
const widePointPx = computeStarPointSizeDevicePx(magnitude, wideScale, 1.0);
const referencePointPx = computeStarPointSizeDevicePx(magnitude, referenceScale, 1.0);
const telescopePointPx = computeStarPointSizeDevicePx(magnitude, telescopeScale, 1.0);

assert(
  widePointPx < referencePointPx && referencePointPx < telescopePointPx,
  "rendered point size follows the FOV scale",
);
assert(
  approximately(
    computeStarPointSizeDevicePx(magnitude, referenceScale, 2.0),
    referencePointPx * 2.0,
    1e-12,
  ),
  "device-pixel ratio remains independent from FOV adaptation",
);

const visibility = { ...DEFAULT_SKY_VISIBILITY, extinctionCoefficient: 0.25, twilightSuppression: 0 };
const atZenith = StarVisibilityEvaluator.evaluate(0, 90, visibility);
const atHorizon = StarVisibilityEvaluator.evaluate(0, 0, visibility);
assert(atZenith.effectiveLimit === visibility.zenithMagnitudeLimit, "no differential extinction at zenith");
assert(approximately(atZenith.effectiveLimit - atHorizon.effectiveLimit, 9.23, 0.01), "stable extinction at astronomical horizon");
assert(atHorizon.effectiveLimit === StarVisibilityEvaluator.evaluate(0, -5, visibility).effectiveLimit, "clamp extinction below the astronomical horizon");
assert(STAR_VERTEX_SHADER.includes(`vAlpha < ${StarVisibilityEvaluator.MINIMUM_PICKABLE_ALPHA}`), "shader and picker share the alpha threshold");
assert(StarVisibilityEvaluator.evaluate(atZenith.effectiveLimit - 0.1, 90, visibility).visible, "faded visible stars are pickable");
assert(!StarVisibilityEvaluator.evaluate(atZenith.effectiveLimit - 0.01, 90, visibility).visible, "sub-threshold stars are not pickable");
assert(StarVisibilityEvaluator.evaluate(4.5,90,visibility,true).alpha===1,"visibility is independent from the display transfer");
assert(StarVisibilityEvaluator.evaluate(atZenith.effectiveLimit-.1,90,visibility,true).visible,"an admissible faint source remains pickable");
const bright=StarVisibilityEvaluator.evaluate(1,90,visibility,true).linearIntensity;
const faint=StarVisibilityEvaluator.evaluate(6,90,visibility,true).linearIntensity;
assert(approximately((bright/(1-bright))/(faint/(1-faint)),100,1e-8),"five magnitudes retain a 100:1 linear flux ratio before compression");
assert(bright>faint && faint>0,"display signal is finite and ordered by magnitude");
assert(StarVisibilityEvaluator.evaluate(6,15,visibility,true).linearIntensity<faint,"atmospheric loss dims flux as well as affecting detection");
assert(computeStarPointSizeDevicePx(7,wideScale*.75,1)>=2,"wide-field faint PSF has at least two CSS pixels");
assert(computeStarPointSizeDevicePx(7,wideScale*.75,2)>=4,"PSF sampling follows the actual renderer DPR");

const field = new StarFieldRenderer();
field.updateVisibilityUniforms(visibility);
assert(field.getMagnitudeLimit() > 15, "no implicit catalogue cutoff at magnitude 8");
field.setObservationMagnitudeLimit(12);
assert(StarVisibilityEvaluator.evaluate(9,60,field.getVisibilityState()!).visible, "camera magnitude 9 remains visible and pickable under the instrumental limit");
assert(field.getVisibilityState()!.zenithMagnitudeLimit === 12, "GPU and picking receive the same instrumental threshold");
field.updateVisibilityUniforms({...visibility,twilightSuppression:20});
assert(!StarVisibilityEvaluator.evaluate(9,60,field.getVisibilityState()!).visible, "instrumental depth preserves daylight suppression");
field.updateVisibilityUniforms(visibility);
field.setObservationMagnitudeLimit(null);
assert(!StarVisibilityEvaluator.evaluate(9,60,field.getVisibilityState()!).visible, "eye mode recovers the environmental threshold");
assert(visibility.zenithMagnitudeLimit === DEFAULT_SKY_VISIBILITY.zenithMagnitudeLimit, "instrumental presentation never mutates the environmental snapshot");
field.dispose();

const ownedField=new StarFieldRenderer();
const ownedResource=(owner:string)=>{
  const buffer=new ArrayBuffer(24);new Float32Array(buffer,0,3).set([1,0,0]);new Float32Array(buffer,12,1)[0]=9;
  new Uint8Array(buffer,16,3).fill(255);
  ownedField.registerBinaryResource({resourceId:`stars:deep:camera:${owner}`,viewId:owner,version:owner,
    role:'deep_tile',starCount:1,byteLength:24,bufferLayout:{
      positions:{offset:0,length:12,dtype:'float32',components:3},magnitudes:{offset:12,length:4,dtype:'float32',components:1},
      colors:{offset:16,length:3,dtype:'uint8',components:3},catalogIndices:{offset:20,length:4,dtype:'uint32',components:1}}},buffer);
};
ownedResource('a');let released=0;
ownedField.getResource('stars:deep:camera')!.geometry.addEventListener('dispose',()=>released++);
ownedResource('b');
ownedField.lunarOccluder.set(0, 0, -1, 0.00002);
assert(ownedField.getResource('stars:deep:camera')!.material.uniforms.u_lunarOccluder!.value === ownedField.lunarOccluder,
  "el catàleg profund rep el mateix uniforme persistent d'oclusió lunar");
assert(ownedField.getResources().size===1 && ownedField.getResource('stars:deep:camera')!.resourceId==='stars:deep:camera:b',
  'reconnectar canvia el recurs profund en un únic slot, sense duplicats');
assert(released===1,'el recurs anterior es disposa després del canvi');
ownedField.disposeResource('stars:deep:camera');
assert(ownedField.getResources().size===0,'la invalidació canònica també retira el recurs propietari');
ownedField.dispose();

console.log(`Star visual tests: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} star visual test(s) failed`);
