import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
assert(url, "Cal TERRALAB_LUNAR_TEST_URL amb l'app i efemèrides SPICE actives.");
const evidence = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  defaultViewport: { width: 1160, height: 760 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error" && /WebGL|shader/i.test(m.text())) errors.push(m.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.lunarTest = {};
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", evt => {
          if (typeof evt.data !== "string") return;
          const p = JSON.parse(evt.data);
          if (p.type === "temporal_scene_state") window.lunarTest[p.authority] = p;
        });
      }
    };
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.lunarTest?.authoritative && window.__terraLab);
  const instant = "2026-12-24T00:00:00.000Z";
  await page.evaluate(utc => {
    const {bridge} = window.__terraLab;
    bridge.sendSetTimePlaying(false);
    bridge.sendSetSimulationTime(utc);
  }, instant);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, instant);
  const profile = await page.evaluate(() => {
    const s = window.lunarTest.authoritative;
    const lunar = s.skyEnvironment.lunarSky;
    if (!lunar) return null;
    const [e,u,n] = lunar.directionENU;
    const altitude = Math.asin(u) * 180/Math.PI;
    const azimuth = (Math.atan2(e,n)*180/Math.PI+360)%360;
    window.__terraLab.cameraRig.animateTo((azimuth+50)%360, 43, 50, 0);
    return { altitude, azimuth, zenithNL: lunar.zenithNanoLamberts, sun: s.skyEnvironment.sunAltitudeDeg };
  });
  assert(profile && profile.altitude > 15 && profile.sun < -18, JSON.stringify(profile));
  await page.locator("button[title='Cel']").click();
  const toggle = page.locator("button[aria-label='Llum lunar del cel']");
  const moonToggle = page.locator("button[aria-label='Lluna']");
  const sunToggle = page.locator("button[aria-label='Sol']");
  const systemToggle = page.locator("button[aria-label='Sistema solar']");
  const lightState = () => page.evaluate(() => {
    const {sceneHost} = window.__terraLab;
    const c = sceneHost.getLightingController();
    return {
      moon: c.moonLight.intensity, moonShadow: c.moonLight.castShadow,
      sun: c.sunLight.intensity, sunShadow: c.sunLight.castShadow,
      diffuse: c.diffuseSkyLight.intensity,
      lunarContrast: !!sceneHost.getStarFieldRenderer().getVisibilityState().lunarContrast,
      moonShown: sceneHost.getSolarSystemRenderer().isSourceShown("moon"),
      sunShown: sceneHost.getSolarSystemRenderer().isSourceShown("sun"),
    };
  });
  const clip = {x: 375, y: 295, width: 320, height: 160};
  async function sample(name) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const base64 = await page.screenshot({clip, encoding: "base64"});
    if (evidence) await writeFile(evidence + "/" + name + ".png", Buffer.from(base64, "base64"));
    return page.evaluate(async png => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i+1];
      return sum / (pixels.length / 4);
    }, base64);
  }
  const initialLight = await lightState();
  assert(initialLight.moon > 0 && initialLight.moonShadow);
  if (!process.env.TERRALAB_AUREOLE_REFERENCE && !process.env.TERRALAB_LUNAR_BASELINE) {
    // Comprovem l'estat per defecte abans de clicar: el control i el render han de coincidir.
    assert.equal(await page.$eval("button[aria-label='Llum lunar del cel']",
      button => button.getAttribute("aria-pressed")), "true");
    assert(initialLight.lunarContrast, "El canal lunar és actiu en obrir l'aplicació.");
    await toggle.click();
    assert(!(await lightState()).lunarContrast);
  }
  const off = await sample("ull-nu-sense-claror-lunar");
  await toggle.click();
  const on = await sample("ull-nu-amb-claror-lunar");
  assert(on > off + 5, "El fons ha de pujar amb el canal lunar: " + JSON.stringify({off, on}));
  const active = await page.evaluate(() => window.__terraLab.sceneHost.getStarFieldRenderer().getVisibilityState().lunarContrast);
  assert(active?.scaleRelative > 0);
  await moonToggle.click();
  const hidden = await lightState();
  assert(!hidden.moonShown && hidden.moon === 0 && !hidden.moonShadow && !hidden.lunarContrast);
  assert(Math.abs(await sample("lluna-oculta") - off) < 1);
  await systemToggle.click();
  await systemToggle.click();
  assert(!(await lightState()).moonShown, "El control mestre preserva el control individual.");
  await moonToggle.click();
  const shown = await lightState();
  assert(shown.moon === initialLight.moon && shown.moonShadow && shown.lunarContrast);
  assert(Math.abs(await sample("lluna-restaurada") - on) < 1);

  // Amb el resplendor lunar desactivat, el terreny ha de seguir rebent la llum directa.
  await toggle.click();
  const skyPose = await page.evaluate(() => {
    const {cameraRig: rig, sceneHost} = window.__terraLab;
    // Mostra el terreny tècnic quan el perfil pla de prova no té DEM per dibuixar.
    const terrain = sceneHost.getWorldRoot().getObjectByName("technical_terrain_mesh");
    if (terrain?.parent) terrain.parent.visible = true;
    const original = rig.pose();
    rig.setPose({...original, altitudeDeg: -47});
    return original;
  });
  const groundLit = await sample("terra-amb-llum-lunar");
  await moonToggle.click();
  const groundDark = await sample("terra-sense-llum-lunar");
  assert(groundLit > groundDark + 2, JSON.stringify({groundLit, groundDark}));
  await moonToggle.click();
  await page.evaluate(pose => window.__terraLab.cameraRig.setPose(pose), skyPose);
  const restored = await sample("ull-nu-claror-desactivada");
  assert(Math.abs(restored - off) < 1, JSON.stringify({off, restored}));

  await toggle.click();
  const scrubInstant = "2026-12-24T01:00:00.000Z";
  await page.evaluate(utc => {
    const {bridge} = window.__terraLab;
    bridge.sendTimelineDragStarted();
    bridge.sendSetSimulationTime(utc);
  }, scrubInstant);
  await page.waitForFunction(utc => {
    const p = window.lunarTest.preview;
    return p && Date.parse(p.simulationTime) === Date.parse(utc) && p.skyEnvironment.lunarSky;
  }, {timeout: 10000}, scrubInstant);
  const sameDirection = await page.evaluate(() => {
    const p = window.lunarTest.preview;
    const moon = p.solarSystem.bodies.find(b => b.id === "moon");
    return p.skyEnvironment.lunarSky.directionENU.every((v, i) => Math.abs(v - moon.directionENU[i]) < 1e-8);
  });
  assert(sameDirection, "El camp lunar i la Lluna han de compartir la posició del paquet temporal.");
  await page.evaluate(utc => window.__terraLab.bridge.sendTimelineDragFinished(utc), scrubInstant);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, scrubInstant);
  // Lluna gairebé plena i baixa, amb el Sol prou avall perquè no hi hagi crepuscle.
  const lowInstant = "2026-12-22T05:04:00.000Z";
  await page.evaluate(utc => window.__terraLab.bridge.sendSetSimulationTime(utc), lowInstant);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, lowInstant);
  const low = await page.evaluate(() => {
    const {solarSystem, skyEnvironment: sky} = window.lunarTest.authoritative;
    const moon = solarSystem.moon ?? solarSystem.bodies.find(body => body.id === "moon");
    window.__terraLab.cameraRig.setPose({
      azimuthDeg: moon.azimuthDeg + 12, altitudeDeg: 18, horizontalFovDeg: 30, rollDeg: 0,
    });
    const depth = sky.lunarOpticalDepthRGB?.[1];
    const skyScale = sky.lunarSky.scaleNanoLamberts;
    const contrastScale = window.__terraLab.sceneHost.getStarFieldRenderer().getVisibilityState().lunarContrast?.scaleRelative;
    const ksAirMass = 1 / Math.sqrt(.04 + .96 * sky.lunarSky.directionENU[1] ** 2);
    const topFlux = 1e6 * 10 ** (-.4 * (moon.apparentMagnitude + 16.57));
    const expected = topFlux * 10 ** (-.4 * sky.visibility.extinctionCoefficient * ksAirMass);
    const X = 1 / (Math.sin(moon.altitudeDeg * Math.PI / 180) + .50572 * Math.pow(moon.altitudeDeg + 6.07995, -1.6364));
    return { altitude: moon.altitudeDeg, moonMag: moon.apparentMagnitude, sun: sky.sunAltitudeDeg,
      depth, skyScale, hybrid: topFlux * Math.exp(-depth * X), expected, contrastScale };
  });
  assert(low.altitude > 4 && low.altitude < 5 && low.sun < -18 && low.contrastScale > 0, JSON.stringify(low));
  if (process.env.TERRALAB_LUNAR_BASELINE) {
    assert(Math.abs(low.skyScale / low.hybrid - 1) < 1e-6, JSON.stringify(low));
  } else {
    assert(Math.abs(low.skyScale / low.expected - 1) < 1e-6, JSON.stringify(low));
    assert(low.skyScale > 4 * low.hybrid, JSON.stringify(low));
  }
  const lowOn = await sample("lluna-baixa-amb-claror");
  await toggle.click();
  const lowOff = await sample("lluna-baixa-sense-claror");
  assert(lowOn > lowOff + 2, JSON.stringify({low, lowOn, lowOff}));
  const daytime = "2026-12-24T11:00:00.000Z";
  await page.evaluate(utc => window.__terraLab.bridge.sendSetSimulationTime(utc), daytime);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, daytime);
  await page.evaluate(() => {
    const {solarSystem} = window.lunarTest.authoritative;
    window.__terraLab.cameraRig.setPose({
      azimuthDeg: solarSystem.sun.azimuthDeg, altitudeDeg: solarSystem.sun.altitudeDeg + 8,
      horizontalFovDeg: 60, rollDeg: 0,
    });
  });
  const sunShown = await lightState();
  const sunOn = await sample("dia-amb-resplendor-solar");
  await sunToggle.click();
  const sunHidden = await lightState();
  const sunOff = await sample("dia-sense-resplendor-solar");
  assert(sunShown.sun > 0 && sunShown.sunShadow && !sunHidden.sunShown);
  assert(sunHidden.sun === 0 && !sunHidden.sunShadow && sunHidden.diffuse === sunShown.diffuse);
  assert(sunOn > sunOff + 10 && sunOff > 25, JSON.stringify({sunOn, sunOff}));
  await sunToggle.click();
  assert((await lightState()).sun === sunShown.sun);
  // Escena del 21 de novembre: mateixa finestra, camp i direcció abans/després.
  const originalIssue = "2026-11-21T02:08:35.000Z";
  await page.evaluate(utc => window.__terraLab.bridge.sendSetSimulationTime(utc), originalIssue);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc),
    {}, originalIssue);
  await toggle.click();
  const issueMoon = await page.evaluate(() => {
    const moon = window.lunarTest.authoritative.solarSystem.moon;
    return { altitude: moon.altitudeDeg, azimuth: moon.azimuthDeg };
  });
  assert(Math.abs(issueMoon.altitude - 8.73) < .1, JSON.stringify(issueMoon));
  const issue = {};
  for (const [label, offset] of [["captura", null], ["45-graus", 45], ["90-graus", 90]]) {
    const altitude = 16.3;
    const rad = Math.PI / 180;
    const azimuth = offset === null ? 271.7 : issueMoon.azimuth + Math.acos(
      (Math.cos(offset * rad) - Math.sin(altitude * rad) * Math.sin(issueMoon.altitude * rad)) /
      (Math.cos(altitude * rad) * Math.cos(issueMoon.altitude * rad)),
    ) / rad;
    await page.evaluate(pose => window.__terraLab.cameraRig.setPose(pose), {
      altitudeDeg: altitude, azimuthDeg: azimuth, horizontalFovDeg: 82, rollDeg: 0,
    });
    issue[label] = await sample("novembre-" + label);
  }
  await toggle.click();
  issue.withoutMoon = await sample("novembre-sense-claror");
  assert(issue.captura > issue["45-graus"] && issue["45-graus"] > issue["90-graus"],
    JSON.stringify(issue));
  // Mateixa altura de la línia de visió: varia només la distància angular al disc.
  await page.evaluate(utc => window.__terraLab.bridge.sendSetSimulationTime(utc), instant);
  await page.waitForFunction(utc => Date.parse(window.lunarTest.authoritative.simulationTime) === Date.parse(utc), {}, instant);
  await toggle.click();
  const aureole = {};
  for (const offset of [2, 5, 15, 25]) {
    const rad = Math.PI / 180;
    const elevation = profile.altitude * rad;
    const azimuth = profile.azimuth + Math.acos(
      (Math.cos(offset * rad) - Math.sin(elevation) ** 2) / Math.cos(elevation) ** 2,
    ) / rad;
    await page.evaluate(pose => window.__terraLab.cameraRig.setPose(pose), {
      altitudeDeg: profile.altitude, azimuthDeg: azimuth, horizontalFovDeg: 8, rollDeg: 0,
    });
    aureole[offset] = await sample("aureola-" + offset + "-graus");
  }
  await toggle.click();
  aureole.withoutMoon = await sample("aureola-desactivada");
  if (!process.env.TERRALAB_AUREOLE_REFERENCE) {
    assert(aureole[2] > aureole[5] + 8 && aureole[5] > aureole[15] + 5, JSON.stringify(aureole));
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({profile, off, on, restored, sameDirection, groundLit, groundDark, low, lowOn, lowOff, sunOn, sunOff, issueMoon, issue, aureole}));
} finally {
  await browser.close();
}
