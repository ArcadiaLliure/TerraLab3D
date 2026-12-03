import * as THREE from "three";
import { cameraOverlayHalfSize, normalizeRotationDeg } from "../view/three/layers/ImagingPreviewLayerRenderer";
import { telescopeOverlayRadiusY } from "../view/three/layers/ScopeLayerRenderer";
import { StarTrailLayerRendererImpl } from "../view/three/layers/StarTrailLayerRendererImpl";
import { cameraDeepQueryKey, ObservationModeController } from "../application/ObservationModeController";
import { trackedFieldRotationDeg } from "../domain/observation/fieldRotation";
import {CelestialTransformState} from '../view/three/CelestialTransformState';

let failures = 0;
function assert(condition: boolean, message: string): void {
  if (!condition) { failures++; console.error(`FAIL: ${message}`); }
}
function near(a: number, b: number, epsilon = 1e-10): boolean { return Math.abs(a - b) <= epsilon; }

const aspect = 16 / 9;
const [x, y] = cameraOverlayHalfSize(10, 6, 60, aspect);
const visualH = THREE.MathUtils.degToRad(60);
const visualV = 2 * Math.atan(Math.tan(visualH / 2) / aspect);
assert(near(x, Math.tan(THREE.MathUtils.degToRad(5)) / Math.tan(visualH / 2)), "camera X uses tangent ratio");
assert(near(y, Math.tan(THREE.MathUtils.degToRad(3)) / Math.tan(visualV / 2)), "camera Y uses tangent ratio");

const radiusY = telescopeOverlayRadiusY(2.5, 60, aspect);
const width = 1600; const height = 900;
const verticalRadiusPx = radiusY * height / 2;
const horizontalRadiusPx = (radiusY / aspect) * width / 2;
assert(near(verticalRadiusPx, horizontalRadiusPx), "telescope mask is circular in pixel space");
assert(cameraOverlayHalfSize(100, 80, 30, aspect)[0] > 1, "larger instrumental fields clip without changing visual FOV");
assert(near(normalizeRotationDeg(225), -135), "manual camera frame rotation is normalized");

const equatorialRoll = trackedFieldRotationDeg(
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
);
assert(near(equatorialRoll, 90), "tracked field aligns with transformed celestial north");
assert(near(trackedFieldRotationDeg({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }), 0), "zenith singularity has a stable fallback");

const scientificKey = cameraDeepQueryKey(4.5, 12.25);
assert(scientificKey === cameraDeepQueryKey(4.5, 12.25), "el zoom visual i l’azimut del seguiment no formen part de la clau");
assert(scientificKey !== cameraDeepQueryKey(5.0, 12.25), "instrumental field invalidates Gaia");
assert(scientificKey !== cameraDeepQueryKey(4.5, 13.0), "photometric depth invalidates Gaia");

const root = new THREE.Group();
const fakeCatalog = {
  getResources: () => new Map(),
  setTrailSuppressed: (_suppressed: boolean) => undefined,
};
const fakeViewport = {
  getDrawingBufferSize: (target: THREE.Vector2) => target.set(1600, 900),
  getPixelRatio: () => 1,
};
const trails = new StarTrailLayerRendererImpl(root, fakeCatalog, new THREE.PerspectiveCamera(), fakeViewport);
trails.setCameraPreview(true, 2, 12);
assert(trails.getMetrics().state === "camera_preview", "camera preview owns trails without explicit session");
trails.applySnapshot({ sessionId: "explicit", sessionVersion: 1, state: "running", playbackRate: 1, magnitudeLimit: 6, durationSeconds: 60 });
assert(trails.getMetrics().state === "running", "explicit session has precedence");
trails.applySnapshot({ sessionId: "", sessionVersion: 2, state: "idle", playbackRate: 1, magnitudeLimit: 6 });
assert(trails.getMetrics().state === "camera_preview", "camera preview returns after explicit session");
trails.dispose();

// Una revisió nova amb el mateix camp no pot deixar la consulta cancel·lada
// durant el debounce (per exemple, canviar el límit manual i l'instant seguits).
const pending = new Map<number, () => void>();
let timer = 0;
const previousWindow = globalThis.window;
Object.assign(globalThis, {window: {
  setTimeout: (callback: () => void) => { pending.set(++timer,callback); return timer; },
  clearTimeout: (id: number) => pending.delete(id),
}});
const requests: {observationRevision:number}[] = [];
const controller = Object.assign(Object.create(ObservationModeController.prototype), {
  catalogLimit:15, lastDeepKey:"", deepActive:false, deepQueryRevision:0, pendingDeepTimer:null,
  direction:new THREE.Vector3(), lastDeepEquatorial:new THREE.Vector3(),transform:{isValid:true,threeToEquatorial:new THREE.Matrix3()},
  sceneHost:{camera:{fov:10},getStarFieldRenderer:()=>({disposeResource:()=>undefined})},
  bridge:{requestCameraDepth:(request:{observationRevision:number})=>requests.push(request),cancelCameraDepth:()=>undefined},
  snapshot:{mode:"eye",observationRevision:1,queryMagnitudeLimit:10},
});
const pose={azimuthDeg:142,altitudeDeg:32,horizontalFovDeg:12,rollDeg:0};
controller.scheduleDeepQuery(pose);
controller.snapshot={...controller.snapshot,observationRevision:2};
controller.scheduleDeepQuery(pose);
for (const callback of pending.values()) callback();
assert(requests.length===1 && requests[0]?.observationRevision===2,"latest observation revision resumes an identical cone");
pending.clear();
const target=new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(.5));
controller.transform.scientificThreeToEquatorial=target;
controller.scheduleDeepQuery(pose);
assert(pending.size===1,'un salt del marc autoritatiu reconsulta sense moure la càmera');
for(const callback of pending.values())callback();
assert(requests.length===2,'la consulta no reutilitza el con anterior al salt temporal');
Object.assign(globalThis,{window:previousWindow});

const frame=new CelestialTransformState();
frame.update(1,[1,0,0,0,1,0,0,0,1],0);
frame.update(2,[0,-1,0,1,0,0,0,0,1],1000);
const visual=new THREE.Vector3(1,0,0).applyMatrix3(frame.threeToEquatorial);
const scientific=new THREE.Vector3(1,0,0).applyMatrix3(frame.scientificThreeToEquatorial);
assert(visual.distanceTo(new THREE.Vector3(1,0,0))<1e-10,'el marc visual encara interpola');
assert(scientific.distanceTo(new THREE.Vector3(0,-1,0))<1e-10,'la consulta usa el marc autoritatiu final');

const noop=()=>undefined;
const resumed=Object.assign(Object.create(ObservationModeController.prototype),{
  snapshot:null,deepQueryRevision:0,cameraMutationTimer:null,catalogLimit:15,
  panel:{present:noop},hud:{present:noop},locationPage:{presentObservationMode:noop},
  sceneHost:{presentObservation:noop,getStarFieldRenderer:()=>({
    setMagnitudeLimit:noop,setObservationMagnitudeLimit:noop,setNakedEyeResponse:noop,setTelescopeVisualMode:noop})},
  trailRenderer:{setCameraPreview:noop},cameraRig:{pose:()=>pose,setInstrumentRoll:noop},
  syncInstrumentTracking:noop,scheduleDeepQuery:noop,
});
resumed.present({observationRevision:3,deepCatalog:{deepQueryRevision:12},mode:"eye",camera:{exposureSeconds:2}});
assert(resumed.deepQueryRevision===12,"reload adopts the server depth revision before issuing another query");
resumed.bridge={sessionId:'a'};
resumed.present({observationRevision:4,deepCatalog:{deepQueryRevision:0},mode:'eye',camera:{exposureSeconds:2}});
assert(resumed.snapshot.observationRevision===4 && resumed.deepQueryRevision===12,'un control global no reemplaça la profunditat de la vista');
resumed.present({viewId:'b',observationRevision:5,deepCatalog:{deepQueryRevision:99},mode:'eye',camera:{exposureSeconds:2}});
assert(resumed.snapshot.observationRevision===4,'una altra vista no pot modificar aquest snapshot');
assert(!resumed.acceptsDeepResource({role:'deep_tile',viewId:'b',deepQueryRevision:12}),'el recurs aliè es rebutja');
assert(resumed.acceptsDeepResource({role:'deep_tile',viewId:'a',deepQueryRevision:12}),'el recurs propi correlacionat s’accepta');

if (failures > 0) throw new Error(`${failures} observation tests failed`);
console.log("Paso 19 observation tests passed");
