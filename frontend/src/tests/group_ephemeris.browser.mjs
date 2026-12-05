/** Seguiment conjunt amb rellotge i posicions reals, i una fita injectada al WebSocket. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Indica TERRALAB_BROWSER_URL.");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const timeout = { timeout: 45_000 };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data === "string") {
        const request = JSON.parse(data);
        if (request.type === "query_ephemeris_events" && request.channel === "overview-events") {
          setTimeout(() => this.dispatchEvent(new MessageEvent("message", {
            data: JSON.stringify({
              type: "ephemeris_query_result", status: "ok", requestId: request.requestId,
              kernelGeneration: "fixture",
              rows: [{
                kind: "conjunction", utc: "2026-12-21T23:04:07Z",
                actors: ["moon", "M45"], actorNames: ["Lluna", "Plèiades"],
                fixedActors: [{ id: "M45", raDeg: 56.75, decDeg: 24.1167 }],
                value: 0.4, unit: "deg", resolutionSeconds: 20,
              }],
            }),
          })), 0);
          return;
        }
      }
      return send.apply(this, [data]);
    };
  });

  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']", timeout);
  await page.click(".rail-button[aria-label='Cel']");
  await page.click("[data-panel=ephemerides] summary");
  const card = "[data-panel=ephemerides] [data-event-action]";
  await page.waitForSelector(card, { ...timeout, visible: true });
  await page.click(card);
  await page.waitForFunction(() => {
    const labels = [...document.querySelectorAll(".celestial-selection-label")]
      .filter(el => el.getClientRects().length)
      .map(el => el.textContent);
    return labels.includes("Lluna") && labels.includes("Plèiades");
  }, timeout);
  const checkCentered = () => page.waitForFunction(() => {
    const labels = [...document.querySelectorAll(".celestial-selection-label")]
      .filter(el => el.getClientRects().length && ["Lluna", "Plèiades"].includes(el.textContent));
    if (labels.length !== 2) return false;
    const container = labels[0].parentElement.parentElement.getBoundingClientRect();
    const [a, b] = labels.map(label => label.parentElement.getBoundingClientRect());
    return Math.abs((a.x + a.width / 2 + b.x + b.width / 2) / 2 - container.x - container.width / 2) < 20 &&
      Math.abs((a.y + a.height / 2 + b.y + b.height / 2) / 2 - container.y - container.height / 2) < 20;
  }, timeout);
  await checkCentered();
  const camera = () => page.evaluate(() => window.__getSceneHost().camera.quaternion.toArray());
  const before = await camera();
  await page.evaluate(() => window.__setSimulationTime("2026-12-22T00:04:07Z"));
  await page.waitForFunction(previous => window.__getSceneHost().camera.quaternion.toArray()
    .some((value, i) => Math.abs(value - previous[i]) > 0.005), timeout, before);
  await checkCentered();
  await page.evaluate(() => window.__selectSun());
  await page.waitForFunction(() => [...document.querySelectorAll(".celestial-selection-label")]
    .every(label => label.textContent !== "Plèiades" || !label.getClientRects().length), timeout);
  assert.deepEqual(errors, []);
  console.log("OK: Lluna i Plèiades ressaltades, punt mig seguit i selecció individual preservada.");
} finally {
  await browser.close();
}
