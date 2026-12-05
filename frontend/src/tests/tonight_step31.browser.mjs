import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_TONIGHT_TEST_URL;
assert(url, "Cal TERRALAB_TONIGHT_TEST_URL amb OpenNGC instal·lat");
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || undefined, headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--enable-unsafe-swiftshader"],
  defaultViewport: { width: 1280, height: 900 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__terraLab?.bridge.state === "connected", { timeout: 30_000 });
  await page.evaluate(() => {
    const bridge = window.__terraLab.bridge;
    bridge.addMessageListener({
      onObserverLocationChanged: (lat, lon) => { window.tonightTestSite = [lat, lon]; },
      onSimulationTimeSnapshot: at => { window.tonightTestTime = at; },
      onTonightResult: result => { window.tonightTestResult = result; },
    });
    bridge.sendSetObserverLocation(41.15, 1.10, 0);
    bridge.sendSetSimulationTime("2026-12-03T22:00:00Z");
  });
  await page.waitForFunction(() => window.tonightTestTime?.startsWith("2026-12-03T22:")
    && Math.abs(window.tonightTestSite?.[0] - 41.15) < .001, { timeout: 15_000 });
  await page.click('[aria-label="Cel"]');
  const panel = '[data-panel="tonight"]';
  await page.click(`${panel} summary`);
  await page.waitForFunction(p => document.querySelectorAll(`${p} li`).length === 5, { timeout: 30_000 }, panel);
  const rows = () => page.$$eval(`${panel} li`, items => items.map(item => ({
    name: item.querySelector("strong")?.textContent,
    hasSvg: !!item.querySelector("svg[aria-hidden=true]"),
    kind: item.querySelector("[data-tonight-avatar]")?.dataset.tonightAvatar,
  })));
  const all = await rows();
  assert(all.every(row => row.hasSvg));
  assert(new Set(all.map(row => row.kind)).size >= 2);
  assert.equal(await page.$(`${panel} select`), null);
  if (process.env.TERRALAB_TONIGHT_SCREENSHOT) await page.screenshot({path: process.env.TERRALAB_TONIGHT_SCREENSHOT});
  const initialId = await page.evaluate(() => window.tonightTestResult.requestId);
  await page.click(`${panel} button[aria-label="Més objectes d’aquesta nit"]`);
  const directory = "[data-tonight-directory]";
  await page.waitForFunction(p => document.querySelectorAll(`${p} [data-tonight-card]`).length > 5, { timeout: 30_000 }, directory);
  await page.type(`${directory} input[type="search"]`, "iNg Nebula");
  await page.waitForFunction(p => [...document.querySelectorAll(`${p} [data-tonight-card]`)]
    .some(card => card.dataset.tonightCard === "NGC6720" && /Ring Nebula/i.test(card.textContent)), { timeout: 10_000 }, directory);
  await page.$eval(`${directory} input[type="search"]`, node => {
    node.value = "";
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.select(`${directory} select`, "NO");
  await page.waitForFunction((p, id) => window.tonightTestResult?.requestId !== id
    && document.querySelectorAll(`${p} li`).length > 0, { timeout: 30_000 }, panel, initialId);
  const northwest = await rows();
  assert.notDeepEqual(northwest.map(row => row.name), all.map(row => row.name));
  assert(northwest.every(row => row.hasSvg));
  await page.keyboard.press("Escape");
  const pose = await page.evaluate(() => window.__terraLab.cameraRig.pose());
  await page.click(`${panel} li button`);
  await page.waitForFunction(p => {
    const current = window.__terraLab.cameraRig.pose();
    return Math.hypot(current.azimuthDeg - p.azimuthDeg, current.altitudeDeg - p.altitudeDeg) > 2;
  }, { timeout: 10_000 }, pose);
  await page.click(`${panel} summary`);
  assert.equal(await page.$eval(panel, node => node.open), false);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ all, northwest, centerMovesCamera: true, errors }, null, 2));
} finally {
  await browser.close();
}
