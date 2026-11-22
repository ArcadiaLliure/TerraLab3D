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
      const horizon = sceneHost.getHorizonOcclusionState().active.metadata;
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
        png, width, height, pixels, intensity, components, pose: cameraRig.pose(),
        time: window.viirsTest.temporal.simulationTime,
        sun: window.viirsTest.sky.sunAltitudeDeg,
        moon: window.viirsTest.temporal.solarSystem.moon?.altitudeDeg,
        bortle: window.viirsTest.sky.bortleClass,
        index: window.viirsTest.sky.automaticEstimate?.relativeIndex ?? null,
        limit: uniforms.u_zenithMagnitudeLimit.value,
        visualMagnitude: uniforms.u_useVisualMagnitude.value,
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
    assert(Math.abs(stats.limit - expectedLimit) < 1e-8, JSON.stringify(stats));
    assert(stats.extinction > 0);
    assert.equal(stats.shaderHorizon, 1);
    assert(["REAL", "PARTIAL_DEM"].includes(stats.horizonQuality), JSON.stringify(stats));
    if (evidenceDir) await writeFile(join(evidenceDir, name + ".png"), Buffer.from(png.split(",")[1], "base64"));
    summaries.push({ name, ...stats });
    console.log(JSON.stringify({ name, ...stats }));
    return stats;
  }

  async function relocate(lat, lon, bortle) {
    await showDrawer("Ubicació", "location");
    const location = ".drawer-page-location";
    await page.locator(`${location} input[placeholder='-90 a 90']`).fill(String(lat));
    await page.locator(`${location} input[placeholder='-180 a 180']`).fill(String(lon));
    await page.locator(`${location} input[placeholder='0']`).fill("0");
    await page.locator(`${location} ::-p-text(Reubicar)`).click();
    try {
      await page.waitForFunction((b) => {
        const { sky, temporal } = window.viirsTest;
        const horizon = window.__terraLab.sceneHost.getHorizonOcclusionState();
        return sky.lightPollutionSource === "dataset" && sky.automaticEstimate?.heuristic
          && Math.abs(sky.bortleClass - b) < 1e-5 && horizon.hasDemBackedProfile
          && horizon.active.metadata.observerGeneration === temporal?.observerGeneration;
      }, { timeout: 90_000 }, bortle);
    } catch (error) {
      const diagnostic = await page.evaluate(() => {
        const { sky, temporal, location, horizonStatus } = window.viirsTest;
        return { bortle: sky.bortleClass, observerRevision: temporal?.observerGeneration, location, horizonStatus };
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
  await relocate(41.3846, 2.1165, 8.5);
  await page.waitForFunction(() => document.body.textContent.includes("Model heurístic, no calibrat"));
  const sky = await page.evaluate(() => window.viirsTest.sky);
  assert.equal(sky.lightPollutionSource, "dataset");
  assert.equal(sky.sqmZenith, null);
  assert.equal(sky.automaticEstimate.heuristic, true);
  assert.match(sky.automaticEstimate.product, /OpenGeoHub VIIRS.*2024/);
  assert.equal(sky.automaticEstimate.sampledCoverage, 1);
  const barcelona = await capture("automatic-barcelona", 3.85, true);
  await relocate(42.5967, 0.9846, 3);
  const amitges = await capture("automatic-amitges", 6.6, true);
  assert.equal(amitges.width, barcelona.width);
  assert.equal(amitges.height, barcelona.height);
  assert(amitges.index < barcelona.index / 10);
  assert(amitges.components > 2 * barcelona.components && amitges.intensity > barcelona.intensity);

  await showDrawer("Cel", "sky");
  const panel = (await page.evaluateHandle((selector) =>
    document.querySelector(selector).parentElement.parentElement,
  automaticSelect)).asElement();
  await panel.scrollIntoView();
  const label = await panel.evaluate((element) => element.lastElementChild.innerText);
  assert.match(label, /Bortle equivalent estimat 3\.0/);
  assert.match(label, /magnitud límit zenital aproximada 6\.60 V/);
  assert.match(label, /VIIRS.*2024.*Model heurístic, no calibrat/);
  if (evidenceDir) await panel.screenshot({ path: join(evidenceDir, "panell-viirs-amitges.png") });

  const manual = [];
  await send({ type: "set_light_pollution_mode", mode: "bortle" });
  for (const [bortleClass, limit] of [[1, 7.6], [4, 6.1], [7, 4.6], [9, 3.6]]) {
    await send({ type: "set_bortle_class", bortleClass });
    await page.waitForFunction((bortle, magnitude) => {
      const current = window.viirsTest.sky;
      return current.lightPollutionSource === "manual_bortle" && current.bortleClass === bortle
        && Math.abs(current.visibility.zenithMagnitudeLimit - magnitude) < 1e-8;
    }, {}, bortleClass, limit);
    manual.push(await capture(`manual-bortle-${bortleClass}`, limit, false));
  }
  assert(manual.every((frame, i) => i === 0 || manual[i - 1].components > frame.components));
  assert(manual.every((frame, i) => i === 0 || manual[i - 1].intensity > frame.intensity));

  await send({ type: "set_light_pollution_mode", mode: "magnitude" });
  await send({ type: "set_manual_magnitude_limit", magnitudeLimit: 5.5 });
  await page.waitForFunction(() => {
    const sky = window.viirsTest.sky;
    return sky.lightPollutionSource === "manual_magnitude" && sky.visibility.zenithMagnitudeLimit === 5.5;
  });
  await page.select(automaticSelect, "automatic");
  await relocate(41.212403, 0.807272, 5.911896606);
  await showDrawer("Cel", "sky");
  const screenshotLocationLabel = await panel.evaluate((element) => element.lastElementChild.innerText);
  assert.match(screenshotLocationLabel, /Bortle equivalent estimat 5\.9.*5\.14 V.*VIIRS.*2024/);
  if (evidenceDir) await panel.screenshot({ path: join(evidenceDir, "panell-viirs-coordenades-captura.png") });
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
