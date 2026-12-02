import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_FLIGHT_TEST_URL;
const output = process.env.TERRALAB_FLIGHT_EVIDENCE_DIR;
assert(url);
const browser = await puppeteer.launch({
  executablePath: [process.env.CHROME_BIN, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium"]
    .find(path => path && existsSync(path)),
  args: ["--enable-unsafe-swiftshader"], headless: true,
  protocolTimeout: 360_000,
  defaultViewport: { width: 1280, height: 760 },
});

try {
  if (output) await mkdir(output, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /shader|invalid terrain/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.flightTest = { trajectories: {}, layout: null };
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.flightTest.ws = this;
        this.addEventListener("message", event => {
          if (event.data instanceof ArrayBuffer) {
            const length = new DataView(event.data).getUint32(0, true);
            const item = JSON.parse(new TextDecoder().decode(new Uint8Array(event.data, 4, length)));
            if (Array.isArray(item.events) && item.requestId) window.flightTest.trajectories[item.requestId] = item;
            return;
          }
          if (typeof event.data !== "string") return;
          const packet = JSON.parse(event.data);
          if (packet.type === "observer_location_changed" && !packet.navigation) window.flightTest.anchor = packet;
          if (packet.type === "navigation_coordinates_changed") window.flightTest.navigation = packet;
          if (packet.type === "horizon_status") window.flightTest.status = packet;
          if (packet.type === "terrain_tile_layout") window.flightTest.layout = packet;
        });
      }
    };
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const wait = (fn, ...args) => page.waitForFunction(fn, { timeout: 300_000, polling: 500 }, ...args);
  const send = message => page.evaluate(value => window.flightTest.ws.send(JSON.stringify(value)), message);
  const screen = async name => {
    if (!output) return;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: join(output, name) });
  };
  await wait(() => window.__terraLab && window.flightTest.ws?.readyState === WebSocket.OPEN);
  await wait(() => Number.isFinite(window.flightTest.anchor?.elevation));
  await page.click('button[aria-label="Topografia"]');
  await send({ type: "set_time_playing", enabled: false });
  await send({ type: "set_simulation_time", currentTimeIso: "2026-11-23T14:00:00Z" });
  const sampleTrajectory = async requestId => {
    await send({
      type: "request_apparent_trajectory", requestId, objectId: "sun", displayName: "Sol",
      family: "solar_system", bodyId: "sun", startUtc: "2026-11-23T00:00:00Z",
      endUtc: "2026-11-24T00:00:00Z", sampleCount: 48, resolution: "detailed",
      horizonMode: "astronomical",
    });
    const resource = await wait(id => window.flightTest.trajectories[id], requestId);
    const { events, quality } = await resource.jsonValue();
    assert(events.some(event => event.kind === "set"), `Cap posta calculada (${quality})`);
    return events;
  };
  const ground = await sampleTrajectory("ground");
  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(0, 0, 6100, 270, -5));
  await wait(() => window.flightTest.navigation?.geometricHorizonDeg < -2);
  const high = await sampleTrajectory("high");
  const elapsed = (kind, from, to) => (
    Date.parse(to.find(event => event.kind === kind).instantUtc)
    - Date.parse(from.find(event => event.kind === kind).instantUtc)
  ) / 1000;
  assert(elapsed("rise", ground, high) < -300);
  assert(elapsed("set", ground, high) > 300);
  assert(high.find(event => event.kind === "set").horizonElevationDeg < -2);
  console.log(JSON.stringify({ ground, high }));

  await wait(() => window.__terraLab.sceneHost.getDemTerrainLayerRenderer().getWideTerrainRadiusM() === 150_000);
  console.log("Malla inicial de 150 km visible");
  // Desplaçament llarg cap a l'entorn d'Organyà en el marc ENU de Torroja.
  const movedAt = Date.now();
  const retainedTerrain = await page.evaluate(() => {
    const { cameraRig, sceneHost } = window.__terraLab;
    const renderer = sceneHost.getDemTerrainLayerRenderer();
    const before = renderer.getNavigationMesh();
    cameraRig.setFlightPose(43_000, 112_000, 6100, 90, -19);
    return before?.visible && renderer.getNavigationMesh() === before;
  });
  assert(retainedTerrain);
  await wait(() => {
    const layout = window.flightTest.layout;
    return layout?.eastM === 43_000 && layout.northM === 112_000 && layout.radiusM === 150_000
      && window.__terraLab.sceneHost.getDemTerrainLayerRenderer().getResidentTiles().some(tile => {
        if (!tile.mesh.visible) return false;
        const position = tile.mesh.geometry.getAttribute("position").array;
        return tile.mesh.geometry.getIndex().array.some(index =>
          Math.hypot(position[index * 3] - 43_000, -position[index * 3 + 2] - 112_000) > 70_000);
      });
  });
  const streamed = await page.evaluate(() => {
    const renderer = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
    return { tiles: renderer.getResidentTiles().filter(tile => tile.mesh.visible).length,
      triangles: renderer.metrics().triangleCount };
  });
  assert(streamed.tiles > 0 && streamed.triangles > 0);
  const wideMs = Date.now() - movedAt;
  await screen("organya-vol-dem-150km.png");

  await send({ type: "set_observer_location", lat: 0, lon: 0, extraHeight: 0 });
  await wait(() => window.flightTest.anchor?.lat === 0
    && window.__terraLab.sceneHost.getHorizonOcclusionState().quality === "FLAT_FALLBACK");
  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(0, 0, 6100, 90, -2.4));
  const noDem = await wait(() => {
    const state = window.__terraLab.sceneHost.getHorizonOcclusionState();
    return !state.hasDemBackedProfile && state.horizonElevationAtAzimuth(270) < -2
      && state.horizonElevationAtAzimuth(270);
  });
  await screen("curvatura-sense-dem.png");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ wideMs, streamed, noDemDeg: await noDem.jsonValue() }));
} finally {
  await browser.close();
}
