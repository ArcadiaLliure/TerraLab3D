import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Cal TERRALAB_BROWSER_URL");
const directory = await mkdtemp(join(tmpdir(), "terralab-captures-"));
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  await browser.defaultBrowserContext().setDownloadBehavior({ policy: "allow", downloadPath: directory });
  const page = await browser.newPage();
  await page.setViewport({ width: 1160, height: 800, deviceScaleFactor: 1 });
  await page.goto(url);
  const title = ".shell-topbar-title";
  await page.waitForFunction(selector =>
    document.querySelector(selector)?.naturalWidth > 0, {}, `${title} img`);
  assert.match(await page.title(), /^TerraLab3D(?: · [0-9a-f]+)?$/);
  await page.evaluate(async () => {
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const icon = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    assert(icon?.getAttribute("href") === "/brand/favicon.svg", "Favicon SVG absent");
    assert((await fetch(icon.href)).ok, "No es pot carregar el favicon");
    const manifest = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json();
    assert(manifest.name === "TerraLab3D" && manifest.icons.length === 2, "Manifest incorrecte");
    for (const resource of manifest.icons) {
      const source = await fetch(resource.src);
      const bitmap = await createImageBitmap(await source.blob());
      assert(`${bitmap.width}x${bitmap.height}` === resource.sizes, "Mida d'icona incorrecta");
      bitmap.close();
    }
  });

  await page.focus(title);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector(".brand-about[open] img")?.naturalWidth > 0);
  assert.match(await page.$eval(".brand-about", el => el.innerText), /© 2026 Manel González Pérez/);
  if (process.env.BRAND_EVIDENCE_DIR) {
    await (await page.$(".brand-about")).screenshot({ path: join(process.env.BRAND_EVIDENCE_DIR, "finestra-quant-a.webp") });
  }
  await page.keyboard.press("Escape");
  assert.equal(await page.$(".brand-about[open]"), null);
  assert(await page.$eval(title, el => el === document.activeElement));
  await page.setViewport({ width: 390, height: 800, deviceScaleFactor: 1 });
  await page.click(title);
  assert(await page.$eval(".brand-about[open]", el => {
    const { left, right } = el.getBoundingClientRect();
    return left >= 0 && right <= innerWidth;
  }));
  await page.click(".brand-about button");
  await page.setViewport({ width: 1160, height: 800, deviceScaleFactor: 1 });

  await page.click(".rail-button[aria-label=Eines]");
  const panel = ".tools-capture";
  await page.waitForSelector(panel, { visible: true });
  assert.equal(await page.$eval(`${panel} input`, el => el.checked), false);

  async function capture(name) {
    await page.click(`${panel} button`);
    for (let i = 0; i < 80; i++) {
      try { return await readFile(join(directory, name)); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      await sleep(100);
    }
    throw new Error(`No s’ha descarregat ${name}`);
  }
  const clean = await capture("terralab3d.png");
  await page.click(`${panel} input`);
  const marked = await capture("terralab3d-amb-marca.png");
  assert.deepEqual(clean.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.deepEqual(marked.subarray(16, 24), clean.subarray(16, 24), "La marca no canvia la resolució");
  assert.notDeepEqual(marked, clean, "Les dues opcions han de donar fitxers diferents");
  const brightInMark = async (data) => page.evaluate(async base64 => {
    const src = await fetch(`data:image/png;base64,${base64}`);
    const bitmap = await createImageBitmap(await src.blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const shortest = Math.min(bitmap.width, bitmap.height);
    const pad = Math.max(2, Math.round(shortest * 0.012));
    const width = Math.max(1, Math.round(shortest * 0.17));
    const height = Math.ceil(width * 300 / 420);
    const crop = context.getImageData(bitmap.width - width - 2 * pad, bitmap.height - height - 2 * pad, width, height).data;
    let count = 0;
    for (let i = 0; i < crop.length; i += 4) {
      if (crop[i] > 232 && crop[i + 1] > 232 && crop[i + 2] > 232) count++;
    }
    return count;
  }, data.toString("base64"));
  assert((await brightInMark(marked)) > 40, "El logotip blanc ha de ser visible al PNG");
  assert((await brightInMark(marked)) > (await brightInMark(clean)) + 40, "El PNG sense marca no ha de contenir el logotip");
  console.log("Kit de marca: favicon, manifest, diàleg accessible i dues descàrregues PNG verificades.");
} finally {
  await browser.close();
  await rm(directory, { recursive: true, force: true });
}
