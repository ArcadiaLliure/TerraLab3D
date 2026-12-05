/** Regressió a Chromium del directori d'eclipsis amb el servidor i SPICE reals. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Indica TERRALAB_BROWSER_URL.");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const dialog = "dialog[data-sky-directory]";
const panel = `${dialog} [role=tabpanel]:not([hidden])`;
const overview = "[data-panel=eclipses]";
const timeout = { timeout: 55_000 };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.testOutgoing = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      window.testSocket = this;
      if (typeof data === "string") window.testOutgoing.push(JSON.parse(data));
      return send.apply(this, [data]);
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => window.testSocket?.readyState === WebSocket.OPEN, timeout);
  await page.evaluate(() => new Promise(resolve => {
    const onMessage = e => {
      if (typeof e.data !== "string") return;
      const msg = JSON.parse(e.data);
      if (msg.type === "observer_location_changed" && Math.abs(msg.lat - 41.1189) < 0.001) {
        window.testSocket.removeEventListener("message", onMessage);
        resolve();
      }
    };
    window.testSocket.addEventListener("message", onMessage);
    window.testSocket.send(JSON.stringify({ type: "set_observer_location", lat: 41.1189, lon: 1.2445, extraHeight: 50 }));
  }));
  await page.evaluate(() => window.__setSimulationTime("2026-08-12T17:00:00Z"));
  await page.click(".rail-button[aria-label='Cel']");
  await page.click(`${overview} summary`);
  await page.waitForFunction(s => [...document.querySelectorAll(s)].some(el =>
    el.dateTime.startsWith("2026-08-12T18:3")), timeout, `${overview} article time`);
  assert(await page.evaluate(() => window.testOutgoing.some(x => x.channel === "overview-eclipses" && x.visibleOnly === true)));
  assert(await page.$$eval(`${overview} article`, el => el.length <= 5 && el.every(card =>
    card.querySelector("[data-event-action]") && !card.textContent.includes("màxim mundial"))));
  await page.click(`${overview} button[aria-label^="Més"]`);
  await page.waitForSelector(`${panel} form`);
  const onlyVisible = `${panel} input[type=checkbox]`;
  assert.equal(await page.$eval(onlyVisible, el => el.checked), true);
  const search = (date, type, local) => page.evaluate((selector, date, type, local) => {
    const form = document.querySelector(selector);
    for (const input of form.querySelectorAll("input[type=date]")) input.value = date;
    form.querySelector("select").value = type;
    form.querySelector("input[type=checkbox]").checked = local;
    form.requestSubmit();
  }, `${panel} form`, date, type, local);
  await search("2027-07-18", "lunar", true);
  await page.waitForFunction(s => document.querySelector(s)?.textContent.includes("Cap resultat"), timeout, panel);
  await search("2027-07-18", "lunar", false);
  await page.waitForFunction(s => document.querySelector(s)?.textContent.includes("Eclipsi sota l’horitzó local"),
    timeout, `${panel} article`);
  assert.equal(await page.$(`${panel} article [data-event-action]`), null);
  const shot = process.env.ECLIPSE_SCREENSHOT_DIR;
  if (shot) await (await page.$(dialog)).screenshot({path: `${shot}/cataleg-mundial-eclipsi-no-visible.webp`});

  await search("2026-08-12", "solar", true);
  await page.waitForFunction(s => document.querySelector(s)?.textContent.includes("Eclipsi solar · total"),
    timeout, `${panel} article`);
  const card = `${panel} article`;
  assert.match(await page.$eval(`${card} time`, el => el.dateTime), /^2026-08-12T18:3/);
  const time = await page.$eval(`${card} time`, el => Date.parse(el.dateTime));
  const stats = `${card} [data-eclipse-metrics]`;
  const corona = `${card} [data-eclipse-corona]`;
  assert.match(await page.$eval(stats, el => el.textContent), /Durada: .* · Totalitat: .* · Disc cobert: 100 %/);
  const lowTint = await page.$eval(corona, el => el.dataset.coronaTint);
  assert.notEqual(lowTint, "rgb(255, 255, 255)");
  assert.equal(await page.$$eval(`${card} details li`, items => items.filter(el =>
    /^C[1-4]/.test(el.textContent)).length), 4);
  if (shot) {
    await page.click(`${card} details summary`);
    await (await page.$(dialog)).screenshot({path: `${shot}/eclipsi-local-tarragona.webp`});
  }
  await search("2027-08-02", "solar", true);
  await page.waitForFunction(s => document.querySelector(s)?.textContent.includes("Eclipsi solar · parcial"),
    timeout, card);
  assert.match(await page.$eval(stats, el => el.textContent), /Disc cobert: \d+,\d{2} %/);
  assert.equal(await page.$(corona), null);
  assert.equal(await page.$eval(`${card} [data-eclipse-avatar]`, el => el.dataset.eclipseAvatar), "partial");
  if (shot) await (await page.$(dialog)).screenshot({path: `${shot}/eclipsi-parcial-al-maxim.webp`});

  // L'API es prova amb SPICE i carenes sintètiques a test_eclipse_directory.py.
  // Aquí injectem les dues respostes al WebSocket per comprovar el text i l'acció.
  await page.evaluate(() => {
    const ws = window.testSocket;
    const original = ws.onmessage;
    ws.onmessage = event => {
      if (window.testEclipseTerrain && typeof event.data === "string") {
        const response = JSON.parse(event.data);
        const request = window.testOutgoing.findLast(x => x.requestId === response.requestId);
        if (response.type === "ephemeris_query_result" && request?.channel === "search"
            && request.mode === "eclipse" && response.rows?.[0]?.localClassification === "total") {
          const row = response.rows[0];
          if (window.testEclipseTerrain === "high") {
            row.eclipseAppearance.sunAltitudeDeg = 35;
          } else if (window.testEclipseTerrain === "partial") {
            row.totalityTerrainOccluded = true;
            row.visibleClassification = "partial";
          } else {
            row.visible = false;
            row.localVisibility = "terrain-occluded-total";
            delete row.navigationUtc;
            delete row.visibleClassification;
          }
          return original.call(ws, new MessageEvent("message", { data: JSON.stringify(response) }));
        }
      }
      return original.call(ws, event);
    };
  });
  await page.evaluate(() => { window.testEclipseTerrain = "high"; });
  await search("2026-08-12", "solar", true);
  await page.waitForFunction(s => document.querySelector(s)?.dataset.coronaTint === "rgb(255, 255, 255)",
    timeout, corona);
  for (const [mode, label] of [
    ["partial", "Totalitat no visible des de la ubicació actual · fase parcial visible"],
    ["hidden", "No visible des de la ubicació actual · ocult pel relleu"],
  ]) {
    await page.evaluate(mode => { window.testEclipseTerrain = mode; }, mode);
    await search("2026-08-12", "solar", true);
    await page.waitForFunction((s, label) => document.querySelector(s)?.textContent.includes(label),
      timeout, card, label);
    assert.equal(await page.$eval(`${card} strong`, el => el.textContent), "Eclipsi solar · total");
    assert.equal(Boolean(await page.$(`${card} [data-event-action]`)), mode === "partial");
    assert.match(await page.$eval(stats, el => el.textContent), /Disc cobert: 100 %/);
    assert(await page.$(corona));
  }
  await page.evaluate(() => { delete window.testEclipseTerrain; });
  await search("2026-08-12", "solar", true);
  await page.waitForSelector(`${card} [data-event-action]`, timeout);
  await page.click(`${card} [data-event-action]`);
  await page.waitForFunction(() => {
    const selected = window.__getSelectionController().getState().selectedTarget;
    return selected?.kind === "solar_system" && selected.bodyId === "sun";
  }, timeout);
  assert.equal(await page.evaluate(() => Date.parse(window.testOutgoing.findLast(x =>
    x.type === "set_simulation_time").currentTimeIso)), time);
  assert.deepEqual(errors, []);
  console.log("OK: Tarragona 2026, quatre contactes, hora local, durades, avatars amb corona alta/baixa i parcial sense corona, relleu i salt al Sol.");
} finally {
  await browser.close();
}
