// Regressió del mode exclusiu SIMBAD amb Gaia ja instal·lat a la biblioteca.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import puppeteer from "puppeteer";

const [url, output] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true, args: ["--enable-unsafe-swiftshader"], defaultViewport: { width: 1280, height: 760 },
});
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    window.simbadTest = {};
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.simbadTest.ws = this;
        this.addEventListener("message", ({ data }) => {
          if (typeof data !== "string") return;
          const message = JSON.parse(data);
          if (message.type === "star_catalog_status") window.simbadTest.catalog = message;
          if (message.type === "observation_snapshot") window.simbadTest.observation = message;
          if (message.type === "resource_catalog_snapshot") window.simbadTest.resources = message;
        });
      }
    };
  });
  await page.goto(url);
  const wait = (predicate, arg) => page.waitForFunction(predicate, { timeout: 60000 }, arg);
  await wait(() => window.simbadTest.catalog && window.simbadTest.observation && window.__terraLab);
  await page.evaluate(() => window.simbadTest.ws.send(JSON.stringify({ type: "set_star_catalog_mode", mode: "simbad" })));
  await wait(() => window.simbadTest.catalog.catalogMode === "simbad");
  await page.evaluate(() => window.simbadTest.ws.send(JSON.stringify({ type: "request_catalog_snapshot" })));
  await wait(() => window.simbadTest.resources);
  const installed = await page.evaluate(() => window.simbadTest.resources.installedStates);
  assert(Object.entries(installed).some(([key, value]) => key.startsWith("sky.stars.full::") && value.status === "READY"));
  const modes = {};
  for (const mode of ["telescope", "camera", "eye"]) {
    await page.evaluate(mode => window.simbadTest.ws.send(JSON.stringify({
      type: "set_observation_mode", mode,
      observationRevision: window.simbadTest.observation.observationRevision,
    })), mode);
    await wait(mode => window.simbadTest.observation.mode === mode, mode);
    if (mode === "camera") {
      await page.evaluate(() => window.simbadTest.ws.send(JSON.stringify({
        type: "request_camera_depth", deepQueryRevision: 100000,
        observationRevision: window.simbadTest.observation.observationRevision,
        raDeg: 83, decDeg: 0, radiusDeg: 5, photometricLimit: 12,
      })));
      await wait(() => window.simbadTest.observation.deepCatalog.state === "unavailable");
    }
    modes[mode] = await page.evaluate(() => {
      const renderer = window.__terraLab.sceneHost.getStarFieldRenderer();
      return {
        source: window.simbadTest.catalog.effectiveSource,
        gaia: window.simbadTest.catalog.reconciliation.gaia,
        stars: renderer.getResource("stars:general")?.starCount,
        deepResource: !!renderer.getResource("stars:deep:camera"),
        deepState: window.simbadTest.observation.deepCatalog.state,
      };
    });
    assert.equal(modes[mode].source, "simbad");
    assert.equal(modes[mode].gaia, 0);
    assert(modes[mode].stars > 0);
    assert.equal(modes[mode].deepResource, false);
  }
  await page.click('button[aria-label="Cel"]');
  await wait(() => document.querySelector(".drawer-page-sky")?.textContent.includes("SIMBAD local (V ≤"));
  await page.evaluate(() => {
    [...document.querySelectorAll(".drawer-page-sky span")]
      .find(element => element.textContent.startsWith("SIMBAD local (V ≤"))
      .scrollIntoView({ block: "center" });
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.screenshot({ path: resolve(output, "simbad-exclusiu-cataleg.png") });
  await writeFile(resolve(output, "simbad-exclusiu-modes.json"), JSON.stringify({ gaiaInstalled: true, modes }, null, 2) + "\n");
  console.log({ gaiaInstalled: true, modes });
} finally {
  await browser.close();
}
