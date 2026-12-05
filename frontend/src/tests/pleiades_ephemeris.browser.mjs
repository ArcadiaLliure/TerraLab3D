/** Cerca real de M45 sobre SPICE i OpenNGC gestionats, sense injectar respostes. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Indica TERRALAB_BROWSER_URL.");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const timeout = { timeout: 55_000 };
const directory = "dialog[data-sky-directory][open] [role=tabpanel]:not([hidden])";
const actor = `${directory} input[type=search]`;
const cards = `${directory} [data-event-action]`;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']", timeout);
  await page.waitForFunction(() => typeof window.__setSimulationTime === "function", timeout);
  await page.evaluate(() => window.__setSimulationTime("2026-11-20T00:00:00Z"));
  await page.click(".rail-button[aria-label='Cel']");
  await page.click("[data-panel=ephemerides] summary");
  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(actor, timeout);

  const search = async (term, expected) => {
    await page.locator(actor).fill(term);
    await page.waitForFunction((selector, name) =>
      [...document.querySelectorAll(selector)].some(card => card.textContent.includes(name)),
    timeout, cards, expected);
  };
  await search("NGC 1432", "Maia");
  assert(await page.$$eval(cards, rows => rows.every(card => !card.textContent.includes("M45"))));
  await search("M45", "Pleiades");
  await search("Plèiades", "Pleiades");
  if (process.env.PLEIADES_SCREENSHOT_DIR) {
    await (await page.$("dialog[data-sky-directory][open]"))
      .screenshot({path: `${process.env.PLEIADES_SCREENSHOT_DIR}/cerca-pleiades.webp`});
  }

  const card = await page.evaluateHandle(selector => [...document.querySelectorAll(selector)]
    .find(el => /Lluna.*Pleiades/.test(el.textContent)), cards);
  assert(card.asElement(), "Cal una aproximació Lluna–M45.");
  await card.asElement().click();
  await page.waitForFunction(() => {
    const labels = [...document.querySelectorAll(".celestial-selection-label")]
      .filter(el => el.getClientRects().length)
      .map(el => el.textContent);
    return labels.includes("Lluna") && labels.some(label => label.includes("Pleiades"));
  }, timeout);
  assert.deepEqual(errors, []);
  console.log("OK: M45 i Plèiades, Maia separada, i seguiment conjunt dels dos objectes.");
} finally {
  await browser.close();
}
