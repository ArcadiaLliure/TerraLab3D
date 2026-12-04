/** Trànsit solar i ocultació lunar des de la finestra real d'efemèrides. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Cal TERRALAB_BROWSER_URL");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const dialog = "dialog[data-sky-directory]";
const panel = `${dialog} [role=tabpanel]:not([hidden])`;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (...args) {
      window.testSocket = this;
      return send.apply(this, args);
    };
  });
  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']");
  await page.waitForFunction(() => window.testSocket?.readyState === WebSocket.OPEN);
  await page.click(".rail-button[aria-label='Cel']");
  await page.click("[data-panel=ephemerides] summary");
  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(`${dialog}[open]`);

  const form = `${panel} form`;
  const search = (kind, start, end, actor) => page.$eval(form, (node, values) => {
    const [type, startUtc, endUtc, name] = values;
    const dates = node.querySelectorAll("input[type=date]");
    dates[0].value = startUtc;
    dates[1].value = endUtc;
    node.querySelector("select").value = type;
    node.querySelector("input[type=search]").value = name;
    node.requestSubmit();
  }, [kind, start, end, actor]);
  assert(await page.$eval(`${form} select`, node => [...node.options].some(o => o.value === "lunar-occultation")));
  await search("solar-transit", "2026-12-04", "2046-12-03", "Mercuri");
  const solar = `${panel} [data-event-kind="solar-transit"]`;
  await page.waitForSelector(solar, { timeout: 60_000 });
  await page.click(`${solar} details summary`);
  assert.match(await page.$eval(solar, el => el.innerText), /horitzó|Entrada exterior/);
  assert.match(await page.$eval(solar, el => el.innerText), /Diürn/);
  assert.match(await page.$eval(solar, el => el.innerText), /No miris el Sol/);
  assert.match(await page.$eval(solar, el => el.innerText), /Tram visible/);
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    await (await page.$(dialog)).screenshot({ path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/transit-mercuri.webp` });
  }
  await page.click(`${solar} [data-event-action]`);
  await page.waitForSelector(`${dialog}[open]`, { hidden: true });
  await page.waitForFunction(() =>
    window.__getSelectionController().getState().selectedTarget?.bodyId === "sun", { timeout: 20_000 });
  await page.evaluate(() => {
    window.testLocationConfirmed = false;
    window.testSocket.addEventListener("message", event => {
      if (typeof event.data !== "string") return;
      const msg = JSON.parse(event.data);
      if (msg.type === "observer_location_changed" && Math.abs(msg.lat - 51.4779) < 0.001) {
        window.testLocationConfirmed = true;
      }
    });
    window.testSocket.send(JSON.stringify({ type: "set_observer_location", lat: 51.4779, lon: -0.0015, extraHeight: 46 }));
  });
  await page.waitForFunction(() => window.testLocationConfirmed, { timeout: 20_000 });
  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await search("lunar-occultation", "2024-08-20", "2024-08-23", "Saturn");
  const lunar = `${panel} [data-event-kind="lunar-occultation"]`;
  await page.waitForSelector(lunar, { timeout: 60_000 });
  await page.click(`${lunar} details summary`);
  assert.match(await page.$eval(lunar, el => el.innerText), /Lluna \/ Saturn/);
  assert.match(await page.$eval(lunar, el => el.innerText), /Sortida exterior/);
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    await (await page.$(dialog)).screenshot({ path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/ocultacio-saturn.webp` });
  }
  await page.click(`${lunar} [data-event-action]`);
  await page.waitForFunction(() =>
    window.__getSelectionController().getState().selectedTarget?.bodyId === "moon", { timeout: 20_000 });
  assert.deepEqual(errors, []);
  console.log("Trànsit de Mercuri i ocultació de Saturn, contactes i salt al Sol i la Lluna: verificats.");
} finally {
  await browser.close();
}
