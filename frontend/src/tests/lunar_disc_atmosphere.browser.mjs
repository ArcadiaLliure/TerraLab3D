/** Comparativa WebGL controlada amb els materials reals del cel i del disc. */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const texture = process.env.TERRALAB_LUNAR_ALBEDO;
assert(texture, "Cal TERRALAB_LUNAR_ALBEDO (JPEG equirectangular sRGB).");
const baseline = process.env.TERRALAB_LUNAR_BASELINE;
const source = baseline ? resolve(baseline, "frontend/src/tests") : dirname(fileURLToPath(import.meta.url));
const evidence = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

const { outputFiles } = await build({ bundle: true, write: false, stdin: {
  resolveDir: source, contents: `
    import * as THREE from 'three';
    import { MoonSurfaceRenderer } from '../view/three/MoonSurfaceRenderer';
    import { CameraImageRenderer } from '../view/three/CameraImageRenderer';
    import { AtmosphereRenderer } from '../view/three/AtmosphereRenderer';
    import { setThreeFromAzimuthAltitude } from '../view/three/celestialCoordinates';
    import { lunarBackgroundZenithReference, lunarSkyVisualState } from '../domain/lunarSkyVisual';
    import { applyRendererColorPolicy } from '../view/three/rendererColorPolicy';

    import { StarFieldRenderer } from '../view/three/StarFieldRenderer';
    import { StarVisibilityEvaluator } from '../view/three/picking/StarVisibilityEvaluator';
    import { CelestialTransformState } from '../view/three/CelestialTransformState';
    import { DEFAULT_SKY_VISIBILITY } from '../contracts/sky_visibility_defaults';

    window.verifyStars = x => {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(12, 1, .1, 2000000);
      const renderer = new THREE.WebGLRenderer({preserveDrawingBuffer:true});
      applyRendererColorPolicy(renderer);
      renderer.setSize(256,256);
      const field = new StarFieldRenderer();
      const transforms = new CelestialTransformState();
      transforms.update(1,[1,0,0,0,1,0,0,0,1]);
      field.setTransformState(transforms);
      field.attachToParent(scene);
      field.updateViewport(1,256,256);
      field.setNakedEyeResponse(true);
      const visibility = {...DEFAULT_SKY_VISIBILITY, zenithMagnitudeLimit:x.zenith};
      field.updateVisibilityUniforms(visibility);
      const lunar = lunarSkyVisualState(x.lunar,1,lunarBackgroundZenithReference({lightPollutionEnabled:true,
        lightPollutionSource:'manual_bortle',sqmZenith:null,visibility}));
      const directions = [5,90].map(az => setThreeFromAzimuthAltitude(new THREE.Vector3(),az,x.altitude));
      const limits = directions.map(d=>StarVisibilityEvaluator.evaluate(0,x.altitude,{...visibility,lunarContrast:lunar},true,d).effectiveLimit);
      const magnitude = (limits[0]+limits[1])/2;
      function run(p, occulted) {
        field.disposeResource('stars:qa');
        const b = new ArrayBuffer(24);
        new Float32Array(b,0,3).set(p.toArray());
        new Float32Array(b,12,1)[0]=magnitude;
        new Uint8Array(b,16,3).fill(255);
        field.registerBinaryResource({resourceId:'stars:qa',version:'1',role:'global_catalog',starCount:1,byteLength:24,
          bufferLayout:{positions:{offset:0,length:12,dtype:'float32',components:3},
            magnitudes:{offset:12,length:4,dtype:'float32',components:1},
            colors:{offset:16,length:3,dtype:'uint8',components:3},
            catalogIndices:{offset:20,length:4,dtype:'uint32',components:1}}},b);
        field.lunarOccluder.set(p.x,p.y,p.z,occulted ? .00002 : -1);
        camera.lookAt(p);
        field.prepareView(camera);
        renderer.render(scene,camera);
        const gl = renderer.getContext(), pix = new Uint8Array(8*8*4);
        gl.readPixels(124,124,8,8,gl.RGBA,gl.UNSIGNED_BYTE,pix);
        return pix.filter((_v,i)=>i%4===1).reduce((a,v)=>a+v,0);
      }
      field.setLunarSky(null);
      const off = directions.map(p=>run(p,false));
      field.setLunarSky(lunar);
      const on = directions.map(p=>run(p,false));
      field.setLunarSky(null);
      const occluded = run(directions[0],true);
      field.dispose();
      renderer.dispose();
      return {off,on,occluded,limits,magnitude};
    };
    window.prepare = (uri) => {
      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      applyRendererColorPolicy(renderer);
      const size = 320;
      renderer.setSize(size, size);
      const camera = new THREE.PerspectiveCamera(1.25, 1, 0.1, 2000000);
      const scene = new THREE.Scene();
      const sky = new AtmosphereRenderer(scene);
      const detectorDisplay = new CameraImageRenderer();
      const moon = new MoonSurfaceRenderer(scene, (url, done, failed) => {
        new THREE.TextureLoader().load(url, done, undefined, failed);
      });
      moon.connectDirectionalSky?.(sky.getDirectionalSkyUniforms?.());
      moon.configureResource({
        status: 'ready', label: 'LROC de prova', albedo8k: null,
        albedo4k: { url: uri, role: 'albedo_4k', widthPx: 2048, heightPx: 1024 }, normalMap: null,
      }, renderer.capabilities.maxTextureSize);
      const blocker = new THREE.Mesh(new THREE.CircleGeometry(120_000 * Math.sin(0.21 * Math.PI / 180), 96),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .6, .2), depthWrite: false, transparent: true }));
      blocker.visible = false;
      blocker.renderOrder = -205;
      scene.add(blocker);
      const gl = renderer.getContext();
      const probe = (x, y, side=10) => {
        const sample = new Uint8Array(side * side * 4);
        gl.readPixels(Math.round(x - side / 2), Math.round(y - side / 2), side, side, gl.RGBA, gl.UNSIGNED_BYTE, sample);
        const rgb = [0, 0, 0];
        for (let i = 0; i < sample.length; i += 4) {
          for (let c = 0; c < 3; c++) rgb[c] += sample[i + c] / (side * side);
        }
        return rgb;
      };
      window.discReady = () => moon.metrics().surfaceStatus === 'ready';
      window.renderFixture = ({ altitude = 45, period = 'night', turbidity = 2.5,
        atmosphereEnabled = true, eclipse = 'none', eye = true, hidden = false,
        full = false, magnitude = null, wide = false, matrix = null, lunarEnabled = false, photographic = null, phase = null }) => {
        const w = wide ? 1806 : size, h = wide ? 960 : size;
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.fov = wide ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.PI / 3) / camera.aspect)) : 1.25;
        camera.updateProjectionMatrix();
        const aim = setThreeFromAzimuthAltitude(new THREE.Vector3(), 0, altitude);
        const phaseLight = new THREE.Vector3(1, 0, 0);
        if (full || eclipse === 'lunar') phaseLight.copy(aim).negate();
        if (matrix || phase !== null) {
          const angle = (matrix?.phaseAngle ?? phase) * Math.PI / 180;
          phaseLight.copy(aim).multiplyScalar(-Math.cos(angle)).addScaledVector(new THREE.Vector3(1, 0, 0), Math.sin(angle));
        }
        if (eclipse === 'solar') phaseLight.copy(aim);
        const solarAltitude = period === 'day' ? 28 : period === 'dusk' ? -5 : -30;
        const sun = eclipse === 'solar' ? aim
          : setThreeFromAzimuthAltitude(new THREE.Vector3(), 90, solarAltitude);
        const toEnu = v => [v.x, v.y, -v.z];
        const zenithColorLinear = period === 'day' ? [.04, .18, .45]
          : period === 'dusk' ? [.012, .032, .072] : [.001, .002, .005];
        const horizonColorLinear = period === 'day' ? [.34, .54, .74]
          : period === 'dusk' ? [.16, .075, .053] : [.002, .003, .005];
        // Fixacions del contracte Python amb kV=.25. La base antiga ignora aquest camp.
        const depthByTurbidity = {
          2.5: [.15696984564, .23025850930, .36634518937],
          4: [.22131714640, .31021361488, .46720833681],
          6: [.30711354740, .41682042232, .60169253341],
        };
        const snapshot = {
          lunarOpticalDepthRGB: atmosphereEnabled ? matrix?.depth ?? depthByTurbidity[turbidity] : [0, 0, 0],
          sunDirectionENU: toEnu(sun), sunAltitudeDeg: eclipse === 'solar' ? altitude : solarAltitude,
          twilightFactor: period === 'day' ? 0 : period === 'dusk' ? 0.6 : 1,
          atmosphereEnabled, turbidity, horizonHaze: 0.35, lightPollutionEnabled: Boolean(matrix),
          lightPollutionSource: matrix ? "manual_bortle" : "disabled", sqmZenith: null,
          bortleClass: matrix?.bortle ?? null, visibility: { extinctionCoefficient: .25, zenithMagnitudeLimit: matrix?.zenith ?? 7.6 },
          zenithColorLinear: matrix ? [0, 0, 0] : zenithColorLinear,
          horizonColorLinear: matrix ? [0, 0, 0] : horizonColorLinear, groundColorLinear: [.01, .01, .01],
          solarDiscTransmission: eclipse === 'solar' ? 0.03 : 1,
          skyEclipseDimmingFactor: eclipse === 'solar' ? 0.1 : 1,
        };
        sky.updateEnvironment(snapshot);
        sky.setLunarSky(lunarEnabled && matrix ? lunarSkyVisualState(matrix.lunar, 1, lunarBackgroundZenithReference(snapshot)) : null);
        moon.updateEnvironment(snapshot);
        moon.setEyeMode?.(eye);
        moon.setPhotographicPreview?.(photographic?.photographicPreview ?? null);
        sky.setObservation(photographic ?? {mode:'eye'});
        if(photographic) detectorDisplay.setObservation(photographic);
        if (photographic && !hidden) {
          const chord = 4 * Math.sin(.25 * Math.PI / 360) ** 2;
          detectorDisplay.setLunarDevelop?.(new THREE.Vector4(aim.x,aim.y,aim.z,chord),
            moon.photographicMeanSignal?.() ?? 0);
        } else detectorDisplay.setLunarDevelop?.(new THREE.Vector4(),0);
        const render = () => photographic ? detectorDisplay.render(renderer, scene, camera) : renderer.render(scene, camera);
        moon.root.position.copy(aim).multiplyScalar(100_000);
        moon.setPresentationScale(100_000 * Math.sin(0.25 * Math.PI / 180));
        moon.updateState({
          id: 'moon', altitudeDeg: altitude, directionENU: toEnu(aim),
          apparentMagnitude: magnitude, angularRadiusDeg: .25, phaseAngleDeg: matrix?.phaseAngle ?? phase ?? (full ? 0 : 90),
          orientation: { quality: 'precise', bodyToENUQuaternion: [0, 0, 0, 1] },
        }, phaseLight, true);
        moon.updateEclipse({
          classification: eclipse === 'lunar' ? 'total' : 'none', shadowOffsetPositionAngleDeg: 0,
          shadowOffsetMoonRadii: 0, penumbraRadiusMoonRadii: 3, umbraRadiusMoonRadii: 1.4,
          meanLunarLightTransmission: 0.1,
        });
        moon.updateSolarOccultation(
          { classification: eclipse === 'solar' ? 'total' : 'none', sunAngularRadius: 0.21, moonAngularRadius: 0.25, moonPositionAngleDeg: 0, locallyVisible: true },
          sun, aim, null,
        );
        blocker.visible = eclipse === 'solar';
        blocker.position.copy(aim).multiplyScalar(120_000);
        blocker.lookAt(0, 0, 0);
        moon.root.visible = !hidden;
        camera.lookAt(aim);
        render();
        const sample = new Uint8Array(54*54*4);
        gl.readPixels(Math.round(w/2-27),Math.round(h/2-27),54,54,gl.RGBA,gl.UNSIGNED_BYTE,sample);
        const tones = Array.from({length:54*54}, (_,i) => sample[4*i+1]).sort((a,b)=>a-b);
        const pct = [0.1,0.5,0.9].map(p=>tones[Math.floor(tones.length*p)]);
        const clippedFraction = tones.filter(x=>x>=254).length/tones.length;
        const lit = probe(194, 169);
        const dark = probe(127, 169);
        const centre = probe(w/2, h/2, wide ? 3 : 10);
        const fluxPatch = probe(w/2, h/2, 14);
        const skyPixel = probe(242, 169);
        const png = !matrix || (matrix.bortle === 4 && matrix.turbidity === 2.5) ? renderer.domElement.toDataURL() : null;
        moon.root.visible = false;
        render();
        const behindDark = probe(127, 169);
        const behindLit = probe(194, 169);
        const behindCentre = probe(w/2, h/2, wide ? 3 : 10);
        const behindPatch = probe(w/2, h/2, 14);
        return { png, pct, clippedFraction, lit, dark, skyPixel, centre, fluxPatch, behindPatch, behindDark, behindLit, behindCentre,
          textured: moon.metrics().surfaceApplied, materials: moon.metrics().materialBuildCount };
      };
    };
  `,
} });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const photometryCases = Object.fromEntries([2, 5, 15, 30, 60].flatMap(altitude => [
  ["fotometria-" + altitude, {altitude, full: true, magnitude: -12.5}],
  ["referencia-" + altitude, {altitude, full: true}],
]));
const matrix = process.env.TERRALAB_LUNAR_MATRIX_FIXTURES;
const matrixFixtures = matrix ? JSON.parse(await readFile(matrix, 'utf8')) : [];
const matrixCases = Object.fromEntries(matrixFixtures.flatMap(x => [false, true].map(on => [
  ["matriu", x.altitude, x.bortle, x.phaseAngle, x.turbidity, on ? 'amb' : 'sense'].join("-"),
  {altitude:x.altitude, turbidity:x.turbidity, magnitude:x.magnitude, matrix:x, lunarEnabled:on},
])));
const cameraFixtures = process.env.TERRALAB_LUNAR_CAMERA_FIXTURES;
const photoCases = cameraFixtures ? Object.fromEntries(Object.entries(JSON.parse(await readFile(cameraFixtures,'utf8')))
  .map(([key,photographic])=>["foto-"+key,{altitude:38.46,full:false,phase:26,magnitude:-12.04,eye:false,photographic}])) : {};
const scenarios = {
  ...matrixCases, ...photoCases,
  "detall-alta": { altitude: 80, phase: 26, magnitude: -12.04 },
  ...photometryCases,
  "fotometria-camp-ample": {altitude: 5, full: true, magnitude: -12.5, wide: true},
  "referencia-camp-ample": {altitude: 5, full: true, wide: true},
  "fotometria-magnitud-mes-feble": {altitude: 15, full: true, magnitude: -11.5},
  "fotometria-eclipsi": {eclipse: "lunar", full: true, magnitude: -12.5},
  "referencia-eclipsi": {eclipse: "lunar", full: true},
  "nit-45": {}, "nit-10": { altitude: 10 }, "nit-02": { altitude: 2 },
  "boira-10": { altitude: 10, turbidity: 6 }, "calitja-02": { altitude: 2, turbidity: 4 },
  "dia-45": { period: "day" }, "crepuscle-45": { period: "dusk" },
  "sense-atmosfera": { altitude: 2, atmosphereEnabled: false },
  "eclipsi-lunar": { eclipse: "lunar" },
  "eclipsi-solar": { period: "day", eclipse: "solar" },
  "optica-45": { period: "day", eye: false },
  "oculta": { hidden: true },
};
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate(uri => window.prepare(uri),
    "data:image/jpeg;base64," + (await readFile(texture)).toString("base64"));
  await page.waitForFunction(() => window.discReady());
  const samples = {};
  for (const [name, scenario] of Object.entries(scenarios)) {
    const { png, ...sample } = await page.evaluate(input => window.renderFixture(input), scenario);
    if (evidence && png) await writeFile(join(evidence, name + ".png"), Buffer.from(png.split(",")[1], "base64"));
    samples[name] = sample;
    assert(sample.textured && sample.materials === 2);
  }
  if (matrixFixtures.length && !baseline) {
    const chosen = matrixFixtures.find(x => x.altitude === 20 && x.phaseAngle === 0 && x.bortle === 4 && x.turbidity === 2.5);
    const stars = await page.evaluate(x => window.verifyStars(x), chosen);
    assert(stars.off.every(n=>n>0) && stars.on[0]===0 && stars.on[1]>0 && stars.occluded===0, JSON.stringify(stars));
    samples.estrelles = stars;
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(samples, null, 2));
  if (!baseline) {
    if (cameraFixtures) {
      const short = samples["foto-curta"], double = samples["foto-doble"], long = samples["foto-llarga"],
        stack = samples["foto-apilat"], shortStack = samples["foto-apilat-curt"];
      assert(short.clippedFraction < .01 && short.pct[2] - short.pct[0] > 15, "La presa lunar curta conserva relleu.");
      assert(double.pct[1] > short.pct[1], "El senyal lunar respon a l'exposició.");
      assert(Math.abs(shortStack.pct[1] - short.pct[1]) < 2, "Apilar no augmenta el senyal mitjà.");
      const autoStack = samples["foto-revelat-80"], rawStack = samples["foto-sense-revelat-80"];
      if(autoStack && rawStack){
        assert(autoStack.clippedFraction < .01 && autoStack.pct[2]-autoStack.pct[0]>rawStack.pct[2]-rawStack.pct[0],
          "El revelat local augmenta el contrast d'una presa ben exposada.");
      }
      assert(long.clippedFraction > .95 && stack.clippedFraction > .95, "La subpresa saturada no es recupera apilant.");
    }
    for (const x of matrixFixtures) {
      const key = ["matriu", x.altitude, x.bortle, x.phaseAngle, x.turbidity].join("-");
      const on = samples[key + "-amb"], off = samples[key + "-sense"];
      assert(on.behindCentre[1] >= off.behindCentre[1], "El fons no s'enfosqueix en activar la claror");
      const linear = value => {
        const s = value / 255;
        return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
      };
      assert(Math.abs(linear(on.centre[1]) - linear(on.behindCentre[1])
        - linear(off.centre[1]) + linear(off.behindCentre[1])) < .01,
        "La claror canvia el fons, no el flux intrínsec del disc (quantificació de 8 bits).");
    }
    const approxRGB = (a, b) => a.every((channel, i) => Math.abs(channel - b[i]) < 2);
    for (const altitude of [2, 5, 15, 30, 60]) {
      const current = samples["fotometria-" + altitude];
      const reference = samples["referencia-" + altitude];
      assert(approxRGB(current.centre, reference.centre), "La visualització no augmenta la brillantor a partir de la magnitud.");
      assert(approxRGB(current.behindCentre, reference.behindCentre), "El fons no depèn de l'escala del disc.");
      assert(current.centre.every(v => v < 254), "El disc no es crema amb aquesta exposició de referència.");
    }
    assert(approxRGB(samples["fotometria-magnitud-mes-feble"].centre, samples["fotometria-15"].centre));
    const currentWide = samples["fotometria-camp-ample"], referenceWide = samples["referencia-camp-ample"];
    assert(approxRGB(currentWide.fluxPatch, referenceWide.fluxPatch), "El camp ample tampoc no rep una corba lunar especial.");
    assert(approxRGB(samples["fotometria-eclipsi"].centre, samples["referencia-eclipsi"].centre), "Umbra preservada.");
    const day = samples["dia-45"];
    const dusk = samples["crepuscle-45"];
    const night = samples["nit-45"];
    const low = samples["nit-02"];
    assert(approxRGB(day.dark, day.behindDark), "La cara fosca coincideix amb el cel a la mateixa direcció");
    assert(approxRGB(dusk.dark, dusk.behindDark), "El terminador es fon amb el cel també al crepuscle");
    assert(day.lit[0] > day.behindLit[0] && day.lit[2] > day.lit[0], "Disc diürn visible del costat il·luminat");
    assert(low.lit[0] / low.lit[2] > night.lit[0] / night.lit[2], "La Lluna baixa és més càlida");
    assert(samples["boira-10"].lit[0] / samples["boira-10"].lit[2] > samples["nit-10"].lit[0] / samples["nit-10"].lit[2],
      "Més terbolesa a la mateixa altura canvia el color");
    assert(samples["sense-atmosfera"].behindDark.every(c => c === 0));
    const hidden = samples["oculta"];
    assert(approxRGB(hidden.lit, hidden.behindLit) && approxRGB(hidden.centre, hidden.behindCentre));
    const lunar = samples["eclipsi-lunar"];
    assert(lunar.centre[0] > lunar.centre[1] && lunar.centre[0] < night.lit[0], "Ombra lunar fosca i rogenca");
    const solar = samples["eclipsi-solar"];
    assert(solar.centre[0] + 30 < solar.behindCentre[0], "El disc lunar tapa la fotosfera del darrere");
  }
} finally { await browser.close(); }
