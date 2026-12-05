/** Regressió de la fase dibuixada durant l'arrossegament amb SPICE real. */
import assert from "node:assert/strict";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_BROWSER_URL;
assert(url, "Indica TERRALAB_BROWSER_URL.");
const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const before = "2026-12-21T18:00:00Z";
const after = "2026-12-21T21:00:00Z";
const timeout = { timeout: 55_000 };

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.phasePackets = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (...args) {
      if (window.phaseSocket !== this) {
        window.phaseSocket = this;
        this.addEventListener("message", event => {
          if (typeof event.data !== "string") return;
          const state = JSON.parse(event.data);
          if (state.type !== "temporal_scene_state" && state.type !== "observer_location_changed") return;
          // El microtask s'executa després que el pont i el renderer rebin el paquet.
          queueMicrotask(() => {
            const renderer = window.__getSceneHost?.().getSolarSystemRenderer();
            const renderBodies = state.type === "temporal_scene_state" ? ["moon", "venus"].map(id => {
              const displayed = renderer?.getBodyObject(id)?.userData.apparentState;
              const light = id === "moon" ? renderer?.moonSurface.phaseLightDirection.value :
                renderer?.getBodyObject(id)?.material.uniforms.uLightDirectionThree.value;
              if (!displayed || !light) return null;
              const [east, up, north] = displayed.directionENU;
              const dot = (-east * light.x - up * light.y + north * light.z) / Math.hypot(east, up, north);
              return { id, lit: (1 + dot) / 2, phase: displayed.illuminationFraction,
                quaternion: displayed.orientation?.bodyToENUQuaternion };
            }) : null;
            window.phasePackets.push({ ...state, renderBodies });
          });
        });
      }
      return send.apply(this, args);
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => window.phaseSocket?.readyState === WebSocket.OPEN, timeout);
  const send = packet => page.evaluate(packet => window.phaseSocket.send(JSON.stringify(packet)), packet);
  await send({ type: "set_observer_location", lat: 41.212403, lon: 0.807272, extraHeight: 378.5 });
  await page.waitForFunction(() => window.phasePackets.some(state =>
    state.type === "observer_location_changed" && Math.abs(state.lat - 41.212403) < 0.001), timeout);
  const read = async (instant, authority, scrubFinal = false) => {
    const handle = await page.waitForFunction((instant, authority, scrubFinal) => window.phasePackets.findLast(state =>
      state.authority === authority && Date.parse(state.simulationTime) === Date.parse(instant)
      && (!scrubFinal || state.scrubFinal) && state.renderBodies?.every(Boolean)
    ), timeout, instant, authority, scrubFinal);
    const packet = await handle.jsonValue();
    await handle.dispose();
    return packet.renderBodies;
  };
  await send({ type: "set_simulation_time", currentTimeIso: before });
  const start = await read(before, "authoritative");
  await send({ type: "timeline_drag_started" });
  await send({ type: "set_simulation_time", currentTimeIso: after });
  const preview = await read(after, "preview");
  await send({ type: "timeline_drag_finished" });
  const final = await read(after, "authoritative", true);
  for (const [i, body] of preview.entries()) {
    assert(Math.abs(body.lit - body.phase) < 1e-8, `${body.id}: el dibuix previ ha de correspondre a la fase del paquet`);
    assert(Math.abs(body.lit - final[i].lit) < 0.001,
      `${body.id}: fase inicial ${start[i].lit}, previsualització ${body.lit}, final ${final[i].lit}`);
  }
  assert.deepEqual(preview[0].quaternion, start[0].quaternion, "la previsualització no canvia la rotació de la textura lunar");
  assert.deepEqual(errors, []);
  console.log("Fase dibuixada previsualització/final:", JSON.stringify(preview.map((body, i) => ({
    id: body.id, preview: body.lit, final: final[i].lit,
  }))));
} finally {
  await browser.close();
}
