/** Prova d'extrem a extrem de la descoberta amb OpenNGC i SPICE gestionats. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
if (!url) throw new Error("Indica TERRALAB_BROWSER_URL (servidor amb OpenNGC i SPICE).");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const dialog = "dialog[data-sky-directory]";
const panel = `${dialog} [role=tabpanel]:not([hidden])`;
const click = (page, selector, text) => page.evaluate((s, label) => {
  const match = [...document.querySelectorAll(s)].find(element => element.textContent.trim() === label && element.getClientRects().length);
  if (!match) throw new Error(`Control absent: ${label}`);
  match.focus();
  match.click();
}, selector, text);
const shot = async (page, file) => {
  if (!process.env.EPHEMERIS_SCREENSHOT_DIR) return;
  const target = await page.$(dialog);
  await target.screenshot({path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/${file}.webp`});
};
const counts = (page, key) => page.$$eval(`[data-panel="${key}"] article`, rows => rows.length);

const timeRequests = page => page.evaluate(() => window.testOutgoing.filter(x => x.type === "set_simulation_time"));
const centered = (page, bodyId) => page.waitForFunction(body => {
  const target = window.__getSelectionController().getState().selectedTarget;
  return target?.kind === "solar_system" && target.bodyId === body;
}, {timeout: 20_000}, bodyId);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.testOutgoing = [];
    const send = WebSocket.prototype.send;
    window.testConnected = () => window.testSocket?.readyState === WebSocket.OPEN;
    WebSocket.prototype.send = function (data) {
      window.testSocket = this;
      if (typeof data === "string") window.testOutgoing.push(JSON.parse(data));
      return send.apply(this, [data]);
    };
  });
  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']");
  await page.waitForFunction(() => window.testConnected());
  await page.evaluate(() => window.__setSimulationTime("2026-08-12T18:00:00Z"));
  await page.click(".rail-button[aria-label='Cel']");
  await page.click("[data-panel=tonight] summary");

  const overview = await page.evaluate(() => [...document.querySelectorAll('[data-panel="tonight"],[data-panel="ephemerides"],[data-panel="eclipses"]')]
    .map(el => el.querySelectorAll("input,select,form").length));
  assert.deepEqual(overview, [0, 0, 0]);
  await page.waitForFunction(() => document.querySelectorAll("[data-panel=tonight] [data-tonight-card]").length === 5, {timeout: 55_000});
  assert.equal(await page.$eval("[data-panel=tonight]", el => el.textContent.includes("Centra-hi la vista")), false);
  await page.click("[data-panel=tonight] [data-tonight-card]");
  await page.waitForFunction(() => window.__getSelectionController().getState().selectedTarget != null);

  await page.click("[data-panel=tonight] button[aria-label^='Més']");
  await page.waitForSelector(`${dialog}[open] [data-tonight-directory] input[type=search]`);
  assert.equal(await page.$$eval(dialog, nodes => nodes.length), 1);
  const search = `${panel} input[type=search]`;
  await page.type(search, "ng");
  await page.waitForFunction(selector =>
    [...document.querySelectorAll(selector)].some(card => /NGC\s?\d/i.test(card.textContent)), {},
    `${panel} [data-tonight-card]`);
  // El patró comença a mitja paraula: Ring Nebula.
  await page.locator(search).fill("iNg Nebula");
  await page.waitForFunction(selector =>
    [...document.querySelectorAll(selector)].some(card => /Ring Nebula/i.test(card.textContent)), {},
    `${panel} [data-tonight-card]`).catch(async error => {
      console.error(await page.$eval(panel, node => ({text: node.innerText.slice(0, 1000), query: node.querySelector("input").value})));
      throw error;
    });
  await shot(page, "cerca-ring-nebula");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("dialog[data-sky-directory]").open);
  assert.match(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), /^Més objectes/);

  for (const key of ["ephemerides", "eclipses"]) {
    const overview = `[data-panel="${key}"]`;
    assert.equal(await page.$eval(overview, el => el.open), false);
    await page.waitForSelector(`${overview} button[aria-label^="Més"]`, {hidden:true});
    await page.click(`${overview} summary`);
    await page.waitForSelector(`${overview} article [data-event-action]`, {timeout: 55_000, visible:true});
    assert.equal(await page.$eval(overview, el => el.className), "sky-overview");
    await page.click(`${overview} summary`);
    await page.waitForSelector(`${overview} article [data-event-action]`, {hidden:true});
    await page.click(`${overview} summary`);
  }
  await page.waitForFunction(() => document.querySelectorAll("[data-panel=ephemerides] article").length === 5, {timeout: 55_000});
  assert.equal(await counts(page, "ephemerides"), 5);
  assert((await counts(page, "eclipses")) <= 5);
  assert(await page.evaluate(() => window.testOutgoing.some(x => x.type === "query_ephemeris_events" && x.mode === "discover" && !x.bodyA && !x.bodyB)));
  const compact = await page.$$eval("[data-panel=ephemerides] article time", items => items.map(item => Date.parse(item.dateTime)));
  assert.deepEqual(compact, [...compact].sort((a,b) => a-b));
  assert(await page.$$eval("[data-panel=ephemerides] article", items =>
    items.every(item => /Visible · horitzó astronòmic/.test(item.textContent))));

  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(`${panel} article time`, {timeout: 55_000});
  assert.equal(await page.$eval(`${dialog} [role=tab][aria-selected=true]`, el => el.textContent), "Efemèrides");
  assert(await page.$(`${panel} input[type=search]`));
  assert.equal(await page.$$eval(`${panel} select`, items => items.length), 1);
  assert(await page.$$eval(`${panel} article`, items =>
    items.every(item => /Visible · horitzó astronòmic/.test(item.textContent))));

  if (await page.$(`${panel} button:not([hidden])`)) await shot(page, "efemerides-automatiques");
  const firstEvent = `${panel} article:first-child`;
  const eventTime = await page.$eval(`${firstEvent} time`, el => Date.parse(el.dateTime));
  const beforeDiscovery = (await timeRequests(page)).length;
  await page.click(`${firstEvent} [data-event-action] strong`);
  await page.waitForSelector(`${dialog}[open]`, {hidden:true});
  await page.waitForFunction(() => window.__getSelectionController().getState().selectedTarget?.kind === "solar_system",
    {timeout: 20_000});
  const discoveryRequests = await timeRequests(page);
  assert.equal(discoveryRequests.length, beforeDiscovery + 1);
  assert.equal(Date.parse(discoveryRequests.at(-1).currentTimeIso), eventTime);
  assert(await page.evaluate(() => window.testOutgoing.at(
    window.testOutgoing.findLastIndex(msg => msg.type === "set_simulation_time") - 1
  )?.type === "set_time_playing"));


  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(`${dialog}[open]`);
  const focus = await page.$(`${dialog} [role=tab][aria-selected=true]`);
  await focus.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.activeElement?.textContent === "Eclipsis");
  await page.waitForSelector(`${panel} article time`, {timeout: 30_000});
  assert.equal(await page.$eval(`${panel} input[type=checkbox]`, el => el.checked), true);
  // Una cerca avançada mundial retorna un eclipsi total encara que el lloc
  // observat no en vegi totes les fases.
  await page.evaluate(selector => {
    const form = document.querySelector(selector);
    const dates = form.querySelectorAll("input[type=date]");
    dates[0].value = "2024-04-08"; dates[1].value = "2024-04-08";
    form.querySelectorAll("select")[0].value = "solar";
    form.querySelectorAll("select")[1].value = "total";
    form.querySelector("input[type=checkbox]").checked = false;
    form.requestSubmit();
  }, `${panel} form`);
  await page.waitForFunction(selector => document.querySelector(selector)?.dateTime.startsWith("2024-04-08"), {}, `${panel} article time`);
  await shot(page, "eclipsi-mundial");
  const before = (await timeRequests(page)).length;
  assert.equal(await page.$eval(`${panel} article`, el => el.textContent.includes("Anar a la data")), false);
  // No es navega a una predicció que només és mundial. El salt a un
  // eclipsi solar local es comprova també a local_eclipses.browser.mjs.
  await page.keyboard.press("Escape");
  await page.waitForSelector(`${dialog}[open]`, {hidden:true});

  const lunarCard = "[data-panel=eclipses] article[data-event-kind=eclipse-lunar]";
  await page.waitForSelector(`${lunarCard} [data-event-action]`, {timeout: 55_000, visible:true});
  const lunarDate = (await page.$eval(`${lunarCard} time`, el => el.dateTime)).slice(0, 10);
  await page.focus(`${lunarCard} [data-event-action]`);
  await page.keyboard.press("Enter");
  await centered(page, "moon");
  const sent = await timeRequests(page);
  assert.equal(sent.length, before + 1);
  assert(sent.at(-1).currentTimeIso.startsWith(lunarDate));

  await page.evaluate(() => {
    window.__setSimulationTime("2025-01-01T00:00:00Z");
    window.__getSelectionController().select({kind:"solar_system", bodyId:"moon"}, "external");
  });
  await page.waitForFunction(() => [...document.querySelectorAll("summary")].some(el => el.textContent === "Properes fites" && el.getClientRects().length));
  await click(page, "summary", "Properes fites");
  await page.waitForFunction(() => [...document.querySelectorAll("details[open] article")].some(el => /Perigeu|Lluna plena|Quart creixent/.test(el.textContent)), {timeout: 30_000});
  assert.deepEqual(errors, []);
  console.log("OK: cinc targetes, cerca parcial activa, clic de targeta, finestra única, panells plegables i salt temporal amb focus a la Lluna.");
} finally {
  await browser.close();
}
