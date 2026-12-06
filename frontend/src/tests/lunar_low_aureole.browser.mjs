import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
assert(url, "Cal l'aplicació amb el nucli DE440s i la resta de nuclis bàsics.");
const output = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
if (output) await mkdir(output, {recursive: true});
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  defaultViewport: {width: 1160, height: 760},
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
          if (p.type === "observer_location_changed") window.lunarProbe.observer = p;
          if (p.type === "temporal_scene_state" && p.authority === "authoritative") {
            window.lunarProbe.scene = p;
          }
        });
      }
    };
  });
  await page.goto(url, {waitUntil: "domcontentloaded"});
  await page.waitForFunction(() => window.__terraLab && window.lunarProbe.scene);
  await page.evaluate(() => {
    const {bridge} = window.__terraLab;
    bridge.sendSetTimePlaying(false);
    bridge.sendSetObserverLocation(41.2124033, 0.80727217, 375.9);
  });
  await page.waitForFunction(() => {
    const p = window.lunarProbe.observer;
    return p && Math.abs(p.lat - 41.2124033) < 1e-6
      && Math.abs(p.lon - .80727217) < 1e-6 && Math.abs(p.heightOffset - 375.9) < .02;
  });
  await page.locator("button[title='Cel']").click();
  const toggle = page.locator("button[aria-label='Llum lunar del cel']");
  const setPose = pose => page.evaluate(p => window.__terraLab.cameraRig.setPose(p), pose);
  const frames = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  async function sample(pos, size = 9) {
    await setPose(pos);
    await frames();
    const clip = await page.evaluate(s => {
      const c = document.querySelector("canvas").getBoundingClientRect();
      return {x: Math.round(c.left + c.width / 2 - s / 2),
        y: Math.round(c.top + c.height / 2 - s / 2), width: s, height: s};
    }, size);
    const png = await page.screenshot({clip, encoding: "base64"});
    return page.evaluate(async data => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
      return [0, 1, 2].map(channel => {
        const values = Array.from({length: rgba.length / 4}, (_, i) => rgba[i * 4 + channel]);
        return values.sort((a, b) => a - b)[values.length >> 1];
      });
    }, png);
  }
  const result = {};
  for (const [label, utc] of [
    ["baixa", "2026-11-25T18:05:08.000Z"],
    ["alta", "2026-12-24T00:00:00.000Z"],
  ]) {
    await page.evaluate(t => window.__terraLab.bridge.sendSetSimulationTime(t), utc);
    await page.waitForFunction(t => Date.parse(window.lunarProbe.scene.simulationTime) === Date.parse(t)
      && window.lunarProbe.scene.skyEnvironment.lunarSky, {}, utc);
    const moon = await page.evaluate(() => {
      const {solarSystem, skyEnvironment} = window.lunarProbe.scene;
      return {...solarSystem.moon, sun: skyEnvironment.sunAltitudeDeg,
        turbidity: skyEnvironment.turbidity, model: skyEnvironment.lunarSky?.model};
    });
    const h = moon.altitudeDeg, az = moon.azimuthDeg, rad = Math.PI / 180;
    assert(label === "alta" ? h > 65 : h > 1 && h < 13, JSON.stringify(moon));
    assert.equal(moon.model, "lunar-single-scatter-v1");
    assert.equal(moon.turbidity, Number(process.env.TERRALAB_TEST_TURBIDITY ?? 2.5));
    const measures = {};
    for (const enabled of [true, false]) {
      const isOn = await page.$eval("button[aria-label='Llum lunar del cel']",
        b => b.getAttribute("aria-pressed") === "true");
      if (isOn !== enabled) await toggle.click();
      const key = enabled ? "amb" : "sense";
      measures[key] = {};
      for (const separation of [0, .6, 2, 5, 15]) {
        const angle = Math.acos(Math.min(1, Math.max(-1,
          (Math.cos(separation * rad) - Math.sin(h * rad) ** 2) / Math.cos(h * rad) ** 2))) / rad;
        // A 15° i Lluna molt alta, mostregem cap avall si no hi ha solució a cota constant.
        const useAlt = Math.abs(angle - 180) < 1e-8 ? h - separation : h;
        measures[key][separation] = await sample({altitudeDeg: useAlt,
          azimuthDeg: useAlt === h ? (az + angle) % 360 : az, horizontalFovDeg: 8, rollDeg: 0});
      }
      if (output) {
        await setPose(label === "baixa"
          ? {altitudeDeg: 13, azimuthDeg: 62.8, horizontalFovDeg: 46.3, rollDeg: 0}
          : {altitudeDeg: h, azimuthDeg: az, horizontalFovDeg: 30, rollDeg: 0});
        await page.waitForFunction(fov => document.querySelector("#location-hud")
          ?.textContent?.includes("FOV: " + fov), {}, label === "baixa" ? "46.3°" : "30.0°");
        await frames();
        await writeFile(output + "/" + label + "-" + key + ".webp", await page.screenshot({type: "webp", quality: 88}));
      }
    }
    const gain = Object.fromEntries([.6, 2, 5, 15].map(angle =>
      [angle, measures.amb[angle][1] - measures.sense[angle][1]]));
    const contrast = Object.fromEntries(["amb", "sense"].map(key =>
      [key, measures[key][0][1] - measures[key][.6][1]]));
    assert(gain[2] > 0 && gain[15] > 0, JSON.stringify({label, gain}));
    assert(Math.abs(gain[.6] - gain[2]) < 12, "No hi ha un nucli brillant i estret imposat.");
    if (label === "baixa") {
      const [r, g, b] = measures.amb[2];
      assert(r > g && g > b, "Amb la Lluna baixa, el fons dispersat no és un vel blanc.");
      assert(contrast.amb >= .88 * contrast.sense, "La claror no ha de rentar el disc baix.");
    }
    result[label] = {altitude: h, azimuth: az, sun: moon.sun, mag: moon.apparentMagnitude,
      turbidity: moon.turbidity,
      measures, gain, contrast};
  }
  assert.deepEqual(errors, []);
  const baseline = process.env.TERRALAB_LUNAR_BASELINE_JSON;
  if (baseline) {
    const before = JSON.parse(await readFile(baseline, "utf8"));
    for (const label of ["baixa", "alta"]) {
      const current = result[label], original = before[label];
      assert(Math.abs(current.altitude - original.altitude) < .02, "Mateixa escena topocèntrica.");
      for (const angle of [0, .6, 2, 5, 15]) {
        assert(Math.abs(current.measures.sense[angle][1] - original.measures.sense[angle][1]) <= 1,
          "Disc i fons sense claror lunar intactes, amb la mateixa atmosfera.");
      }
    }
    assert(result.baixa.gain[2] <= .65 * before.baixa.gain[2], "Menys aurèola amb la Lluna baixa.");
    assert(result.baixa.contrast.amb > before.baixa.contrast.amb, "Més contrast al disc baix.");
    assert(result.alta.gain[2] > 4, "La Lluna alta conserva claror atmosfèrica.");
  }
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
