/** Reproducció comparativa amb el servidor, hores UTC i control real de la UI. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
const output = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
assert(url && output, "Calen TERRALAB_LUNAR_TEST_URL i TERRALAB_LUNAR_EVIDENCE_DIR.");
await mkdir(output, {recursive: true});
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  defaultViewport: {width: 2048, height: 1114},
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error" && /WebGL|shader/i.test(m.text())) errors.push(m.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.lunarProbe = {};
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", evt => {
          if (typeof evt.data !== "string") return;
          const p = JSON.parse(evt.data);
          if (p.type === "temporal_scene_state" && p.authority === "authoritative")
            window.lunarProbe.scene = p;
        });
      }
    };
  });
  await page.goto(url, {waitUntil: "domcontentloaded"});
  await page.waitForFunction(() => window.__terraLab && window.lunarProbe.scene);
  await page.evaluate(() => window.__terraLab.bridge.sendSetTimePlaying(false));
  await page.locator("button[title='Cel']").click();
  const toggleSelector = "button[aria-label='Llum lunar del cel']";
  const toggle = page.locator(toggleSelector);
  const observed = {};
  for (const [label, utc, fov, az, alt] of [
    ["captura-datada", "2026-11-25T18:05:08Z", 46.3, 62.8, 13],
    ["captura-gran-angular", "2026-11-25T18:16:02Z", 120, 56, 35.3],
  ]) {
    await page.evaluate(t => window.__terraLab.bridge.sendSetSimulationTime(t), utc);
    await page.waitForFunction(t => Date.parse(window.lunarProbe.scene.simulationTime) === Date.parse(t)
      && window.lunarProbe.scene.skyEnvironment.lunarSky, {}, utc);
    await page.evaluate(p => window.__terraLab.cameraRig.setPose(p),
      {altitudeDeg: alt, azimuthDeg: az, horizontalFovDeg: fov, rollDeg: 0});
    await page.waitForFunction(fovValue => document.querySelector("#location-hud")?.textContent
      ?.includes("FOV: " + fovValue), {}, fov.toFixed(1));
    for (const enable of [false, true]) {
      if ((await page.$eval(toggleSelector, b => b.getAttribute("aria-pressed") === "true")) !== enable)
        await toggle.click();
      await page.waitForFunction(enabled => !!window.__terraLab.sceneHost.getStarFieldRenderer()
        .getVisibilityState().lunarContrast === enabled, {}, enable);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(() => window.lunarProbe.scene.simulationTime.slice(0, 19) + "Z"), utc);
      const state = await page.evaluate(() => {
        const {solarSystem: {moon}, skyEnvironment: sky} = window.lunarProbe.scene;
        const solar = window.__terraLab.sceneHost.getSolarSystemRenderer();
        return {moonAltitude: moon.altitudeDeg, moonAzimuth: moon.azimuthDeg, moonMagnitude: moon.apparentMagnitude,
          sunAltitude: sky.sunAltitudeDeg, bortle: sky.bortleClass, turbidity: sky.turbidity,
          availableResources: solar.metrics().moon,
          observerHud: document.querySelector("#location-hud")?.innerText ?? null};
      });
      assert(state.moonAltitude > 2 && state.moonAltitude < 15 && state.sunAltitude < -16, JSON.stringify(state));
      const key = label + (enable ? "-amb" : "-sense");
      observed[key] = state;
      await page.screenshot({path: output + "/" + key + ".webp", type: "webp", quality: 87});
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(output + "/escena.json", JSON.stringify(observed, null, 2) + "\n");
} finally { await browser.close(); }
