import { build } from "esbuild";
import puppeteer from "puppeteer";
import { existsSync } from "node:fs";

const result = await build({
  entryPoints: ["src/tests/resource_manager_viirs.browser.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  write: false,
});
const executablePath = [
  process.env.CHROME_BIN,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));
if (!executablePath) throw new Error("Cal indicar CHROME_BIN per provar la targeta VIIRS");
const browser = await puppeteer.launch({
  headless: true,
  executablePath,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const passed = await page.evaluate(() => window.viirsCardTestPassed === true);
  if (!passed || errors.length) throw new Error(errors.join("; ") || "La prova de la targeta VIIRS no ha acabat");
  console.log("Targeta VIIRS 2024: llicència, citació, MD5, SHA-256 i importació verificats");
} finally {
  await browser.close();
}
