import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_VIIRS_TEST_URL;
assert(url, "Indiqueu TERRALAB_VIIRS_TEST_URL cap a l'aplicació amb VIIRS 2024 i Gaia preparats");
const executablePath = [
  process.env.CHROME_BIN,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));
const browser = await puppeteer.launch({
  executablePath, headless: true, args: ["--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /shader error/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const NativeWebSocket = window.WebSocket;
    window.viirsTest = { sky: null, catalogues: 0 };
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        window.viirsTest.socket = this;
        this.addEventListener("message", (event) => {
          if (event.data instanceof ArrayBuffer && event.data.byteLength >= 4) {
            const headerSize = new DataView(event.data).getUint32(0, true);
            const header = JSON.parse(new TextDecoder().decode(new Uint8Array(event.data, 4, headerSize)));
            if (header.type === "star_resource" && header.role === "general") {
              window.viirsTest.catalogues++;
            }
            return;
          }
          if (typeof event.data !== "string") return;
          const msg = JSON.parse(event.data);
          const sky = msg.type === "sky_environment_snapshot" ? msg : msg.skyEnvironment;
          if (sky?.visibility) {
            window.viirsTest.sky = sky;
          }
        });
      }
    };
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.viirsTest.sky && window.viirsTest.catalogues > 0, { timeout: 60_000 });
  const catalogues = await page.evaluate(() => window.viirsTest.catalogues);

  const send = (message) => page.evaluate((data) => window.viirsTest.socket.send(JSON.stringify(data)), message);
  const waitForCause = (cause) => page.waitForFunction(
    (expected) => window.viirsTest.sky?.automaticEstimate?.cause === expected,
    { timeout: 30_000 }, cause,
  );
  await send({ type: "set_light_pollution_enabled", enabled: true });
  await send({ type: "set_observer_location", lat: 41.4, lon: 2.17, extraHeight: 0 });
  await page.evaluate(() => {
    const select = document.querySelector("option[value='automatic']").parentElement;
    select.value = "automatic";
    select.dispatchEvent(new Event("change"));
  });
  await waitForCause("uncalibrated");
  await page.waitForFunction(() => document.body.textContent.includes("Calibratge independent pendent"));
  const sky = await page.evaluate(() => window.viirsTest.sky);
  assert.equal(sky.lightPollutionSource, "unavailable");
  assert.equal(sky.bortleClass, null);
  assert.equal(sky.sqmZenith, null);
  assert.equal(sky.automaticEstimate.limitingMagnitudeV, null);
  assert.match(sky.automaticEstimate.product, /OpenGeoHub VIIRS.*2024/);
  assert.equal(sky.automaticEstimate.sampledCoverage, 1);

  await send({ type: "set_observer_location", lat: -70, lon: 0 });
  await waitForCause("out_of_coverage");
  await page.waitForFunction(() => document.body.textContent.includes("Entorn fora de l’àrea coberta"));
  await send({ type: "set_observer_location", lat: 41.4, lon: 2.17 });
  await waitForCause("uncalibrated");

  await send({ type: "set_light_pollution_mode", mode: "bortle" });
  for (const [bortleClass, limit] of [[1, 7.6], [4, 6.1], [7, 4.6], [9, 3.6]]) {
    await send({ type: "set_bortle_class", bortleClass });
    await page.waitForFunction((bortle, magnitude) => {
      const current = window.viirsTest.sky;
      return current.lightPollutionSource === "manual_bortle" && current.bortleClass === bortle
        && Math.abs(current.visibility.zenithMagnitudeLimit - magnitude) < 1e-8;
    }, {}, bortleClass, limit);
  }
  await send({ type: "set_light_pollution_enabled", enabled: false });
  await page.waitForFunction(() => document.body.textContent.includes("Simulació sense contaminació artificial"));
  assert.equal(await page.evaluate(() => window.viirsTest.catalogues), catalogues);
  assert.deepEqual(errors, []);
  console.log(`VIIRS real, fora de cobertura, retorn, Bortle 1/4/7/9 i desactivació amb catàleg retingut. DTO automàtic: ${Buffer.byteLength(JSON.stringify(sky.automaticEstimate))} bytes.`);
} finally {
  await browser.close();
}
