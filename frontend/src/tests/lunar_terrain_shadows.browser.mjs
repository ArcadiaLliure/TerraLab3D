import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const output = process.env.TERRALAB_MOON_TERRAIN_EVIDENCE_DIR;
const realGrid = process.env.TERRALAB_MOON_TERRAIN_GRID;
const executablePath = [process.env.CHROME_BIN, "/usr/bin/chromium"].find((path) => path && existsSync(path));
if (output) await mkdir(output, { recursive: true });
const built = await build({
  entryPoints: [fileURLToPath(new URL("./lunar_terrain_scene.fixture.ts", import.meta.url))],
  write: false, bundle: true, format: "iife",
});
const browser = await puppeteer.launch({
  executablePath, headless: true,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
  defaultViewport: { width: 620, height: 480 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  async function check(grid, prefix, azimuth = 90, altitude = 30) {
    await page.goto("about:blank");
    await page.addScriptTag({ content: built.outputFiles[0].text });
    await page.evaluate((args) => {
      window.scene = window.lunarTerrainFixture.create(...args);
    }, [grid, azimuth, altitude]);
    const results = [];
    for (const mode of ["no-moon", "receives-only", "casts-and-receives"]) {
      results.push(await page.evaluate((selected) => window.scene.render(selected), mode));
      if (output) await page.screenshot({ path: join(output, `${prefix}-${mode}.webp`), type: "webp" });
    }
    const [dark, received, projected] = results;
    assert.equal(projected.activeShadowTile, true);
    assert.equal(projected.distantCasts, false);
    const lit = projected.image.reduce((count, sample, index) => count + (sample - dark.image[index] >= (grid ? 3 : 5)), 0);
    const shadowed = projected.image.reduce((count, sample, index) => count + (received.image[index] - sample >= (grid ? 3 : 5)), 0);
    assert(lit > 500, "La Lluna ha d’il·luminar bona part del DEM");
    assert(shadowed > 500, "El DEM ha de projectar ombres visibles");
    if (grid === null) {
      assert(received.valley - dark.valley >= 2 && received.slope - dark.slope >= 2);
      assert(projected.valley < received.valley - 2, "L’ombra de la carena ha d’arribar a la vall");
      assert(Math.abs(projected.slope - received.slope) <= 1, "La cara exposada manté la llum");
    }
    const { image: _d, ...darkValues } = dark;
    const { image: _r, ...receivedValues } = received;
    const { image: _p, ...projectedValues } = projected;
    return { dark: darkValues, received: receivedValues, projected: projectedValues, lit, shadowed, azimuth, altitude };
  }
  const synthetic = await check(null, "carena-controlada");
  let actual = null;
  if (realGrid) {
    const grid = JSON.parse(await readFile(realGrid, "utf8"));
    actual = await check(grid, "dem-priorat", grid.azimuth, grid.altitude);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ synthetic, actual }));
} finally {
  await browser.close();
}
