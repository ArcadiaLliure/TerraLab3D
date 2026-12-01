import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_VIIRS_TEST_URL;
const evidenceDir = process.env.TERRALAB_VIIRS_EVIDENCE_DIR;
const utc = "2024-12-01T23:00:00.000Z";
const pose = { azimuthDeg: 180, altitudeDeg: 54, horizontalFovDeg: 85, rollDeg: 0 };
assert(url, "Indiqueu TERRALAB_VIIRS_TEST_URL cap a l'aplicació amb VIIRS 2024 i Gaia preparats");
const executablePath = [
  process.env.CHROME_BIN,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));
const browser = await puppeteer.launch({
  executablePath, headless: true, args: ["--enable-unsafe-swiftshader"],
  defaultViewport: { width: 1440, height: 840, deviceScaleFactor: 1 },
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /shader error/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const NativeWebSocket = window.WebSocket;
    window.viirsTest = { sky: null, catalogues: 0 };
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        window.viirsTest.socket = this;
        this.addEventListener("message", (event) => {
          if (event.data instanceof ArrayBuffer && event.data.byteLength >= 4) {
            const headerSize = new DataView(event.data).getUint32(0, true);
            const header = JSON.parse(new TextDecoder().decode(new Uint8Array(event.data, 4, headerSize)));
            if (header.type === "star_resource" && header.role === "general") {
              window.viirsTest.catalogues++;
            }
            return;
          }
          if (typeof event.data !== "string") return;
          const msg = JSON.parse(event.data);
          if (msg.type === "temporal_scene_state" && msg.authority === "authoritative") {
            window.viirsTest.temporal = msg;
          }
          if (msg.type === "observer_location_changed" && !msg.navigation) {
            window.viirsTest.location = msg;
          }
          if (msg.type === "horizon_status") window.viirsTest.horizonStatus = msg;
          if (msg.type === "celestial_frame_transform") window.viirsTest.matrix = msg.matrix3x3;
          const sky = msg.type === "sky_environment_snapshot" ? msg : msg.skyEnvironment;
          if (sky?.visibility) {
            window.viirsTest.sky = sky;
          }
        });
      }
    };
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.viirsTest.sky && window.viirsTest.catalogues > 0, { timeout: 60_000 });
  assert.equal(await page.evaluate(() =>
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:fallback")?.points.visible ?? false), false);
  const catalogues = await page.evaluate(() => window.viirsTest.catalogues);

  const send = (message) => page.evaluate((data) => window.viirsTest.socket.send(JSON.stringify(data)), message);
  const automaticSelect = ".drawer-page-sky select:has(option[value='automatic']):has(option[value='bortle'])";
  async function showDrawer(title, id) {
    const selector = `.drawer-page-${id}`;
    const panel = await page.$(selector);
    if (!(await panel.isVisible())) await page.click(`button[aria-label="${title}"]`);
    await page.waitForSelector(selector, { visible: true });
  }
  const waitForCause = (cause) => page.waitForFunction(
    (expected) => window.viirsTest.sky?.automaticEstimate?.cause === expected,
    { timeout: 30_000 }, cause,
  );
  const summaries = [];
  if (evidenceDir) await mkdir(evidenceDir, { recursive: true });

  // Llegeix el framebuffer del mateix renderitzador de l'aplicació en dues
  // passades amb el mateix estat, una amb les estrelles i l'altra sense.
  async function capture(name, expectedLimit, automatic) {
    // Espera la fi de la interpolació de l'orientació celeste de l'observador.
    await page.waitForFunction(() => {
      const expected = window.viirsTest.matrix;
      const general = window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general");
      const actual = general?.material.uniforms.u_equatorialToENUMatrix.value.elements;
      return expected && actual && [0, 3, 6, 1, 4, 7, 2, 5, 8].every(
        (rowMajor, i) => Math.abs(expected[rowMajor] - actual[i]) < 1e-7,
      );
    });
    const result = await page.evaluate(async (cameraPose) => {
      const { cameraRig, sceneHost } = window.__terraLab;
      cameraRig.setPose(cameraPose);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { renderer } = sceneHost;
      const gl = renderer.getContext();
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const starField = sceneHost.getStarFieldRenderer();
      const general = starField.getResource("stars:general");
      const uniforms = general.material.uniforms;
      const occlusion = sceneHost.getHorizonOcclusionState();
      const horizon = occlusion.active.metadata;
      const read = () => {
        sceneHost.renderFrame();
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const on = read();
      const png = renderer.domElement.toDataURL("image/png");
      let off;
      try {
        starField.setVisible(false);
        off = read();
      } finally {
        starField.setVisible(true);
        sceneHost.renderFrame();
      }
      // Recompte de fonts candidates a la vista, independent de la segmentació de píxels.
      const projection = sceneHost.camera.projectionMatrix.elements;
      let catalogueCandidates = 0;
      for (const entry of starField.getResources().values()) {
        if (!entry.points.visible) continue;
        const u = entry.material.uniforms;
        const transform = u.u_equatorialToENUMatrix.value.elements;
        const view = u.u_equatorialToViewMatrix.value.elements;
        const anchor = u.u_equatorialViewAnchor.value;
        const positions = entry.equatorialPositions;
        for (let i = 0; i < entry.starCount; i++) {
          const g = entry.magnitudesArray[i];
          const mag = u.u_useVisualMagnitude.value ? entry.visualMagnitudesArray[i] : g;
          if (mag > u.u_magnitudeLimit.value || mag >= u.u_zenithMagnitudeLimit.value) continue;
          const [x, y, z] = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
          const ray = {
            x: transform[0] * x + transform[3] * y + transform[6] * z,
            y: transform[1] * x + transform[4] * y + transform[7] * z,
            z: transform[2] * x + transform[5] * y + transform[8] * z,
          };
          if (occlusion.isOccludedDirection(ray)) continue;
          const h = Math.max(0, Math.asin(ray.y / Math.hypot(ray.x, ray.y, ray.z)) * 180 / Math.PI);
          const airmass = 1 / (Math.sin(h * Math.PI / 180) + 0.50572 * (h + 6.07995) ** -1.6364);
          const limit = u.u_zenithMagnitudeLimit.value - u.u_extinctionCoefficient.value * (airmass - 1) - u.u_twilightSuppression.value;
          const fade = Math.min(1, Math.max(0, (limit - mag) / u.u_fadeWidthMag.value));
          if (fade * fade * (3 - 2 * fade) / (1 + 10 ** (0.4 * (mag - 4.5))) < 0.02) continue;
          const [dx, dy, dz] = [x - anchor.x, y - anchor.y, z - anchor.z];
          const depth = 1 - (view[2] * dx + view[5] * dy + view[8] * dz);
          if (depth <= 0) continue;
          const cx = projection[0] * (view[0] * dx + view[3] * dy + view[6] * dz) / depth - projection[8];
          const cy = projection[5] * (view[1] * dx + view[4] * dy + view[7] * dz) / depth - projection[9];
          if (Math.abs(cx) < 1 && Math.abs(cy) < 1) catalogueCandidates++;
        }
      }
      const skyChannels = [[], [], []];
      for (let y = Math.ceil(height * 0.55); y < height * 0.85; y += 5) {
        for (let x = Math.ceil(width * 0.2); x < width * 0.8; x += 5) {
          const offset = 4 * (y * width + x);
          for (let k = 0; k < 3; k++) skyChannels[k].push(off[offset + k]);
        }
      }
      const skyRgb = skyChannels.map(channel => channel.sort((a, b) => a - b)[Math.floor(channel.length / 2)]);
      const mask = new Uint8Array(width * height);
      let pixels = 0;
      let intensity = 0;
      for (let i = 0; i < mask.length; i++) {
        const p = 4 * i;
        const delta = Math.max(on[p] - off[p], on[p + 1] - off[p + 1], on[p + 2] - off[p + 2]);
        if (delta >= 12) {
          mask[i] = 1;
          pixels++;
          intensity += delta;
        }
      }
      let components = 0;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        components++;
        mask[i] = 0;
        const stack = [i];
        while (stack.length) {
          const p = stack.pop();
          const x = p % width;
          const y = Math.floor(p / width);
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
              const q = p + dy * width + dx;
              if (mask[q]) {
                mask[q] = 0;
                stack.push(q);
              }
            }
          }
        }
      }
      return {
        png, width, height, pixels, intensity, components, catalogueCandidates, skyRgb, pose: cameraRig.pose(),
        time: window.viirsTest.temporal.simulationTime,
        sun: window.viirsTest.sky.sunAltitudeDeg,
        moon: window.viirsTest.temporal.solarSystem.moon?.altitudeDeg,
        bortle: window.viirsTest.sky.bortleClass,
        sqm: window.viirsTest.sky.sqmZenith,
        index: window.viirsTest.sky.automaticEstimate?.relativeIndex ?? null,
        limit: uniforms.u_zenithMagnitudeLimit.value,
        visualMagnitude: uniforms.u_useVisualMagnitude.value,
        nakedEyeResponse: uniforms.u_nakedEyeResponse.value,
        extinction: uniforms.u_extinctionCoefficient.value,
        shaderHorizon: uniforms.u_horizonEnabled.value,
        horizonQuality: horizon.quality,
        horizonRevision: horizon.observerGeneration,
      };
    }, pose);
    const { png, ...stats } = result;
    assert.deepEqual(stats.pose, pose);
    assert.equal(Date.parse(stats.time), Date.parse(utc));
    assert(stats.sun < -18 && stats.moon < 0, JSON.stringify(stats));
    assert.equal(stats.visualMagnitude, automatic);
    assert.equal(stats.nakedEyeResponse, true);
    assert(Math.abs(stats.limit - expectedLimit) < 1e-8, JSON.stringify(stats));
    assert(stats.extinction > 0);
    assert.equal(stats.shaderHorizon, 1);
    assert(["REAL", "PARTIAL_DEM"].includes(stats.horizonQuality), JSON.stringify(stats));
    if (evidenceDir) await writeFile(join(evidenceDir, name + ".png"), Buffer.from(png.split(",")[1], "base64"));
    summaries.push({ name, ...stats });
    console.log(JSON.stringify({ name, ...stats }));
    return stats;
  }

  async function relocate(lat, lon, bortle, sqm) {
    await showDrawer("Ubicació", "location");
    const location = ".drawer-page-location";
    await page.locator(`${location} input[placeholder='-90 a 90']`).fill(String(lat));
    await page.locator(`${location} input[placeholder='-180 a 180']`).fill(String(lon));
    await page.locator(`${location} input[placeholder='0']`).fill("0");
    await page.locator(`${location} ::-p-text(Reubicar)`).click();
    try {
      await page.waitForFunction((b, m) => {
        const { sky, temporal } = window.viirsTest;
        const horizon = window.__terraLab.sceneHost.getHorizonOcclusionState();
        return sky.lightPollutionSource === "dataset" && sky.automaticEstimate?.empiricalSupport === true
          && sky.bortleClass === b && Math.abs(sky.sqmZenith - m) < 0.05 && horizon.hasDemBackedProfile
          && horizon.active.metadata.observerGeneration === temporal?.observerGeneration;
      }, { timeout: 240_000 }, bortle, sqm);
    } catch (error) {
      const diagnostic = await page.evaluate(() => {
        const { sky, temporal, location, horizonStatus } = window.viirsTest;
        return { sky, observerRevision: temporal?.observerGeneration, location, horizonStatus };
      });
      throw new Error(`No s'ha pogut preparar l'emplaçament ${lat}, ${lon}: ${JSON.stringify(diagnostic)}`, { cause: error });
    }
  }

  await send({ type: "set_time_playing", enabled: false });
  await send({ type: "set_simulation_time", currentTimeIso: utc });
  await send({ type: "set_horizon_settings", enabled: true, rangeMode: "manual", visibleRadiusKm: 25, angularStepDeg: 1 });
  await page.waitForFunction((time) => Date.parse(window.viirsTest.temporal?.simulationTime) === Date.parse(time), {}, utc);
  await send({ type: "set_light_pollution_enabled", enabled: true });
  await showDrawer("Cel", "sky");
  await page.select(automaticSelect, "automatic");
  await page.evaluate(() => {
    const { sceneHost } = window.__terraLab;
    for (const overlay of ["grid", "compass", "labels", "equator"]) sceneHost.setOverlayVisibility(overlay, false);
    sceneHost.getDeepSkyRenderer().setVisible(false);
  });
  const automaticCapture = async (name) => capture(name, await page.evaluate(() =>
    window.viirsTest.sky.automaticEstimate.limitingMagnitudeV), true);
  await relocate(41.38472, 2.11800, 9, 17.43);
  const barcelona = await automaticCapture("automatic-barcelona");
  await relocate(41.21746, 0.81820, 4, 21.13);
  await showDrawer("Cel", "sky");
  const panel = (await page.evaluateHandle((selector) =>
    document.querySelector(selector).parentElement.parentElement,
  automaticSelect)).asElement();
  await panel.scrollIntoView();
  const label = await panel.evaluate((element) => element.lastElementChild.innerText);
  assert.match(label, /Bortle equivalent estimat 4.*SQM zenital estimat 21\.1.*aproximada 6\.2 V.*VIIRS.*2024.*Ajust inicial XOCL 2024/);
  if (evidenceDir) await panel.screenshot({ path: join(evidenceDir, "panell-viirs-torroja.png") });
  const sky = await page.evaluate(() => window.viirsTest.sky);
  assert.equal(sky.lightPollutionSource, "dataset");
  assert.equal(sky.automaticEstimate.heuristic, false);
  assert.match(sky.automaticEstimate.product, /OpenGeoHub VIIRS.*2024/);
  assert.equal(sky.automaticEstimate.sampledCoverage, 1);
  const torroja = await automaticCapture("automatic-torroja");
  await relocate(42.59679, 0.98448, 3, 21.82);
  const amitges = await automaticCapture("automatic-amitges");
  const frames = [barcelona, torroja, amitges];
  assert(frames.every(frame => frame.width === torroja.width && frame.height === torroja.height));
  assert(frames.every((frame, i) => i === 0 || frames[i - 1].components < frame.components));
  assert(frames.every((frame, i) => i === 0 || frames[i - 1].catalogueCandidates < frame.catalogueCandidates));
  assert(frames.every((frame, i) => i === 0 || frames[i - 1].intensity < frame.intensity));
  assert(frames.every((frame, i) => i === 0 || frames[i - 1].skyRgb[0] > frame.skyRgb[0]));
  assert(frames.every(frame => Math.max(...frame.skyRgb) - Math.min(...frame.skyRgb) <= 3));

  const manual = [];
  await send({ type: "set_light_pollution_mode", mode: "bortle" });
  for (const [bortleClass, limit] of [[1, 7.6], [4, 6.1], [7, 4.6], [9, 3.6]]) {
    await send({ type: "set_bortle_class", bortleClass });
    await page.waitForFunction((bortle, magnitude) => {
      const current = window.viirsTest.sky;
      return current.lightPollutionSource === "manual_bortle" && current.bortleClass === bortle
        && Math.abs(current.visibility.zenithMagnitudeLimit - magnitude) < 1e-8;
    }, {}, bortleClass, limit);
    manual.push(await capture(`manual-bortle-${bortleClass}`, limit, true));
  }
  assert(manual.every((frame, i) => i === 0 || manual[i - 1].components > frame.components));
  assert(manual.every((frame, i) => i === 0 || manual[i - 1].intensity > frame.intensity));

  await send({ type: "set_light_pollution_mode", mode: "magnitude" });
  await send({ type: "set_manual_magnitude_limit", magnitudeLimit: 5.5 });
  await page.waitForFunction(() => {
    const sky = window.viirsTest.sky;
    return sky.lightPollutionSource === "manual_magnitude" && sky.visibility.zenithMagnitudeLimit === 5.5;
  });
  await showDrawer("Cel", "sky");
  await page.select(automaticSelect, "automatic");
  await send({ type: "set_observer_location", lat: 40.4168, lon: -3.7038 });
  await page.waitForFunction(() => {
    const sky = window.viirsTest.sky;
    return sky.automaticEstimate?.empiricalSupport === false && sky.automaticEstimate.heuristic
      && Number.isFinite(sky.sqmZenith) && document.body.textContent.includes("confiança baixa");
  });
  await send({ type: "set_observer_location", lat: -70, lon: 0 });
  await waitForCause("out_of_coverage");
  assert.equal(await page.evaluate(() => window.viirsTest.sky.bortleClass), null);
  await send({ type: "set_light_pollution_enabled", enabled: false });
  await page.waitForFunction(() => document.body.textContent.includes("Simulació sense contaminació artificial"));
  assert.equal(await page.evaluate(() => window.viirsTest.catalogues), catalogues);
  assert.deepEqual(errors, []);
  if (evidenceDir) await writeFile(join(evidenceDir, "mesures-webgl.json"), JSON.stringify(summaries, null, 2) + "\n");
  console.log(`VIIRS real, captures amb horitzó DEM, Bortle 1/4/7/9 i catàleg retingut. DTO automàtic: ${Buffer.byteLength(JSON.stringify(sky.automaticEstimate))} bytes.`);
} finally {
  await browser.close();
}
