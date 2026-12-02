// Regressió real: canviar de font retira el recurs profund de l'anterior catàleg.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import puppeteer from "puppeteer";

const [url, output] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true, args: ["--enable-unsafe-swiftshader"], defaultViewport: { width:1280, height:850 },
});
try {
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.catalogSwitchTest = {};
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args); window.catalogSwitchTest.ws = this;
        this.addEventListener("message", ({data}) => {
          if (typeof data !== "string") return;
          const value = JSON.parse(data);
          if (value.type === "star_catalog_status") window.catalogSwitchTest.catalog = value;
          if (value.type === "observation_snapshot") window.catalogSwitchTest.observation = value;
        });
      }
    };
  });
  const wait = fn => page.waitForFunction(fn, { timeout:90000 });
  const send = data => page.evaluate(data => window.catalogSwitchTest.ws.send(JSON.stringify({
    observationRevision:window.catalogSwitchTest.observation.observationRevision, ...data,
  })), data);
  await page.goto(url);
  await wait(() => window.catalogSwitchTest.catalog && window.__terraLab && window.catalogSwitchTest.observation);
  await send({type:"set_star_catalog_mode", mode:"combined"});
  await wait(() => window.catalogSwitchTest.catalog.catalogMode === "combined");
  const savedCamera = await page.evaluate(() => window.catalogSwitchTest.observation.camera);
  await send({type:"configure_camera", focalLengthMm:200, exposureSeconds:30, iso:1600, fNumber:2.8});
  await wait(() => window.catalogSwitchTest.observation.camera.focalLengthMm === 200);
  await send({type:"set_observation_mode", mode:"camera"});
  await wait(() => window.catalogSwitchTest.observation.mode === "camera" &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.starCount > 0);
  const before = await page.evaluate(() => ({
    deep:window.catalogSwitchTest.observation.deepCatalog,
    count:window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera").starCount,
    limit:window.catalogSwitchTest.observation.photographicPreview.estimatedLimitMagnitude,
  }));
  await page.click('button[aria-label="Cel"]');
  await page.$eval('[role="combobox"][aria-label="Catàleg estel·lar"]', element => element.scrollIntoView({block:"center"}));
  await page.click('[role="combobox"][aria-label="Catàleg estel·lar"]');
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval('[role="combobox"]', element => element.getAttribute("aria-expanded")), "false");
  assert.equal(await page.evaluate(() => window.catalogSwitchTest.observation.mode), "camera");
  await page.click('[role="combobox"]');
  await page.click('[data-catalog="simbad"] [role="gridcell"]:first-child button');
  await page.waitForFunction(revision => window.catalogSwitchTest.catalog.catalogMode === "simbad" &&
    !window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera") &&
    window.catalogSwitchTest.observation.deepCatalog.deepQueryRevision > revision &&
    window.catalogSwitchTest.observation.deepCatalog.state === "unavailable",
    {timeout:30000}, before.deep.deepQueryRevision);
  const after = await page.evaluate(() => ({
    catalog:window.catalogSwitchTest.catalog, deep:window.catalogSwitchTest.observation.deepCatalog,
    deepGpuPresent:!!window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera"),
  }));
  assert.equal(after.catalog.deepResidentCount, 0);
  assert.equal(after.catalog.reconciliation.gaia, 0);
  assert.equal(after.deep.selectedStarCount, 0);
  await send({type:"set_star_catalog_mode", mode:"combined"});
  await wait(() => window.catalogSwitchTest.catalog.catalogMode === "combined" &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.starCount > 0);
  const restored = await page.evaluate(() => ({
    deep:window.catalogSwitchTest.observation.deepCatalog,
    count:window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera").starCount,
  }));
  assert(restored.deep.deepQueryRevision > after.deep.deepQueryRevision);
  await send({type:"set_observation_mode", mode:"eye"});
  await wait(() => window.catalogSwitchTest.observation.mode === "eye");
  await send({type:"configure_camera", ...savedCamera});
  await send({type:"set_star_catalog_mode", mode:"combined"});
  await wait(() => window.catalogSwitchTest.catalog.catalogMode === "combined");
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, "selector-instrumental.json"), JSON.stringify({before,after,restored,escapePreservesCamera:true,errors},null,2)+"\n");
  console.log(JSON.stringify({before:before.count, after:after.catalog.deepResidentCount, restored:restored.count, mode:after.catalog.catalogMode, errors}));
} finally { await browser.close(); }
