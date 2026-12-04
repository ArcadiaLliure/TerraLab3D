/** Prova d'extrem a extrem amb l'aplicació i els recursos SPICE gestionats en marxa. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
if (!url) throw new Error("Indica TERRALAB_BROWSER_URL (servidor amb SPICE).");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const click = (page, selector, text) => page.evaluate((s, label) => {
  const match = [...document.querySelectorAll(s)].find(element => element.textContent.trim() === label && element.getClientRects().length);
  if (!match) throw new Error(`Control absent: ${label}`);
  match.click();
}, selector, text);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.testOutgoing = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data === "string") window.testOutgoing.push(JSON.parse(data));
      return send.apply(this, [data]);
    };
  });
  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']");
  await page.click(".rail-button[aria-label='Cel']");
  await page.waitForSelector("[role=tab]");
  await page.focus("[role=tab][aria-selected=true]");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.activeElement?.textContent === "Efemèrides");

  async function search(start, end, pair) {
    await page.evaluate(({start, end, pair}) => {
      const shown = [...document.querySelectorAll("[role=tabpanel]")].find(element => !element.hidden);
      const dates = shown.querySelectorAll("input[type=date]");
      dates[0].value = start; dates[1].value = end;
      if (pair) {
        const selectors = shown.querySelectorAll("select");
        selectors[1].value = pair[0]; selectors[2].value = pair[1];
      }
      shown.querySelector("form").requestSubmit();
    }, { start, end, pair });
  }
  await search("2024-04-08", "2024-04-09", ["sun", "moon"]);
  await page.waitForFunction(() => {
    const panel = [...document.querySelectorAll("[role=tabpanel]")].find(element => !element.hidden);
    return panel?.querySelector("article time");
  }, { timeout: 15_000 });
  await click(page, "[role=tabpanel] article button", "Previsualitzar");
  await page.waitForFunction(() => document.querySelector("[role=tabpanel] article img")?.src.startsWith("data:image/png"), { timeout: 15_000 }).catch(async error => {
    console.error(await page.evaluate(() => ({
      text: document.querySelector("[role=tabpanel]:not([hidden])")?.innerText,
      requests: window.testOutgoing.slice(-8),
    })));
    throw error;
  });
  await click(page, "[role=tabpanel] article button", "Reproduir");
  await page.waitForFunction(() => [...document.querySelectorAll("[role=tabpanel] article [role=status]")].some(el => el.textContent.includes("±30 minuts")));
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    const box = await page.$("[role=tabpanel]:not([hidden])");
    await box.screenshot({path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/parella-geometria.webp`});
  }
  const before = await page.evaluate(() => window.testOutgoing.filter(x => x.type === "set_simulation_time").length);
  await click(page, "[role=tabpanel] article button", "Anar a la data");
  const after = await page.evaluate(() => window.testOutgoing.filter(x => x.type === "set_simulation_time"));
  assert.equal(after.length, before + 1);
  assert.match(JSON.stringify(after.at(-1)), /2024-04-08/);

  await click(page, "[role=tab]", "Eclipsis");
  await page.evaluate(() => document.querySelector("[role=tabpanel]:not([hidden]) input[type=checkbox]").checked = false);
  await search("2025-03-01", "2025-03-31");
  await page.waitForFunction(() => document.querySelector("[role=tabpanel]:not([hidden]) article")?.textContent.includes("Eclipsi lunar"), {timeout: 15_000});
  await click(page, "[role=tabpanel] article summary", "Contactes");
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    const box = await page.$("[role=tabpanel]:not([hidden])");
    await box.screenshot({path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/eclipsi-lunar.webp`});
  }
  await click(page, "[role=tab]", "Objectes");
  assert(await page.$("[role=tabpanel]:not([hidden]) input[placeholder^='Cercar objecte']"));
  await page.evaluate(() => {
    window.__setSimulationTime("2025-01-01T00:00:00Z");
    window.__getSelectionController().select({kind:"solar_system", bodyId:"moon"}, "external");
  });
  await page.waitForFunction(() => [...document.querySelectorAll("summary")].some(el => el.textContent === "Properes fites" && el.getClientRects().length));
  await click(page, "summary", "Properes fites");
  await page.waitForFunction(() => [...document.querySelectorAll("details[open] article")].some(el => /Perigeu|Lluna plena|Quart creixent/.test(el.textContent)), {timeout: 15_000});
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    const summary = await page.evaluateHandle(() => [...document.querySelectorAll("summary")].find(el => el.textContent === "Properes fites").parentElement);
    await summary.asElement().screenshot({path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/fites-lluna.webp`});
  }
  assert.deepEqual(errors, []);
  console.log("OK: teclat, cerca de parelles, previsualització, salt temporal, eclipsi lunar i fitxa de la Lluna.");
} finally {
  await browser.close();
}
