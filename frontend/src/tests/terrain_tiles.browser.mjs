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
  page.on("console", message => {
    if (message.type() === "error" && /shader|tessel·la DEM invàlida/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.tileTest = { layouts: [], statuses: [], versions: new Map() };
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.tileTest.socket = this;
        this.addEventListener("message", ({ data }) => {
          if (typeof data === "string") {
            const packet = JSON.parse(data);
            if (packet.type === "terrain_tile_layout") window.tileTest.layouts.push(packet);
            if (packet.type === "terrain_stream_status") window.tileTest.statuses.push(packet);
          } else if (data instanceof ArrayBuffer) {
            const length = new DataView(data).getUint32(0, true);
            const packet = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
            if (packet.role === "terrain_tile") {
              const previous = window.tileTest.versions.get(packet.tileKey) ?? 0;
              window.tileTest.versions.set(packet.tileKey, previous + 1);
            }
          }
        });
      }
    };
  });
  const wait = (fn, ...args) => page.waitForFunction(fn, { timeout: 180_000, polling: 200 }, ...args);
  const capture = async name => {
    if (output) await page.screenshot({ path: join(output, name) });
  };
  const start = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await wait(() => window.__terraLab && window.tileTest.socket?.readyState === WebSocket.OPEN);
  await page.click('button[aria-label="Topografia"]');
  await page.evaluate(() => {
    window.tileTest.socket.send(JSON.stringify({ type: "set_time_playing", enabled: false }));
    window.tileTest.socket.send(JSON.stringify({ type: "set_simulation_time", currentTimeIso: "2026-11-23T13:03:25Z" }));
  });
  await wait(() => window.tileTest.layouts.some(item => item.keys.length));
  const firstMs = Date.now() - start;
  await wait(() => {
    const { cameraRig } = window.__terraLab;
    return cameraRig.terrainSampler.sampleGround(0, 0)?.valid;
  });
  await page.evaluate(() => {
    const rig = window.__terraLab.cameraRig;
    rig.setFlightPose(0, 0, 600, 0, -12);
  });
  await page.keyboard.down("d");
  await wait(() => window.__terraLab.cameraRig.getNavigationPose().positionEastM > 25);
  await page.keyboard.up("d");
  const before = await page.evaluate(() => window.__terraLab.cameraRig.getNavigationPose());
  await page.keyboard.down("Shift");
  await page.keyboard.down("w");
  await wait(north => window.__terraLab.cameraRig.getNavigationPose().positionNorthM > north + 150, before.positionNorthM);
  const middle = await page.evaluate(() => window.__terraLab.cameraRig.getNavigationPose());
  await wait(north => window.__terraLab.cameraRig.getNavigationPose().positionNorthM > north + 150, middle.positionNorthM);
  await page.keyboard.up("w");
  await page.keyboard.up("Shift");
  await wait(() => window.__terraLab.cameraRig.getMotionState().speedMps < 1);
  const flight = await page.evaluate(() => window.__terraLab.cameraRig.getNavigationPose());
  await page.keyboard.press("f");
  await wait(() => window.__terraLab.cameraRig.getNavigationMode() === "walk");
  const landed = await page.evaluate(() => {
    const rig = window.__terraLab.cameraRig;
    const pose = rig.getNavigationPose();
    return { ...pose, groundM: rig.terrainSampler.sampleLandingGround(pose.positionEastM, pose.positionNorthM)?.heightM };
  });
  assert(Math.hypot(landed.positionEastM - flight.positionEastM, landed.positionNorthM - flight.positionNorthM) < 1);
  assert(Math.abs(landed.positionUpM - landed.groundM - 1.7) < .05);
  await capture("aterratge-mateixa-posicio.png");
  console.log(JSON.stringify({ firstMs, flight, landed }));

  // Exercise the real context menu and the terrain sampler under a loaded destination.
  await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(400, 600, 1100, 90, -65));
  const canvas = await page.$("canvas");
  const bounds = await canvas.boundingBox();
  await page.mouse.click(bounds.x + bounds.width * .64, bounds.y + bounds.height * .48, { button: "right" });
  await page.waitForSelector(".terrain-goto-menu__action", { visible: true, timeout: 10_000 });
  await page.click(".terrain-goto-menu__action");
  const destination = await (await wait(() => window.__terraLab.cameraRig.gotoTarget?.points.at(-1))).jsonValue();
  await wait(target => {
    const rig = window.__terraLab.cameraRig;
    const pose = rig.getNavigationPose();
    return !rig.gotoTarget && Math.hypot(pose.positionEastM - target.eastM, pose.positionNorthM - target.northM) < 1;
  }, destination);

  const initial = await page.evaluate(() => window.tileTest.layouts.at(-1).residentKeys);
  await page.evaluate(() => {
    const rig = window.__terraLab.cameraRig;
    rig.setFlightPose(5100, 800, 5400, 108, -87);
    rig.zoomTo(42);
  });
  await wait(() => window.tileTest.layouts.at(-1)?.eastM === 5100);
  await wait(() => window.tileTest.statuses.at(-1)?.progress === 1);
  const tiled = await page.evaluate(keys => {
    const renderer = window.__terraLab.sceneHost.getDemTerrainLayerRenderer();
    const layout = window.tileTest.layouts.at(-1);
    return {
      visible: layout.keys.length,
      reused: layout.residentKeys.filter(key => keys.includes(key)).length,
      newTiles: layout.residentKeys.filter(key => !keys.includes(key)).length,
      maxUploadsPerTile: Math.max(...window.tileTest.versions.values()),
      spans: [...new Set(renderer.getResidentTiles().filter(tile => tile.mesh.visible).map(tile => tile.tileSpanM))],
      minimumSpacingM: Math.min(...renderer.getResidentTiles().filter(tile => tile.mesh.visible)
        .map(tile => tile.tileSpanM / (tile.sampling.nearAxisM.length - 1))),
      status: window.tileTest.statuses.at(-1),
    };
  }, initial);
  assert(tiled.visible > 10 && tiled.spans.length > 2 && tiled.spans.some(span => span <= 1280));
  assert(tiled.minimumSpacingM <= 20);
  assert(tiled.reused > 0 && tiled.newTiles > 0);
  assert.equal(tiled.maxUploadsPerTile, 1);
  assert.deepEqual(errors, []);
  await capture("lod-vol-tessel-les.png");
  console.log(JSON.stringify({ destination, tiled }));
} finally {
  await browser.close();
}
