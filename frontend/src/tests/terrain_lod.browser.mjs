import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_FLIGHT_TEST_URL;
const output = process.env.TERRALAB_FLIGHT_EVIDENCE_DIR;
const baseline = process.env.TERRALAB_LOD_BASELINE === "1";
const checkPreview = process.env.TERRALAB_LOD_CHECK_PREVIEW === "1";
const checkRecentre = process.env.TERRALAB_LOD_CHECK_RECENTRE === "1";
assert(url);
if (output) await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: [process.env.CHROME_BIN, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium"]
    .find(path => path && existsSync(path)),
  args: ["--enable-unsafe-swiftshader"], headless: true,
  protocolTimeout: 360_000,
  defaultViewport: { width: 1280, height: 760 },
});
try {
  const page = await browser.newPage();
  const oldBundle = baseline && process.env.TERRALAB_LOD_BASELINE_BUNDLE;
  if (oldBundle) {
    const bundle = await readFile(oldBundle);
    await page.setRequestInterception(true);
    page.on("request", request => new URL(request.url()).pathname === "/bundle.js"
      ? request.respond({ status: 200, contentType: "text/javascript", body: bundle })
      : request.continue());
  }
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /shader|invalid terrain/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.lodTest = { chunks: [] };
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.lodTest.ws = this;
        this.addEventListener("message", ({ data }) => {
          if (typeof data === "string") {
            const message = JSON.parse(data);
            if (message.type === "navigation_coordinates_changed") window.lodTest.pose = message;
            return;
          }
          if (!(data instanceof ArrayBuffer)) return;
          const length = new DataView(data).getUint32(0, true);
          const metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
          if (metadata.role === "terrain_stream_chunk") {
            window.lodTest.chunks.push({ ...metadata, receivedAt: Date.now() });
          }
        });
      }
    };
  });
  const start = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const wait = (fn, ...args) => page.waitForFunction(fn, { timeout: 300_000, polling: 500 }, ...args);
  await wait(() => window.__terraLab && window.lodTest.ws?.readyState === WebSocket.OPEN);
  await page.click('button[aria-label="Topografia"]');
  await page.evaluate(() => {
    window.lodTest.ws.send(JSON.stringify({ type: "set_time_playing", enabled: false }));
    window.lodTest.ws.send(JSON.stringify({ type: "set_simulation_time", currentTimeIso: "2026-11-23T13:03:25Z" }));
  });
  await wait(() => window.__terraLab.sceneHost.getDemTerrainLayerRenderer().getWideTerrainRadiusM() > 0);
  await page.evaluate(() => {
    const { cameraRig, sceneHost } = window.__terraLab;
    const sampling = sceneHost.getDemTerrainLayerRenderer().getNavigationSampling();
    if (sampling?.centerEastM || sampling?.centerNorthM) cameraRig.setFlightPose(0, 0, 120);
  });
  await wait(() => {
    const terrain = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
    const sampling = terrain.getNavigationSampling();
    return terrain.getWideTerrainRadiusM() === 150_000
      && sampling?.centerEastM === 0 && sampling.centerNorthM === 0;
  });
  const wideMs = Date.now() - start;
  const previewAt = await page.evaluate(() => window.lodTest.chunks.find(m => m.streamKind === "wide"
    && m.visibleRadiusM === 12_000)?.receivedAt ?? null);
  if (checkPreview) assert(previewAt !== null && previewAt - start < wideMs, "the near terrain must arrive first");
  console.log(`Radi de 150 km disponible al cap de ${wideMs} ms`);
  // Exercise the transition out of the local detail already on screen.
  await wait(() => window.lodTest.chunks.some(m => m.streamKind === "detail"));
  await page.evaluate(() => {
    window.__terraLab.cameraRig.setFlightPose(-240, -118, 5432, 108, -89.3);
    window.__terraLab.cameraRig.zoomTo(120);
  });
  const pose = await wait(() => window.lodTest.pose?.eyeElevationM > 5000 && window.lodTest.pose);
  const eyeHeightM = (await pose.jsonValue()).eyeElevationM;
  if (!baseline) {
    await wait(elevation => document.querySelector("#location-hud")?.textContent
      ?.includes(`Alçada efectiva: ${elevation.toFixed(1)} m`), eyeHeightM);
  }
  const renderState = await wait(old => {
    const renderer = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
    const layers = renderer.getStreamingNavigationLayers();
    const wide = layers.find(layer => layer.sampling?.polarDistanceM.at(-1) === 150_000);
    if (!wide || (!old && layers.some(layer => layer !== wide && layer.mesh.visible))) return false;
    const ring = wide.sampling.polarDistanceM.findIndex(distance => distance >= 6000);
    const inner = wide.sampling.polarDistanceM.findIndex(distance => distance >= 1500);
    const count = wide.sampling.polarAzimuthCounts?.[ring] ?? 360 / wide.sampling.polarAzimuthStepDeg;
    const innerCount = wide.sampling.polarAzimuthCounts?.[inner] ?? count;
    const geometry = wide.mesh.geometry;
    const positions = geometry.getAttribute("position").array;
    const triangles = geometry.getIndex().array;
    return {
      atSixKmM: 2 * Math.PI * wide.sampling.polarDistanceM[ring] / count,
      atOneHalfKmM: 2 * Math.PI * wide.sampling.polarDistanceM[inner] / innerCount,
      radialStepM: wide.sampling.polarDistanceM[ring] - wide.sampling.polarDistanceM[ring - 1],
      visibleLayers: layers.filter(layer => layer.mesh.visible).length,
      vertices: positions.length / 3,
      distantCoverage: triangles.some(i => Math.hypot(positions[i * 3], positions[i * 3 + 2]) > 70_000),
    };
  }, baseline);
  const metrics = await renderState.jsonValue();
  assert(metrics.distantCoverage);
  if (!baseline) {
    assert(metrics.atSixKmM < 55);
    assert(metrics.atOneHalfKmM < 14);
    assert(metrics.radialStepM < 85);
    assert.equal(metrics.visibleLayers, 1);
  }
  for (const fov of [120, 34.8]) {
    await page.evaluate(value => {
      window.__terraLab.cameraRig.zoomTo(value);
    }, fov);
    await wait(value => document.querySelector("#location-hud")?.textContent
      ?.includes(`FOV: ${value.toFixed(1)}°`), fov);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    if (output) await page.screenshot({ path: join(output, `torroja-${baseline ? "abans" : "ara"}-${fov}.png`) });
  }
  let recentreMs = null;
  if (checkRecentre) {
    const movedAt = Date.now();
    const retained = await page.evaluate(() => {
      const { cameraRig, sceneHost } = window.__terraLab;
      const terrain = sceneHost.getDemTerrainLayerRenderer();
      const before = terrain.getNavigationMesh();
      cameraRig.setFlightPose(43_000, 112_000, 5432, 108, -89.3);
      return before?.visible && terrain.getNavigationMesh() === before;
    });
    assert(retained, "the visible terrain must stay resident while crossing the coverage window");
    await wait(() => {
      const terrain = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
      const sampling = terrain.getNavigationSampling();
      return terrain.getWideTerrainRadiusM() === 150_000 && sampling?.centerEastM === 43_000
        && sampling.centerNorthM === 112_000 && sampling.polarAzimuthCounts?.includes(720);
    });
    recentreMs = Date.now() - movedAt;
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    previewMs: previewAt === null ? null : previewAt - start, wideMs, eyeHeightM, recentreMs, ...metrics,
  }));
} finally {
  await browser.close();
}
