/** Precàrrega i filtres: UI real en Chromium, rellotge i WebSocket controlats. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const entry = new URL("../view/ui/components/SkyDiscovery.ts", import.meta.url).pathname;
const bundle = await build({
  bundle: true, write: false, loader: { ".css": "empty" },
  stdin: { contents: `
    import { SkyDiscovery } from ${JSON.stringify(entry)};
    const listeners = new Set();
    const bridge = {
      state: "connected",
      addMessageListener(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      addStateListener() { return () => {}; },
      queryEphemeris(id, channel, query) { window.fixture.calls.push({ id, channel, ...query }); },
      cancelEphemeris(id, channel) { window.fixture.cancels.push({ id, channel }); },
    };
    const discovery = new SkyDiscovery(bridge, { element: document.createElement("section") }, () => {});
    document.body.append(discovery.overviews, discovery.dialog);
    window.fixture = {
      discovery, calls: [], cancels: [],
      emit(event, ...args) { for (const listener of listeners) listener[event]?.(...args); },
      reply(id, rows, nextOffset = null) {
        this.emit("onEphemerisResult", { requestId: id, status: "ok", rows, nextOffset, kernelGeneration: "test" });
      },
    };
  `, resolveDir: new URL(".", import.meta.url).pathname },
});
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  const panel = "[data-panel=ephemerides]";
  const calls = channel => page.evaluate(channel => window.fixture.calls.filter(row => row.channel === channel), channel);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    window.fixture.emit("onSimulationTimeSnapshot", "2026-12-01T10:00:00Z");
    window.fixture.emit("onObserverLocationChanged", 41.1, 1.2, null, null, 25);
    window.fixture.emit("onTerrainTileLayout", { keys: ["terra"] });
  });
  await page.waitForFunction(() => window.fixture.calls.length === 1);
  const [startup] = await calls("overview-events");
  assert(startup);
  assert.equal(await page.$eval(panel, el => el.open), false);
  assert.equal(startup.notableOnly, true);
  await page.evaluate(id => {
    window.fixture.reply(id, Array.from({ length: 8 }, (_, i) => ({
      kind: "conjunction", actors: ["moon", "venus"], value: 1, unit: "deg",
      utc: `2026-12-${String(i+2).padStart(2, "0")}T00:00:00Z`,
    })), 8);
  }, startup.id);
  assert.equal(await page.$$eval(`${panel} article`, el => el.length), 5);

  await page.evaluate(panel => {
    const { discovery, emit } = window.fixture;
    for (const utc of ["2026-12-01T16:00:00Z", "2026-12-01T19:00:00Z"]) {
      emit("onSimulationTimeSnapshot", utc);
    }
    const summary = document.querySelector(panel);
    discovery.resume(); summary.open = true; summary.open = false; discovery.pause();
    discovery.setTimelineScrubbing(true);
    emit("onSimulationTimeSnapshot", "2026-12-20T11:00:00Z");
    discovery.setTimelineScrubbing(false);
    emit("onSimulationTimeSnapshot", "2026-12-02T15:00:00Z");
  }, panel);
  await wait(550);
  assert.equal((await calls("overview-events")).length, 1);
  assert.match(await page.$eval(`${panel} article time`, el => el.dateTime), /^2026-12-03/);

  await page.evaluate(() => {
    window.fixture.discovery.resume();
    window.fixture.discovery.open("discover");
  });
  await page.waitForFunction(() => window.fixture.calls.filter(x => x.channel === "search").length === 1);
  const form = "dialog[open] [role=tabpanel]:not([hidden]) form";
  assert.equal(await page.$(`${form} button[type=submit]`), null);
  await page.$eval(form, node => {
    const actor = node.querySelector("input[type=search]");
    for (const value of ["P", "Pl", "Plèiades"]) {
      actor.value = value;
      actor.dispatchEvent(new Event("input", { bubbles: true }));
    }
    node.querySelector("input[type=checkbox]").click();
  });
  await page.waitForFunction(() => window.fixture.calls.filter(x => x.channel === "search").length === 2);
  const search = (await calls("search")).at(-1);
  assert.equal(search.actor, "Plèiades");
  assert.equal(search.includeDaytimeLunarOccultations, true);

  await page.evaluate(() => {
    window.fixture.discovery.close();
    window.fixture.emit("onObserverLocationChanged", 41.2, 1.3, null, null, 26);
    for (const version of [1, 2]) {
      window.fixture.emit("onBinaryResourceReady", { role: "horizon_profile", observerGeneration: 2, version, quality: "real" });
    }
  });
  await page.waitForFunction(() => window.fixture.calls.filter(x => x.channel === "overview-events").length === 2);
  await wait(550);
  assert.equal((await calls("overview-events")).length, 2);
  await page.evaluate(() => window.fixture.discovery.dispose());
  console.log("OK: precàrrega una vegada, resum reutilitzat amb el temps i els plecs, filtres automàtics i canvi d’observador agrupat.");
} finally {
  await browser.close();
}
