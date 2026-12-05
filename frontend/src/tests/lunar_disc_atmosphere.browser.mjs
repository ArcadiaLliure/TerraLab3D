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
    import { AtmosphereRenderer } from '../view/three/AtmosphereRenderer';
    import { setThreeFromAzimuthAltitude } from '../view/three/celestialCoordinates';
    import { applyRendererColorPolicy } from '../view/three/rendererColorPolicy';

    window.prepare = (uri) => {
      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      applyRendererColorPolicy(renderer);
      const size = 320;
      renderer.setSize(size, size);
      const camera = new THREE.PerspectiveCamera(1.25, 1, 0.1, 2000000);
      const scene = new THREE.Scene();
      const sky = new AtmosphereRenderer(scene);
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
      const probe = (x, y) => {
        const sample = new Uint8Array(10 * 10 * 4);
        gl.readPixels(x - 5, y - 5, 10, 10, gl.RGBA, gl.UNSIGNED_BYTE, sample);
        const rgb = [0, 0, 0];
        for (let i = 0; i < sample.length; i += 4) {
          for (let c = 0; c < 3; c++) rgb[c] += sample[i + c] / 100;
        }
        return rgb;
      };
      window.discReady = () => moon.metrics().surfaceStatus === 'ready';
      window.renderFixture = ({ altitude = 45, period = 'night', turbidity = 2.5,
        atmosphereEnabled = true, eclipse = 'none', eye = true, hidden = false }) => {
        const aim = setThreeFromAzimuthAltitude(new THREE.Vector3(), 0, altitude);
        const phaseLight = new THREE.Vector3(1, 0, 0);
        if (eclipse === 'lunar') phaseLight.copy(aim).negate();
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
          lunarOpticalDepthRGB: atmosphereEnabled ? depthByTurbidity[turbidity] : [0, 0, 0],
          sunDirectionENU: toEnu(sun), sunAltitudeDeg: eclipse === 'solar' ? altitude : solarAltitude,
          twilightFactor: period === 'day' ? 0 : period === 'dusk' ? 0.6 : 1,
          atmosphereEnabled, turbidity, horizonHaze: 0.35, lightPollutionEnabled: false,
          bortleClass: null, visibility: { extinctionCoefficient: 0.25 }, zenithColorLinear,
          horizonColorLinear, groundColorLinear: [.01, .01, .01],
          solarDiscTransmission: eclipse === 'solar' ? 0.03 : 1,
          skyEclipseDimmingFactor: eclipse === 'solar' ? 0.1 : 1,
        };
        sky.updateEnvironment(snapshot);
        moon.updateEnvironment(snapshot);
        moon.setEyeMode?.(eye);
        moon.root.position.copy(aim).multiplyScalar(100_000);
        moon.setPresentationScale(100_000 * Math.sin(0.25 * Math.PI / 180));
        moon.updateState({
          id: 'moon', altitudeDeg: altitude, directionENU: toEnu(aim),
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
        renderer.render(scene, camera);
        const lit = probe(194, 169);
        const dark = probe(127, 169);
        const centre = probe(160, 160);
        const skyPixel = probe(242, 169);
        const png = renderer.domElement.toDataURL();
        moon.root.visible = false;
        renderer.render(scene, camera);
        const behindDark = probe(127, 169);
        const behindLit = probe(194, 169);
        const behindCentre = probe(160, 160);
        return { png, lit, dark, skyPixel, centre, behindDark, behindLit, behindCentre,
          textured: moon.metrics().surfaceApplied, materials: moon.metrics().materialBuildCount };
      };
    };
  `,
} });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const scenarios = {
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
    if (evidence) await writeFile(join(evidence, name + ".png"), Buffer.from(png.split(",")[1], "base64"));
    samples[name] = sample;
    assert(sample.textured && sample.materials === 2);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(samples, null, 2));
  if (!baseline) {
    const approxRGB = (a, b) => a.every((channel, i) => Math.abs(channel - b[i]) < 2);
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
