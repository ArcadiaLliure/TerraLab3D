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

  await page.waitForFunction(() => document.querySelectorAll("[data-panel=ephemerides] article").length === 5, {timeout: 55_000});
  assert.equal(await counts(page, "ephemerides"), 5);
  assert.equal(await counts(page, "eclipses"), 5);
  assert(await page.evaluate(() => window.testOutgoing.some(x => x.type === "query_ephemeris_events" && x.mode === "discover" && !x.bodyA && !x.bodyB)));
  const compact = await page.$$eval("[data-panel=ephemerides] article time", items => items.map(item => Date.parse(item.dateTime)));
  assert.deepEqual(compact, [...compact].sort((a,b) => a-b));

  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(`${panel} article time`, {timeout: 55_000});
  assert.equal(await page.$eval(`${dialog} [role=tab][aria-selected=true]`, el => el.textContent), "Efemèrides");
  assert(await page.$(`${panel} input[type=search]`));
  assert.equal(await page.$$eval(`${panel} select`, items => items.length), 1);
  if (await page.$(`${panel} button:not([hidden])`)) await shot(page, "efemerides-automatiques");
  const focus = await page.$(`${dialog} [role=tab][aria-selected=true]`);
  await focus.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.activeElement?.textContent === "Eclipsis");
  await page.waitForSelector(`${panel} article time`, {timeout: 30_000});
  assert(await page.$(`${panel} input[type=checkbox]`));
  // Una cerca avançada mundial retorna un eclipsi total encara que el lloc
  // observat no en vegi totes les fases.
  await page.evaluate(selector => {
    const form = document.querySelector(selector);
    const dates = form.querySelectorAll("input[type=date]");
    dates[0].value = "2024-04-08"; dates[1].value = "2024-04-08";
    form.querySelectorAll("select")[0].value = "solar";
    form.querySelectorAll("select")[1].value = "total";
    form.requestSubmit();
  }, `${panel} form`);
  await page.waitForFunction(selector => document.querySelector(selector)?.dateTime.startsWith("2024-04-08"), {}, `${panel} article time`);
  await shot(page, "eclipsi-mundial");
  const before = await page.evaluate(() => window.testOutgoing.filter(x => x.type === "set_simulation_time").length);
  await click(page, `${panel} article button`, "Anar a la data");
  assert.equal(await page.evaluate(() => window.testOutgoing.filter(x => x.type === "set_simulation_time").length), before + 1);
  await page.waitForFunction(() => !document.querySelector("dialog[data-sky-directory]").open);

  await page.evaluate(() => {
    window.__setSimulationTime("2025-01-01T00:00:00Z");
    window.__getSelectionController().select({kind:"solar_system", bodyId:"moon"}, "external");
  });
  await page.waitForFunction(() => [...document.querySelectorAll("summary")].some(el => el.textContent === "Properes fites" && el.getClientRects().length));
  await click(page, "summary", "Properes fites");
  await page.waitForFunction(() => [...document.querySelectorAll("details[open] article")].some(el => /Perigeu|Lluna plena|Quart creixent/.test(el.textContent)), {timeout: 30_000});
  assert.deepEqual(errors, []);
  console.log("OK: cinc targetes, cerca parcial activa, clic de targeta, finestra única, efemèrides automàtiques i cens/filtres mundials.");
} finally {
  await browser.close();
}
