/** Trànsit solar i ocultació lunar des de la finestra real d'efemèrides. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Cal TERRALAB_BROWSER_URL");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const dialog = "dialog[data-sky-directory]";
const panel = `${dialog} [role=tabpanel]:not([hidden])`;

checks: try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (...args) {
      if (window.testSocket !== this) {
        window.testSocket = this;
        window.scrubSceneStates = [];
        this.addEventListener("message", event => {
          if (typeof event.data !== "string") return;
          const state = JSON.parse(event.data);
          if (state.type === "temporal_scene_state") {
            if (state.authority === "preview") {
              // Mesura què consumeix el renderer després d'aplicar el missatge i
              // abans del següent fotograma, no només què envia el servidor.
              queueMicrotask(() => {
                const host = window.__getSceneHost?.();
                const moon = host?.getSolarSystemRenderer().getDisplayedBodyDirection("moon");
                const target = state.solarSystem.bodies.find(body => body.id === "moon")?.directionENU;
                if (moon && target) state.visualMoonDot = moon.x * target[0] + moon.y * target[1] - moon.z * target[2];
                const matrix = host?.celestialTransformState?.equatorialToThree.elements;
                const expected = state.celestialTransform?.matrix3x3;
                if (matrix && expected) state.visualSkyError = Math.max(...matrix.map(
                  (value, i) => Math.abs(value - expected[i % 3 * 3 + Math.floor(i / 3)]),
                ));
              });
            }
            window.scrubSceneStates.push(state);
            if (window.scrubSceneStates.length > 150) window.scrubSceneStates.shift();
          }
        });
      }
      if (window.scrubQueries !== undefined && typeof args[0] === "string") {
        const message = JSON.parse(args[0]);
        if (message.type === "query_ephemeris_events") window.scrubQueries++;
      }
      return send.apply(this, args);
    };
  });
  await page.goto(url);
  await page.waitForSelector(".rail-button[aria-label='Cel']");
  await page.waitForFunction(() => window.testSocket?.readyState === WebSocket.OPEN);
  await page.click(".rail-button[aria-label='Cel']");
  await page.click("[data-panel=ephemerides] summary");
  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await page.waitForSelector(`${dialog}[open]`);

  const form = `${panel} form`;
  const search = (kind, start, end, actor) => page.$eval(form, (node, values) => {
    const [type, startUtc, endUtc, name] = values;
    const dates = node.querySelectorAll("input[type=date]");
    dates[0].value = startUtc;
    dates[1].value = endUtc;
    node.querySelector("select").value = type;
    node.querySelector("input[type=search]").value = name;
    node.requestSubmit();
  }, [kind, start, end, actor]);
  assert(await page.$eval(`${form} select`, node => [...node.options].some(o => o.value === "lunar-occultation")));
  if (process.env.TERRALAB_TEST_DAYTIME_STAR === "1") {
    const checkbox = `${form} input[name=includeDaytimeLunarOccultations]`;
    const lunar = `${panel} [data-event-kind="lunar-occultation"]`;
    assert.equal(await page.$eval(checkbox, el => el.checked), false);
    await search("lunar-occultation", "2026-12-14", "2026-12-14", "44 Cap");
    await page.waitForFunction(s => document.querySelector(s)?.textContent.includes("Cap resultat"), {}, panel);
    assert.equal(await page.$(lunar), null);
    await page.click(checkbox);
    await search("lunar-occultation", "2026-12-14", "2026-12-14", "44 Cap");
    await page.waitForSelector(lunar);
    assert.match(await page.$eval(lunar, el => el.innerText), /44 Cap.*Diürn/);
    assert.match(await page.$eval(lunar, el => el.innerText), /15:38/);
    await page.click(checkbox);
  }
  await search("solar-transit", "2026-12-04", "2046-12-03", "Mercuri");
  const solar = `${panel} [data-event-kind="solar-transit"]`;
  await page.waitForSelector(solar, { timeout: 60_000 });
  await page.click(`${solar} details summary`);
  assert.match(await page.$eval(solar, el => el.innerText), /horitzó|Entrada exterior/);
  assert.match(await page.$eval(solar, el => el.innerText), /Diürn/);
  assert.match(await page.$eval(solar, el => el.innerText), /No miris el Sol/);
  assert.match(await page.$eval(solar, el => el.innerText), /Tram visible/);
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    await (await page.$(dialog)).screenshot({ path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/transit-mercuri.webp` });
  }
  await page.click(`${solar} [data-event-action]`);
  await page.waitForSelector(`${dialog}[open]`, { hidden: true });
  await page.waitForFunction(() =>
    window.__getSelectionController().getState().selectedTarget?.bodyId === "sun", { timeout: 20_000 });
  if (process.env.TERRALAB_TEST_TWILIGHT_ONLY === "1") {
    assert.equal(process.env.TERRALAB_TEST_DAYTIME_STAR, "1");
    assert.deepEqual(errors, []);
    console.log("Contrast del 44 Cap i excepció del trànsit solar: verificats.");
    break checks;
  }
  await page.evaluate(() => {
    window.testLocationConfirmed = false;
    window.testSocket.addEventListener("message", event => {
      if (typeof event.data !== "string") return;
      const msg = JSON.parse(event.data);
      if (msg.type === "observer_location_changed" && Math.abs(msg.lat - 51.4779) < 0.001) {
        window.testLocationConfirmed = true;
      }
    });
    window.testSocket.send(JSON.stringify({ type: "set_observer_location", lat: 51.4779, lon: -0.0015, extraHeight: 46 }));
  });
  await page.waitForFunction(() => window.testLocationConfirmed, { timeout: 20_000 });
  await page.click("[data-panel=ephemerides] button[aria-label^='Més']");
  await search("lunar-occultation", "2024-08-20", "2024-08-23", "Saturn");
  const lunar = `${panel} [data-event-kind="lunar-occultation"]`;
  await page.waitForSelector(lunar, { timeout: 60_000 });
  await page.click(`${lunar} details summary`);
  assert.match(await page.$eval(lunar, el => el.innerText), /Lluna \/ Saturn/);
  assert.match(await page.$eval(lunar, el => el.innerText), /Sortida exterior/);
  if (process.env.EPHEMERIS_SCREENSHOT_DIR) {
    await (await page.$(dialog)).screenshot({ path: `${process.env.EPHEMERIS_SCREENSHOT_DIR}/ocultacio-saturn.webp` });
  }
  await page.click(`${lunar} [data-event-action]`);
  await page.waitForFunction(() =>
    window.__getSelectionController().getState().selectedTarget?.bodyId === "moon", { timeout: 20_000 });
  // L'escena sencera i la càmera han de seguir les mateixes hores després del salt.
  const canvas = await page.$("[data-timeline-scrubber]");
  assert(canvas);
  const bounds = await canvas.boundingBox();
  assert(bounds);
  await page.evaluate(() => { window.scrubSceneStates = []; window.scrubQueries = 0; });
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width * 0.3, y);
  await page.mouse.down();
  const states = await page.waitForFunction(() => window.scrubSceneStates.some(
    state => state.authority === "preview" && state.celestialTransform), { timeout: 15_000 });
  await states.dispose();
  await page.mouse.move(bounds.x + bounds.width * 0.6, y, { steps: 8 });
  await page.waitForFunction(() => {
    const previews = window.scrubSceneStates.filter(state => state.authority === "preview");
    if (previews.length < 2) return false;
    const a = previews[0], b = previews.at(-1);
    const vector = (state, id) => state.solarSystem.bodies.find(body => body.id === id)?.directionENU;
    return a.simulationTime !== b.simulationTime
      && a.celestialTransform && b.celestialTransform
      && JSON.stringify(a.celestialTransform.matrix3x3) !== JSON.stringify(b.celestialTransform.matrix3x3)
      && ["moon", "mercury"].every(id => vector(a, id) && vector(b, id)
        && JSON.stringify(vector(a, id)) !== JSON.stringify(vector(b, id)));
  }, { timeout: 15_000 });
  const scrubTo = async hour => {
    await page.mouse.move(bounds.x + bounds.width * hour / 24, y);
    const handle = await page.waitForFunction(hour => {
      const match = window.scrubSceneStates.findLast(state =>
        state.authority === "preview"
        && Math.abs(Date.parse(state.simulationTime) % 86_400_000 / 3_600_000 - hour) < 0.06
        && state.visualMoonDot !== undefined && state.visualSkyError !== undefined);
      return match || false;
    }, { timeout: 15_000 }, hour);
    const sample = await handle.jsonValue();
    await handle.dispose();
    assert(sample.visualMoonDot > 0.999999, "el salt gran no interpola la posició lunar");
    assert(sample.visualSkyError < 1e-6, "les estrelles salten al mateix instant que la Lluna");
  };
  await scrubTo(4);
  await scrubTo(20);
  await page.waitForFunction(() => {
    const host = window.__getSceneHost();
    const moon = host.getSolarSystemRenderer().getDisplayedBodyDirection("moon");
    return moon && host.camera.getWorldDirection(moon.clone()).dot(moon) > 0.9999;
  }, { timeout: 10_000 });
  await scrubTo(8);
  assert.equal(await page.evaluate(() => window.scrubQueries), 0);
  // Amb el rellotge en marxa, el marge dret primer ha d'aplicar l'hora
  // exacta del mateix dia i només llavors reprendre la reproducció.
  await page.evaluate(() => window.testSocket.send(JSON.stringify({ type: "set_time_playing", enabled: true })));
  await page.mouse.move(bounds.x + bounds.width + 3, y);
  await page.mouse.up();
  await page.waitForFunction(() => window.scrubSceneStates.some(state =>
    state.authority === "authoritative" && state.simulationTime.startsWith("2024-08-21T23:59:59")
      && state.siderealTimeDeg !== undefined && state.scrubFinal), { timeout: 20_000 });
  await page.waitForFunction(() => {
    const final = window.scrubSceneStates.findLastIndex(state => state.scrubFinal);
    return final >= 0 && window.scrubSceneStates.slice(final + 1).some(state =>
      state.authority === "authoritative" && Date.parse(state.simulationTime) >
        Date.parse(window.scrubSceneStates[final].simulationTime));
  }, { timeout: 15_000 });
  assert(await page.evaluate(() => window.__getSelectionController().getState().selectedTarget?.bodyId === "moon"));
  assert.deepEqual(errors, []);
  console.log("Trànsit, ocultació i desplaçament sincronitzat del cel després de centrar la Lluna: verificats.");
} finally {
  await browser.close();
}
