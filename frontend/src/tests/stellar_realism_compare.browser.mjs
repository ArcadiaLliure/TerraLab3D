// Comparativa visual i fotomètrica Abans/Després sobre Orió (Espasa, Alnitak/IC434 i Cinturó).
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';

const [
  url,
  label = 'abans',
  output = '../docs/evidencies/pas19.1/realisme-estellar',
  engine = 'chrome',
] = process.argv.slice(2);

if (!url) {
  throw new Error('Cal indicar la URL del servidor de proves.');
}

await mkdir(output, { recursive: true });

const browser = await puppeteer.launch({
  browser: engine === 'firefox' ? 'firefox' : 'chrome',
  headless: true,
  executablePath:
    engine === 'firefox'
      ? 'C:/Program Files/Mozilla Firefox/firefox.exe'
      : 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: engine === 'firefox' ? [] : ['--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1440, height: 1000 },
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.evaluateOnNewDocument(() => {
    window.realism = { deepReadyCount: 0 };
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.realism.ws = this;
        this.addEventListener('message', (e) => {
          if (typeof e.data !== 'string') return;
          const m = JSON.parse(e.data);
          if (m.type === 'observation_snapshot') {
            window.realism.observation = m;
            if (m.deepCatalog?.state === 'ready') window.realism.deepReadyCount++;
          }
          if (m.type === 'temporal_scene_state' && m.authority === 'authoritative') {
            window.realism.time = m.simulationTime;
          }
          if (m.type === 'star_catalog_status') {
            window.realism.catalog = m;
          }
        });
      }
      send(s) {
        const m = JSON.parse(s);
        if (/download|delete_resource/.test(m.type)) {
          throw new Error('La prova no modifica la biblioteca');
        }
        super.send(s);
      }
    };
  });

  const wait = (fn, arg) => page.waitForFunction(fn, { timeout: 60000 }, arg);
  const send = (m) =>
    page.evaluate(
      (msg) =>
        window.realism.ws.send(
          JSON.stringify({
            observationRevision: window.realism.observation.observationRevision,
            ...msg,
          }),
        ),
      m,
    );

  await page.goto(url);
  await wait(
    () =>
      window.realism.observation &&
      window.realism.catalog &&
      window.__terraLab?.sceneHost.getStarFieldRenderer().getResource('stars:general'),
  );

  // Condicions fixes idèntiques per a tots els escenaris
  await send({ type: 'set_time_playing', enabled: false });
  await send({ type: 'set_simulation_time', currentTimeIso: '2026-12-02T21:00:00Z' });
  await wait(() => window.realism.time?.startsWith('2026-12-02T21:00:00'));
  await send({ type: 'set_star_catalog_mode', mode: 'combined' });
  await wait(() => window.realism.catalog.catalogMode === 'combined');
  await send({ type: 'set_light_pollution_enabled', enabled: true });
  await send({ type: 'set_light_pollution_mode', mode: 'bortle' });
  await send({ type: 'set_bortle_class', bortleClass: 4 });
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));

  async function pointAt(raDeg, decDeg, horizontalFovDeg) {
    await page.evaluate(
      ({ raDeg, decDeg, horizontalFovDeg }) => {
        const host = window.__terraLab.sceneHost;
        const entry = host.getStarFieldRenderer().getResource('stars:general');
        const ra = (raDeg * Math.PI) / 180;
        const dec = (decDeg * Math.PI) / 180;
        const v = host.camera.position
          .clone()
          .set(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))
          .applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value)
          .normalize();
        window.__terraLab.cameraRig.setPose({
          azimuthDeg: ((Math.atan2(v.x, -v.z) * 180) / Math.PI + 360) % 360,
          altitudeDeg: (Math.asin(Math.max(-1, Math.min(1, v.y))) * 180) / Math.PI,
          horizontalFovDeg,
          rollDeg: 0,
        });
        host.getDeepSkyRenderer().setVisible(false);
        host.getGalacticSkyRenderer().setMilkyWayVisible(true);
        host.getGalacticSkyRenderer().setPlanckDustVisible(false);
      },
      { raDeg, decDeg, horizontalFovDeg },
    );
  }

  async function waitDeepIfNeeded(prevRevision) {
    const needsDeep = await page.evaluate(() => {
      const obs = window.realism.observation;
      const catLimit = window.realism.catalog?.catalogMagnitudeLimit ?? 8;
      return obs.queryMagnitudeLimit !== null && obs.queryMagnitudeLimit > 8 && catLimit > 8;
    });
    if (needsDeep) {
      await wait(
        (r) =>
          window.realism.observation.deepCatalog.state === 'ready' &&
          window.realism.observation.deepCatalog.deepQueryRevision > r,
        prevRevision,
      );
    } else {
      await page.evaluate(() => new Promise((r) => setTimeout(r, 450)));
    }
  }

  async function measureScenario(name, probeStar = null) {
    const stats = await page.evaluate((probe) => {
      const host = window.__terraLab.sceneHost;
      const gl = host.renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;

      // Mesurar temps de render (5 frames)
      const renderTimes = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        host.renderFrame();
        gl.finish();
        renderTimes.push(performance.now() - t0);
      }
      renderTimes.sort((a, b) => a - b);

      const p = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);

      // ROI central (40% x 40%)
      const lums = [];
      const rgbSum = [0, 0, 0];
      let gt10 = 0;
      let gt40 = 0;
      let gt150 = 0;
      let blueDominant = 0;
      let warmDominant = 0;
      for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y++) {
        for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x++) {
          const i = (y * w + x) * 4;
          const r = p[i];
          const g = p[i + 1];
          const b = p[i + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          lums.push(lum);
          rgbSum[0] += r;
          rgbSum[1] += g;
          rgbSum[2] += b;
          if (lum > 10) gt10++;
          if (lum > 40) gt40++;
          if (lum > 150) gt150++;
          if (lum > 20 && lum < 245) {
            if (b > r + 12) blueDominant++;
            else if (r > b + 12) warmDominant++;
          }
        }
      }
      lums.sort((a, b) => a - b);
      const n = lums.length;
      const mean = lums.reduce((a, b) => a + b, 0) / n;

      // Perfil radial d'una estrella brillant si s'especifica
      let radialProfile = null;
      if (probe) {
        const entry = host.getStarFieldRenderer().getResource('stars:general');
        const ra = (probe.raDeg * Math.PI) / 180;
        const dec = (probe.decDeg * Math.PI) / 180;
        const worldPos = host.camera.position
          .clone()
          .set(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))
          .applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value)
          .multiplyScalar(1e6)
          .add(host.camera.position)
          .project(host.camera);
        const cx = Math.round(((worldPos.x + 1) * 0.5) * w);
        const cy = Math.round(((worldPos.y + 1) * 0.5) * h);
        if (cx >= 30 && cx < w - 30 && cy >= 30 && cy < h - 30) {
          radialProfile = [0, 1, 2, 3, 5, 8, 12, 18, 25].map((dx) => {
            const idx = (cy * w + (cx + dx)) * 4;
            return {
              dx,
              rgb: [p[idx], p[idx + 1], p[idx + 2]],
              lum: +(0.2126 * p[idx] + 0.7152 * p[idx + 1] + 0.0722 * p[idx + 2]).toFixed(2),
            };
          });
        }
      }

      const resources = [...host.getStarFieldRenderer().getResources().values()].map((r) => ({
        id: r.resourceId,
        count: r.starCount,
      }));

      return {
        renderMedianMs: +renderTimes[2].toFixed(2),
        roi: {
          p10: +lums[Math.floor(n * 0.1)].toFixed(2),
          p50: +lums[Math.floor(n * 0.5)].toFixed(2),
          p90: +lums[Math.floor(n * 0.9)].toFixed(2),
          p99: +lums[Math.floor(n * 0.99)].toFixed(2),
          mean: +mean.toFixed(3),
          gt10,
          gt40,
          gt150,
          blueDominant,
          warmDominant,
          rgbMean: rgbSum.map((v) => +(v / n).toFixed(3)),
        },
        radialProfile,
        resources,
        observation: {
          mode: window.realism.observation.mode,
          queryMagnitudeLimit: window.realism.observation.queryMagnitudeLimit,
          deepCatalog: window.realism.observation.deepCatalog,
        },
      };
    }, probeStar);

    await page.screenshot({ path: resolve(output, `${label}-${name}.png`) });
    return { name, ...stats };
  }

  const results = [];

  // 1a-usr. Escenari EXACTE de l'usuari: 123 mm, f/1.8, ISO 3200, 29x30s, autoDevelop ON, APS-C sobre Orió
  await send({
    type: 'configure_camera',
    selectedProfileId: 'camera:aps-c',
    focalLengthMm: 123.0,
    fNumber: 1.8,
    iso: 3200,
    exposureSeconds: 30,
    frameCount: 29,
    autoDevelop: true,
    trackingEnabled: false,
    frameRotationDeg: 0,
  });
  await send({ type: 'set_observation_mode', mode: 'camera' });
  await wait(
    () =>
      window.realism.observation.mode === 'camera' &&
      Math.abs(window.realism.observation.camera.focalLengthMm - 123) < 0.5 &&
      window.realism.observation.camera.iso === 3200 &&
      window.realism.observation.camera.frameCount === 29 &&
      window.realism.observation.camera.autoDevelop === true &&
      window.realism.observation.camera.trackingEnabled === false,
  );
  await page.evaluate(() => new Promise((r) => setTimeout(r, 900)));
  let rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await pointAt(83.82, -4.0, 14.0);
  const userPose = await page.evaluate(() => window.__terraLab.cameraRig.pose());
  assert.ok(userPose.azimuthDeg > 90 && userPose.azimuthDeg < 150, `Pose Orió 123mm esperada, obtingut Az=${userPose.azimuthDeg}`);
  await send({ type: 'configure_camera', trackingEnabled: true });
  await wait(() => window.realism.observation.camera.trackingEnabled === true);
  await waitDeepIfNeeded(rev);
  results.push(await measureScenario('orion-123mm-f18-iso3200-870s', { raDeg: 85.1897, decDeg: -1.9426 }));

  // 1a-wide. Transició focal de 300mm (con petit) a 24mm (gran angular) — verificar zero «redondel central»
  rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await send({
    type: 'configure_camera',
    focalLengthMm: 300.0,
    fNumber: 2.0,
    iso: 1600,
    exposureSeconds: 15,
    frameCount: 5,
    autoDevelop: true,
    trackingEnabled: true,
    frameRotationDeg: 0,
  });
  await wait(
    () =>
      Math.abs(window.realism.observation.camera.focalLengthMm - 300) < 0.5 &&
      window.realism.observation.camera.trackingEnabled === true,
  );
  await pointAt(83.82, -5.15, 7.0);
  await waitDeepIfNeeded(rev);
  const preWideRev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  const wideT0 = Date.now();
  await send({ type: 'configure_camera', focalLengthMm: 24.0 });
  await wait(() => Math.abs(window.realism.observation.camera.focalLengthMm - 24) < 0.5);
  await pointAt(83.82, -5.15, 58.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
  const transientDeepCount = await page.evaluate(() => {
    const deep = window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera');
    return deep ? deep.starCount : 0;
  });
  await waitDeepIfNeeded(preWideRev);
  const wideQueryMs = Date.now() - wideT0;
  const wideRes = await measureScenario('wide-24mm-no-circle', { raDeg: 85.1897, decDeg: -1.9426 });
  wideRes.transientDeepCountDuringExpand = transientDeepCount;
  wideRes.wideQueryMs = wideQueryMs;
  results.push(wideRes);
  assert.equal(transientDeepCount, 0, `El con estret de 300mm no pot romandre en ampliar a 24mm (trobades ${transientDeepCount} estrelles residuals)`);

  // 1a. Espasa d'Orió — Càmera (729.574 mm, f/1.8, ISO 800, 29x30s, FOV 2.6°), autoDevelop=true i false
  await send({
    type: 'configure_camera',
    selectedProfileId: 'camera:aps-c',
    focalLengthMm: 729.574084413184,
    fNumber: 1.8,
    iso: 800,
    exposureSeconds: 30,
    frameCount: 29,
    autoDevelop: true,
    trackingEnabled: false,
    frameRotationDeg: 0,
  });
  await send({ type: 'set_observation_mode', mode: 'camera' });
  await wait(
    () =>
      window.realism.observation.mode === 'camera' &&
      window.realism.observation.camera.frameCount === 29 &&
      window.realism.observation.camera.autoDevelop === true &&
      window.realism.observation.camera.trackingEnabled === false,
  );
  await page.evaluate(() => new Promise((r) => setTimeout(r, 900)));
  rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await pointAt(83.82, -5.15, 2.6);
  const swordCamPose = await page.evaluate(() => window.__terraLab.cameraRig.pose());
  assert.ok(swordCamPose.azimuthDeg > 90 && swordCamPose.azimuthDeg < 150, `Pose Orió esperada, obtingut Az=${swordCamPose.azimuthDeg}`);
  await send({ type: 'configure_camera', trackingEnabled: true });
  await wait(() => window.realism.observation.camera.trackingEnabled === true);
  await waitDeepIfNeeded(rev);
  results.push(await measureScenario('sword-camera-develop', { raDeg: 83.8583, decDeg: -5.9099 }));

  await send({ type: 'configure_camera', autoDevelop: false });
  await wait(() => window.realism.observation.camera.autoDevelop === false);
  results.push(await measureScenario('sword-camera-linear', { raDeg: 83.8583, decDeg: -5.9099 }));

  // 1b. Espasa d'Orió — Telescopi Fotogràfic (800 mm, 200 mm, APS-C, ISO 800, 10x20s, FOV 2.0°)
  await send({
    type: 'configure_telescope',
    focalLengthMm: 800,
    apertureDiameterMm: 200,
    eyepieceFocalLengthMm: 20,
    eyepieceAfovDeg: 50,
    observationKind: 'photographic',
    photography: {
      selectedProfileId: 'camera:aps-c',
      iso: 800,
      exposureSeconds: 20,
      frameCount: 10,
      autoDevelop: true,
      trackingEnabled: false,
      frameRotationDeg: 0,
    },
  });
  await send({ type: 'set_observation_mode', mode: 'telescope' });
  await wait(
    () =>
      window.realism.observation.mode === 'telescope' &&
      window.realism.observation.telescope.observationKind === 'photographic' &&
      window.realism.observation.telescope.photography.trackingEnabled === false,
  );
  await page.evaluate(() => new Promise((r) => setTimeout(r, 900)));
  rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await pointAt(83.82, -5.15, 2.0);
  await send({
    type: 'configure_telescope',
    focalLengthMm: 800,
    apertureDiameterMm: 200,
    eyepieceFocalLengthMm: 20,
    eyepieceAfovDeg: 50,
    observationKind: 'photographic',
    photography: {
      selectedProfileId: 'camera:aps-c',
      iso: 800,
      exposureSeconds: 20,
      frameCount: 10,
      autoDevelop: true,
      trackingEnabled: true,
      frameRotationDeg: 0,
    },
  });
  await wait(() => window.realism.observation.telescope.photography.trackingEnabled === true);
  await waitDeepIfNeeded(rev);
  results.push(await measureScenario('sword-telescope-photo', { raDeg: 83.8583, decDeg: -5.9099 }));

  // 1c. Espasa d'Orió — Telescopi Visual (FOV 2.5° i FOV 0.8°)
  rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await send({
    type: 'configure_telescope',
    focalLengthMm: 800,
    apertureDiameterMm: 200,
    eyepieceFocalLengthMm: 20,
    eyepieceAfovDeg: 50,
    observationKind: 'visual',
  });
  await wait(() => window.realism.observation.telescope.observationKind === 'visual');
  await pointAt(83.82, -5.15, 2.5);
  await waitDeepIfNeeded(rev);
  results.push(await measureScenario('sword-telescope-visual-fov2.5', { raDeg: 83.8583, decDeg: -5.9099 }));

  await pointAt(83.82, -5.15, 0.8);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 350)));
  results.push(await measureScenario('sword-telescope-visual-fov0.8'));

  // 2a. Alnitak / Cap de Cavall — Telescopi Visual (FOV 4.0° i FOV 1.2°)
  rev = await page.evaluate(() => window.realism.observation.deepCatalog.deepQueryRevision);
  await pointAt(85.2, -2.2, 4.0);
  await waitDeepIfNeeded(rev);
  results.push(await measureScenario('alnitak-telescope-visual-fov4.0', { raDeg: 85.1897, decDeg: -1.9426 }));

  await pointAt(85.2, -2.2, 1.2);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 350)));
  results.push(await measureScenario('alnitak-telescope-visual-fov1.2', { raDeg: 85.1897, decDeg: -1.9426 }));

  // 2b. Cinturó d'Orió — Ull nu (FOV 45° i zoom FOV 12°)
  await send({ type: 'set_observation_mode', mode: 'eye' });
  await wait(() => window.realism.observation.mode === 'eye');
  await pointAt(84.0, -1.5, 45.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 350)));
  results.push(await measureScenario('belt-eye-fov45', { raDeg: 85.1897, decDeg: -1.9426 }));

  await pointAt(84.0, -1.5, 12.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 350)));
  results.push(await measureScenario('belt-eye-fov12', { raDeg: 85.1897, decDeg: -1.9426 }));

  await writeFile(
    resolve(output, `${label}-report.json`),
    JSON.stringify({ label, engine, errors, results }, null, 2) + '\n',
  );
  console.log(
    JSON.stringify(
      {
        label,
        engine,
        errors,
        summary: results.map((r) => ({
          name: r.name,
          ms: r.renderMedianMs,
          p50: r.roi.p50,
          p99: r.roi.p99,
          gt10: r.roi.gt10,
          gt150: r.roi.gt150,
          blue: r.roi.blueDominant,
          warm: r.roi.warmDominant,
        })),
      },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
