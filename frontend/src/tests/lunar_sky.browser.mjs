import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
assert(url, "Cal TERRALAB_LUNAR_TEST_URL amb l'app i efemèrides SPICE actives.");
const evidence = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  defaultViewport: { width: 1160, height: 760 },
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
    window.lunarTest = {};
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", evt => {
          if (typeof evt.data !== "string") return;
          const p = JSON.parse(evt.data);
          if (p.type === "temporal_scene_state") window.lunarTest[p.authority] = p;
        });
      }
    };
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.lunarTest?.authoritative && window.__terraLab);
  const instant = "2026-12-24T00:00:00.000Z";
  await page.evaluate(utc => {
    const {bridge} = window.__terraLab;
    bridge.sendSetTimePlaying(false);
    bridge.sendSetSimulationTime(utc);
  }, instant);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, instant);
  const profile = await page.evaluate(() => {
    const s = window.lunarTest.authoritative;
    const lunar = s.skyEnvironment.lunarSky;
    if (!lunar) return null;
    const [e,u,n] = lunar.directionENU;
    const altitude = Math.asin(u) * 180/Math.PI;
    const azimuth = (Math.atan2(e,n)*180/Math.PI+360)%360;
    window.__terraLab.cameraRig.animateTo((azimuth+50)%360, 43, 50, 0);
    return { altitude, azimuth, zenithNL: lunar.zenithNanoLamberts, sun: s.skyEnvironment.sunAltitudeDeg };
  });
  assert(profile && profile.altitude > 15 && profile.sun < -18, JSON.stringify(profile));
  await page.locator("button[title='Cel']").click();
  const toggle = page.locator("button[aria-label='Llum lunar del cel']");
  const clip = {x: 375, y: 295, width: 320, height: 160};
  async function sample(name) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const base64 = await page.screenshot({clip, encoding: "base64"});
    if (evidence) await writeFile(evidence + "/" + name + ".png", Buffer.from(base64, "base64"));
    return page.evaluate(async png => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i+1];
      return sum / (pixels.length / 4);
    }, base64);
  }
  const off = await sample("ull-nu-sense-claror-lunar");
  await toggle.click();
  const on = await sample("ull-nu-amb-claror-lunar");
  assert(on > off + 5, "El fons ha de pujar amb el canal lunar: " + JSON.stringify({off, on}));
  const active = await page.evaluate(() => window.__terraLab.sceneHost.getStarFieldRenderer().getVisibilityState().lunarContrast);
  assert(active?.scaleRelative > 0);
  await toggle.click();
  const restored = await sample("ull-nu-claror-desactivada");
  assert(Math.abs(restored - off) < 1, JSON.stringify({off, restored}));

  await toggle.click();
  const scrubInstant = "2026-12-24T01:00:00.000Z";
  await page.evaluate(utc => {
    const {bridge} = window.__terraLab;
    bridge.sendTimelineDragStarted();
    bridge.sendSetSimulationTime(utc);
  }, scrubInstant);
  await page.waitForFunction(utc => {
    const p = window.lunarTest.preview;
    return p && Date.parse(p.simulationTime) === Date.parse(utc) && p.skyEnvironment.lunarSky;
  }, {timeout: 10000}, scrubInstant);
  const sameDirection = await page.evaluate(() => {
    const p = window.lunarTest.preview;
    const moon = p.solarSystem.bodies.find(b => b.id === "moon");
    return p.skyEnvironment.lunarSky.directionENU.every((v, i) => Math.abs(v - moon.directionENU[i]) < 1e-8);
  });
  assert(sameDirection, "El camp lunar i la Lluna han de compartir la posició del paquet temporal.");
  await page.evaluate(utc => window.__terraLab.bridge.sendTimelineDragFinished(utc), scrubInstant);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({profile, off, on, restored, sameDirection}));
} finally {
  await browser.close();
}
