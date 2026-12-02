import assert from "node:assert/strict";
import { constants, existsSync } from "node:fs";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_NAV_TEST_URL;
const output = process.env.TERRALAB_NAV_EVIDENCE_DIR;
assert(url);
const browser = await puppeteer.launch({
  executablePath: [process.env.CHROME_BIN, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium"]
    .find(path => path && existsSync(path)),
  args: ["--enable-unsafe-swiftshader"], headless: true,
  defaultViewport: { width: 1280, height: 760 },
});
try {
  if (output) await mkdir(output, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /shader|invalid terrain/i.test(message.text())) errors.push(message.text());
  });
  await page.evaluateOnNewDocument(() => {
    const Native = window.WebSocket;
    window.sceneTest = {};
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.sceneTest.ws = this;
        this.addEventListener("message", event => {
          if (typeof event.data !== "string") return;
          const packet = JSON.parse(event.data);
          if (packet.type === "temporal_scene_state" && packet.authority === "authoritative") {
            window.sceneTest.state = packet;
            window.sceneTest.sky = packet.skyEnvironment;
          }
          if (packet.type === "sky_environment_snapshot") window.sceneTest.sky = packet;
          if (packet.type === "observer_location_changed") window.sceneTest.location = packet;
          if (packet.type === "celestial_frame_transform") window.sceneTest.matrix = packet.matrix3x3;
          if (packet.type === "star_catalog_status") window.sceneTest.catalog = packet;
          if (packet.type === "download_job_snapshot") window.sceneTest.job = packet;
          if (packet.type === "astronomical_search_result") window.sceneTest.search = packet;
        });
      }
    };
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const wait = (fn, ...args) => page.waitForFunction(fn, { timeout: 90_000 }, ...args);
  const send = message => page.evaluate(message => window.sceneTest.ws.send(JSON.stringify(message)), message);
  if (process.env.TERRALAB_EXPECT_REVISION) {
    assert.equal(await page.title(), `TerraLab3D · ${process.env.TERRALAB_EXPECT_REVISION}`);
  }

  if (process.env.TERRALAB_VERIFY_GAIA_INSTALL === "1") {
    await wait(() => window.sceneTest.catalog);
    if (await page.evaluate(() => window.sceneTest.catalog.availableCatalogs?.simbad)) {
      await send({ type: "set_star_catalog_mode", mode: "simbad" });
      await wait(() => window.sceneTest.catalog?.catalogMode === "simbad");
    }
    const localGaia = process.env.TERRALAB_TEST_CACHED_GAIA;
    if (localGaia) {
      await wait(() => window.sceneTest.catalog?.effectiveSource === "simbad");
      await page.locator("button::-p-text(Gestionar capes)").click();
      await page.locator("button::-p-text(Espai Profund)").click();
      // El gestor podrà adoptar la tesel·la verificada sense consultar TAP.
      const dest = join(process.env.TERRALAB_DATA_ROOT,"data","sky","gaia");
      const manifest = JSON.parse(await readFile(join(localGaia,"tile_manifest.json"),"utf8"));
      const tile = manifest.general_tile.file;
      assert.equal(tile,basename(tile));
      await mkdir(dest,{recursive:true});
      for (const file of [tile,"tile_manifest.json"]) {
        await copyFile(join(localGaia,file),join(dest,file),constants.COPYFILE_EXCL);
      }
    } else {
      await wait(() => window.__terraLab && !window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general"));
      await send({ type: "astronomical_search_request", requestId: "abans-iau", generation: 1, query: "Caph" });
      await wait(() => window.sceneTest.search?.requestId === "abans-iau");
      assert(!await page.evaluate(() => window.sceneTest.search.results.some(result => result.displayName === "Caph")));
      await page.locator("button::-p-text(Gestionar capes)").click();
      await page.locator("button::-p-text(Espai Profund)").click();
      await page.locator('[data-resource-id="sky.stars.iau_csn"] button::-p-text(Descàrrega automàtica)').click();
      await wait(() => window.sceneTest.job?.resourceId === "sky.stars.iau_csn" && window.sceneTest.job?.state === "READY");
      await send({ type: "astronomical_search_request", requestId: "despres-iau", generation: 2, query: "Caph" });
      await wait(() => window.sceneTest.search?.requestId === "despres-iau"
        && window.sceneTest.search.results.some(result => result.displayName === "Caph"
          && result.resourceId === "sky.stars.iau_csn" && result.coordinateSnapshot));
      await page.locator('[data-resource-id="sky.stars.simbad"] button::-p-text(Descarrega per lots)').click();
      await wait(() => window.sceneTest.catalog?.effectiveSource === "simbad");
    }
    const video = output ? await page.screencast({path:join(output,"canvi-de-font.webm")}) : null;
    const original = await page.evaluate(() => {
      const entry=window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general");
      window.sceneTest.disposed = false;
      entry.geometry.addEventListener("dispose",()=>window.sceneTest.disposed=true);
      return entry.version;
    });
    await page.locator('[data-resource-id="sky.stars.full"] button::-p-text(Descàrrega automàtica)').click();
    await wait(() => window.sceneTest.job?.resourceId === "sky.stars.full" && window.sceneTest.job?.state === "READY");
    assert(await page.evaluate(version => !window.sceneTest.disposed &&
      window.sceneTest.catalog?.effectiveSource === "simbad" &&
      window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general").version === version, original));
    await video?.stop();
    if (output) await page.screenshot({ path: join(output, localGaia ? "gestor-gaia-local.png" : "gestor-iau-csn.png") });
    await page.locator('button[aria-label="Tanca el gestor de recursos"]').click();
    assert(await page.evaluate(() => !window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:fallback")));
    console.log("Gaia instal·lat: el camp continua exclusivament SIMBAD amb la mateixa geometria.");
  } else {
    await wait(() => window.sceneTest.state && ["simbad", "gaia", "simbad+gaia"].includes(window.sceneTest.catalog?.effectiveSource));
    assert.equal(await page.evaluate(() => window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:fallback") !== undefined), false);
    const night = process.env.TERRALAB_NAV_NIGHT ?? "2024-12-01T23:00:00.000Z";
    const objectName = process.env.TERRALAB_NAV_OBJECT ?? "M31";
    const day = "2024-12-01T12:00:00.000Z";
    await send({ type: "set_time_playing", enabled: false });
    await send({ type: "set_horizon_settings", enabled: true, rangeMode: "manual", visibleRadiusKm: 25, angularStepDeg: 1 });
    await send({ type: "set_observer_location", lat: 41.21746, lon: 0.8182 });
    await send({ type: "set_simulation_time", currentTimeIso: night });
    await send({ type: "set_light_pollution_enabled", enabled: true });
    await send({ type: "set_light_pollution_mode", mode: "automatic" });
    await wait(() => window.sceneTest.sky?.bortleClass === 4
      && window.__terraLab.sceneHost.getDemTerrainLayerRenderer().metrics().activeMeshCount > 0
      && window.__terraLab.sceneHost.getHorizonOcclusionState().hasDemBackedProfile);
    await wait(night => Date.parse(window.sceneTest.state?.simulationTime) === Date.parse(night)
      && window.sceneTest.state.solarSystem.planets.some(planet => planet.altitudeDeg > 15 && planet.apparentMagnitude < 2), night);
    const planet = await page.evaluate(() => {
      const { sceneHost, cameraRig } = window.__terraLab;
      const planet = window.sceneTest.state.solarSystem.planets.find(p => p.altitudeDeg > 15 && p.apparentMagnitude < 2);
      cameraRig.setPose({ azimuthDeg: planet.azimuthDeg, altitudeDeg: planet.altitudeDeg, horizontalFovDeg: 45, rollDeg: 0 });
      return { id: planet.id, visible: sceneHost.getSolarSystemRenderer().getBodyObject(planet.id)?.visible };
    });
    assert(planet.visible, `El planeta ${planet.id} és dins el camp i per sobre del relleu`);
    await wait(name => window.__terraLab.sceneHost.getDeepSkyRenderer().metadata?.objectLabels
      ?.some(label => label.split(" · ").includes(name)), objectName);
    await wait(() => {
      const star = window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general");
      const actual = star.material.uniforms.u_equatorialToENUMatrix.value.elements;
      const matrix = window.sceneTest.matrix;
      return matrix && [0, 3, 6, 1, 4, 7, 2, 5, 8].every((row, index) => Math.abs(matrix[row] - actual[index]) < 1e-7);
    });
    const target = await page.evaluate(name => {
      const { sceneHost, cameraRig } = window.__terraLab;
      const dso = sceneHost.getDeepSkyRenderer();
      const i = dso.metadata.objectLabels.findIndex(label => label.split(" · ").includes(name));
      const direction = new Float32Array(dso.payloadBuffer, dso.metadata.bufferLayout.equatorialDirections.offset + 12 * i, 3);
      const stars = sceneHost.getStarFieldRenderer().getResource("stars:general");
      const frame = stars.material.uniforms.u_equatorialToENUMatrix.value.elements;
      const [x, y, z] = Array.from({ length: 3 }, (_, axis) =>
        direction[0] * frame[axis] + direction[1] * frame[axis + 3] + direction[2] * frame[axis + 6]);
      cameraRig.setPose({ azimuthDeg: (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360,
        altitudeDeg: Math.asin(y) * 180 / Math.PI, horizontalFovDeg: 45, rollDeg: 0 });
      const rect = sceneHost.renderer.domElement.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, objectName);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.mouse.click(target.x, target.y);
    await wait(name => document.querySelector(".celestial-selection-label")?.textContent?.includes(name), objectName);
    if (output) await page.screenshot({ path: join(output, `seleccio-${objectName.toLowerCase()}.png`) });
    await page.evaluate(() => document.querySelector("#loc-hud-btn-clear")?.click());
    await wait(() => !document.querySelector(".celestial-selection-label")?.textContent?.trim());
    const groundHorizon = await page.evaluate(() => {
      const h = window.__terraLab.sceneHost.getHorizonOcclusionState();
      return { version: h.active.metadata.version, elevation: h.horizonElevationAtAzimuth(43) };
    });
    await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(1000, 1000, 6100, 43, -6));
    await send({ type: "timeline_drag_started" });
    await send({ type: "set_simulation_time", currentTimeIso: day });
    await send({ type: "timeline_drag_finished" });
    await wait((version, day) => {
      const state = window.sceneTest.state;
      const scene = window.__terraLab.sceneHost;
      const terrain = scene.getDemTerrainLayerRenderer();
      return Date.parse(state?.simulationTime) === Date.parse(day) && state.lightingEnvironment.sun.enabled
        && scene.getHorizonOcclusionState().active.metadata.version > version
        && scene.getHorizonOcclusionState().hasDemBackedProfile
        && terrain.getNavigationMesh() !== null
        && terrain.getWideTerrainRadiusM() > 0
        && terrain.getResidentTiles().some(({ mesh }) => mesh.visible);
    }, groundHorizon.version, day);
    const flightHorizon = await page.evaluate(() => window.__terraLab.sceneHost.getHorizonOcclusionState().horizonElevationAtAzimuth(43));
    assert(groundHorizon.elevation - flightHorizon > 0.5, `Perfil DEM ${groundHorizon.elevation}° → ${flightHorizon}°`);
    const pixels = await page.evaluate(() => {
      const { cameraRig, sceneHost } = window.__terraLab;
      cameraRig.setPose({ azimuthDeg: 43, altitudeDeg: -31, horizontalFovDeg: 45, rollDeg: 0 });
      const gl = sceneHost.renderer.getContext();
      sceneHost.renderFrame();
      const pixel = new Uint8Array(4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth * .55), Math.floor(gl.drawingBufferHeight * .25), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    });
    assert(Math.max(...pixels.slice(0, 3)) > 35 && pixels[2] - pixels[0] < 30,
      `El relleu diürn ha de tenir il·luminació i color de terreny: ${pixels}`);
    if (output) {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.screenshot({ path: join(output, "vol-diurn-dem.png") });
    }

    // Desplaçament AEQD des de Torroja fins a l'estació XOCL de Lleida.
    await page.evaluate(() => window.__terraLab.cameraRig.setFlightPose(-16875.44485, 44257.90281, 6100));
    await wait(() => window.sceneTest.sky?.bortleClass === 7 && window.sceneTest.sky?.sqmZenith < 19
      && Math.abs(window.sceneTest.location?.lat - 41.61578) < 0.001);
    const locationDrawer = await page.$(".drawer-page-location");
    if (!await locationDrawer.isVisible()) await page.locator('button[aria-label="Ubicació"]').click();
    await page.locator(".drawer-page-location input[placeholder='-90 a 90']").fill("41.61578");
    await page.locator(".drawer-page-location input[placeholder='-180 a 180']").fill("0.62363");
    await page.locator(".drawer-page-location button::-p-text(Reubicar)").click();
    await wait(() => window.sceneTest.location?.navigation === false && window.sceneTest.location.lat === 41.61578);
    await page.locator('button[aria-label="Cel"]').click();
    const lightMode = ".drawer-page-sky select:has(option[value='automatic']):has(option[value='bortle'])";
    await page.select(lightMode, "bortle");
    await wait(() => window.sceneTest.sky?.lightPollutionMode === "bortle");
    await page.select(lightMode, "automatic");
    await wait(() => {
      const { positionEastM, positionNorthM } = window.__terraLab.cameraRig.getNavigationPose();
      return positionEastM === 0 && positionNorthM === 0
        && Math.abs(window.sceneTest.location?.lat - 41.61578) < 0.00001
        && Math.abs(window.sceneTest.location?.lon - 0.62363) < 0.00001
        && window.sceneTest.sky?.lightPollutionSource === "dataset"
        && window.sceneTest.sky?.bortleClass === 7
        && document.body.textContent.includes("Bortle equivalent estimat 7");
    });
    if (output) {
      const panel = await page.$(lightMode);
      await panel.scrollIntoView();
      await page.evaluate(() => window.__terraLab.cameraRig.setPose({
        azimuthDeg: 180, altitudeDeg: 18, horizontalFovDeg: 85, rollDeg: 0,
      }));
      await page.screenshot({ path: join(output, "lleida-viirs-automatic.png") });
    }
    console.log(`Planeta ${planet.id} visible · ${objectName} seleccionat · Terreny diürn ${pixels.join("/")} · Horitzó ${groundHorizon.elevation.toFixed(2)}° → ${flightHorizon.toFixed(2)}° · Lleida Bortle ${await page.evaluate(() => window.sceneTest.sky.bortleClass)}`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
