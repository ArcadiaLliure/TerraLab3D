import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_FLIGHT_TEST_URL;
const output = process.env.TERRALAB_FLIGHT_EVIDENCE_DIR;
assert(url);
if (output) await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: [process.env.CHROME_BIN, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium"]
    .find(path => path && existsSync(path)),
  args: ["--enable-unsafe-swiftshader"],
  headless: true,
  protocolTimeout: 360_000,
  defaultViewport: { width: 1280, height: 760 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.terrainTest = { terrain: [], anchors: [], layout: null };
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.terrainTest.socket = this;
        this.addEventListener("message", ({ data }) => {
          if (typeof data === "string") {
            const packet = JSON.parse(data);
            if (packet.type === "terrain_stream_status") window.terrainTest.terrain.push(packet);
            if (packet.type === "terrain_tile_layout") window.terrainTest.layout = packet;
            if (packet.type === "observer_location_changed" && !packet.navigation) {
              window.terrainTest.anchors.push(packet);
            }
          }
        });
      }
    };
  });
  const wait = (fn, ...args) => page.waitForFunction(fn, { timeout: 300_000, polling: 250 }, ...args);
  const capture = async (name) => {
    if (output) await page.screenshot({ path: join(output, name) });
  };
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await wait(() => window.__terraLab && window.terrainTest.socket?.readyState === WebSocket.OPEN);
  await page.click('button[aria-label="Topografia"]');
  await page.evaluate(() => {
    window.terrainTest.socket.send(JSON.stringify({ type: "set_time_playing", enabled: false }));
    window.terrainTest.socket.send(JSON.stringify({ type: "set_simulation_time", currentTimeIso: "2026-11-23T13:03:25Z" }));
  });
  await wait(() => window.terrainTest.terrain.some(m => m.phase === "loading"));
  await wait(() => document.querySelector('[data-progress-kind="terrain"]').textContent.includes("Carregant la malla"));
  const initialHandle = await wait(() => {
    const status = window.terrainTest.terrain.at(-1);
    return status?.progress === 1 && status;
  });
  const initial = await initialHandle.jsonValue();
  assert.equal(initial.requestedRadiusM, 150_000);
  assert(initial.coverage > 0);
  if (initial.coverage < 0.99) {
    assert.equal(initial.phase, "partial");
    await wait(() => document.querySelector('[data-progress-kind="terrain"]').textContent.includes("cobertura parcial"));
    assert(await page.$eval('[data-progress-kind="terrain"]', node => node.firstElementChild.style.color !== "rgb(74, 222, 128)"));
  }
  await capture("malla-cobertura-dem.png");
  const stages = await page.evaluate(generation =>
    window.terrainTest.terrain.filter(m => m.generation === generation).map(({ progress }) => progress), initial.generation);
  assert(stages.some(p => p > 0.25 && p < 0.95));
  assert(stages.every((value, index) => index === 0 || value >= stages[index - 1]));
  console.log(JSON.stringify({ initial, stages }));

  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(0, 0, 1200, 90, -65));
  const canvas = await page.$("canvas");
  const bounds = await canvas.boundingBox();
  assert(bounds);
  await page.mouse.click(bounds.x + bounds.width * 0.64, bounds.y + bounds.height * 0.48, { button: "right" });
  await page.waitForSelector(".terrain-goto-menu__action", { visible: true });
  await page.click(".terrain-goto-menu__action");
  const menuDestination = await (await wait(() => window.__terraLab.cameraRig.gotoTarget?.points.at(-1))).jsonValue();
  await wait(({ eastM, northM }) => {
    const rig = window.__terraLab.cameraRig;
    const pose = rig.getNavigationPose();
    return !rig.gotoTarget && Math.hypot(pose.positionEastM - eastM, pose.positionNorthM - northM) < 1;
  }, menuDestination);
  console.log(JSON.stringify({ menuDestination }));

  const ridge = await page.evaluate(() => {
    const { cameraRig } = window.__terraLab;
    const sampler = cameraRig.terrainSampler;
    const start = sampler.sampleGround(0, 0).heightM + 3;
    for (const range of [2800, 3600, 4800, 6200]) {
      for (let direction = 0; direction < 360; direction += 6) {
        const angle = direction * Math.PI / 180;
        const east = range * Math.sin(angle);
        const north = range * Math.cos(angle);
        const destination = sampler.sampleGround(east, north);
        if (!destination) continue;
        const arrival = Math.max(start, destination.heightM + 100);
        let obstacle = 0;
        for (let step = 1; step < 100; step++) {
          const fraction = step / 100;
          const probe = sampler.sampleGround(east * fraction, north * fraction);
          if (!probe) break;
          obstacle = Math.max(obstacle, probe.heightM + 2 - (start + (arrival - start) * fraction));
        }
        if (obstacle < 30) continue;
        cameraRig.setFlightPose(0, 0, start, direction, -8);
        if (cameraRig.gotoFlightTo(east, north, destination.heightM)) {
          return { east, north, obstacle, waypoints: cameraRig.gotoTarget.points.length };
        }
      }
    }
    return null;
  });
  assert(ridge?.waypoints === 3, "la ruta real ha de requerir una ascensió abans de la carena");
  await wait(({ east, north }) => {
    const rig = window.__terraLab.cameraRig;
    const pose = rig.getNavigationPose();
    return !rig.gotoTarget && Math.hypot(pose.positionEastM - east, pose.positionNorthM - north) < 1;
  }, ridge);
  console.log(JSON.stringify({ ridge }));

  const movedAt = Date.now();
  assert(await page.evaluate(() => {
    const { cameraRig, sceneHost } = window.__terraLab;
    const renderer = sceneHost.getDemTerrainLayerRenderer();
    const previous = renderer.getNavigationMesh();
    cameraRig.setFlightPose(5000, 0, 5500, 90, -70);
    return previous?.visible && renderer.getNavigationMesh() === previous;
  }));
  await wait(() => window.terrainTest.layout?.eastM === 5000);
  await capture("malla-en-curs.png");
  await wait(() => {
    const renderer = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
    return renderer.getWideTerrainRadiusM() === 150_000 && window.terrainTest.terrain.at(-1)?.progress === 1;
  });
  const refineMs = Date.now() - movedAt;
  await capture("malla-recentrada.png");

  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(10_000, 0, 5500, 90, -70));
  await wait(() => window.terrainTest.terrain.at(-1)?.phase === "loading");
  await page.click('button[aria-label="Ubicació"]');
  await page.locator(".drawer-page-location input[placeholder='-90 a 90']").fill("41.21746");
  await page.locator(".drawer-page-location input[placeholder='-180 a 180']").fill("0.81820");
  const relocatedAt = Date.now();
  await page.locator(".drawer-page-location button::-p-text(Reubicar)").click();
  await wait(() => window.terrainTest.anchors.at(-1)?.lat === 41.21746
    && window.terrainTest.anchors.at(-1)?.lon === 0.8182
    && !window.__terraLab.cameraRig.gotoTarget && window.__terraLab.cameraRig.getNavigationPose().positionEastM === 0);
  const relocateMs = Date.now() - relocatedAt;
  await capture("reubicar-mentre-es-carrega.png");
  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(100, 90, 1200));
  const anchorCount = await page.evaluate(() => window.terrainTest.anchors.length);
  await page.locator(".drawer-page-location button::-p-text(Reubicar)").click();
  await wait(previous => window.terrainTest.anchors.length > previous
    && window.terrainTest.anchors.at(-1)?.lat === 41.21746
    && window.__terraLab.cameraRig.getNavigationPose().positionEastM === 0
    && window.__terraLab.cameraRig.getNavigationPose().positionNorthM === 0, anchorCount);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ refineMs, relocateMs }));
} finally {
  await browser.close();
}
