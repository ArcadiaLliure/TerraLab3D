/** Comprova l'orientació aplicada al disc, no només el contingut del paquet. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
assert(url, "Cal TERRALAB_LUNAR_TEST_URL amb SPICE i els nuclis lunars DE421.");
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  defaultViewport: { width: 900, height: 600 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.lunarOrientationTest = {};
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", evt => {
          if (typeof evt.data !== "string") return;
          const p = JSON.parse(evt.data);
          if (p.type === "temporal_scene_state") window.lunarOrientationTest[p.authority] = p;
        });
      }
    };
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.lunarOrientationTest?.authoritative && window.__terraLab);
  const start = "2026-12-22T18:25:15.000Z";
  const targetOne = "2026-12-22T22:08:34.000Z";
  const targetTwo = "2026-12-22T20:50:00.000Z";
  const seek = t => page.evaluate(utc => window.__terraLab.bridge.sendSetSimulationTime(utc), t);
  const waitFor = (t, authority) => page.waitForFunction(
    (utc, source) => Date.parse(window.lunarOrientationTest[source]?.simulationTime) === Date.parse(utc),
    {timeout: 20000}, t, authority,
  );
  const settle = () => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 750)));
  const quaternion = () => page.evaluate(() =>
    window.__terraLab.sceneHost.getCelestialRoot().getObjectByName("moonBodyRoot").quaternion.toArray(),
  );
  const angularDistance = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((dot, v, i) => dot + v * b[i], 0)))) * 180 / Math.PI;
  await page.evaluate(() => window.__terraLab.bridge.sendSetTimePlaying(false));
  await seek(start);
  await waitFor(start, "authoritative");
  await settle();
  const initial = await quaternion();
  const orientationReady = await page.evaluate(() =>
    window.lunarOrientationTest.authoritative.solarSystem.moon.orientation.quality === "precise",
  );
  assert(orientationReady, "Calen els nuclis lunars DE421 per verificar la rotació.");

  await page.evaluate(() => window.__terraLab.bridge.sendTimelineDragStarted());
  await seek(targetOne);
  await waitFor(targetOne, "preview");
  await settle();
  const previewOne = await quaternion();
  assert(angularDistance(initial, previewOne) > 10, "El disc actualitza l’orientació durant l’arrossegament.");
  await seek(targetTwo);
  await waitFor(targetTwo, "preview");
  await settle();
  const previewTwo = await quaternion();
  assert(angularDistance(previewOne, previewTwo) > 5, "L’orientació segueix també el moviment invers.");
  await page.evaluate(t => window.__terraLab.bridge.sendTimelineDragFinished(t), targetTwo);
  await waitFor(targetTwo, "authoritative");
  await settle();
  const exact = await quaternion();
  const releaseErrorDeg = angularDistance(previewTwo, exact);
  assert(releaseErrorDeg < 0.001, "En deixar la barra, l’orientació no salta al mateix instant.");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    startToFirstPreviewDeg: angularDistance(initial, previewOne),
    reversedPreviewDeg: angularDistance(previewOne, previewTwo),
    releaseErrorDeg,
  }));
} finally {
  await browser.close();
}
