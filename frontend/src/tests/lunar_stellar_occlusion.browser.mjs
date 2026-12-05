/** Prova GPU del material estel·lar amb una estrella tapada i una de veïna. */
import assert from "node:assert/strict";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const { outputFiles } = await build({
  bundle: true, write: false,
  stdin: { resolveDir: dirname(fileURLToPath(import.meta.url)), contents: `
    import * as THREE from 'three';
    import { StarFieldRenderer } from '../view/three/StarFieldRenderer';
    window.runLunarStellarOcclusion = () => {
      const field = new StarFieldRenderer();
      const renderer = new THREE.WebGLRenderer({antialias:false, preserveDrawingBuffer:true});
      renderer.setSize(240, 240);
      const camera = new THREE.PerspectiveCamera(2, 1, 1, 2_000_000);
      const scene = new THREE.Scene();
      const root = new THREE.Group();
      scene.add(root);
      field.attachToParent(root);
      const payload = new ArrayBuffer(48);
      const angle = THREE.MathUtils.degToRad(0.5);
      new Float32Array(payload, 0, 6).set([0, 0, -1, Math.sin(angle), 0, -Math.cos(angle)]);
      new Float32Array(payload, 24, 2).set([2, 2]);
      new Uint8Array(payload, 32, 6).fill(255);
      field.registerBinaryResource({
        resourceId:'stars:testmoon', version:'1', role:'render_catalog', starCount:2,
        byteLength:48, bufferLayout:{
          positions:{offset:0,length:24,dtype:'float32',components:3},
          magnitudes:{offset:24,length:8,dtype:'float32',components:1},
          colors:{offset:32,length:6,dtype:'uint8',components:3},
          catalogIndices:{offset:40,length:8,dtype:'uint32',components:1},
        },
      }, payload);
      const entry = field.getResource('stars:testmoon');
      const u = entry.material.uniforms;
      u.u_horizonEnabled.value = 0;
      u.u_extinctionCoefficient.value = 0;
      u.u_twilightSuppression.value = 0;
      u.u_zenithMagnitudeLimit.value = 8;
      u.u_photoViewport.value.set(240, 240);
      u.u_photoSignalZero.value = 250;
      u.u_photoZeroElectrons.value = 5000;
      const gl = renderer.getContext();
      const threshold = 4 * Math.sin(THREE.MathUtils.degToRad(0.25) / 2) ** 2;
      const read = enabled => {
        field.lunarOccluder.set(0, 0, -1, enabled ? threshold : -1);
        renderer.render(scene, camera);
        const sums = [0, 0];
        const patch = new Uint8Array(16 * 16 * 4);
        for (const [i, x] of [120, 180].entries()) {
          gl.readPixels(x - 8, 112, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, patch);
          for (let p = 0; p < patch.length; p += 4) sums[i] += patch[p];
        }
        return sums;
      };
      try {
        return ['ull', 'telescopi', 'fotografia'].map(mode => {
          u.u_telescopeVisualMode.value = mode === 'telescopi';
          u.u_photographic.value = mode === 'fotografia';
          return {mode, unmasked: read(false), masked: read(true)};
        });
      } finally {
        field.dispose();
        renderer.dispose();
      }
    };
  ` },
});

const browser = await puppeteer.launch({
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", event => { if (event.type() === "error") errors.push(event.text()); });
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(() => window.runLunarStellarOcclusion());
  for (const { mode, unmasked, masked } of result) {
    assert.ok(unmasked.every(signal => signal > 0), `${mode}: les dues estrelles es veuen sense Lluna`);
    assert.equal(masked[0], 0, `${mode}: la Lluna tapa el raig central`);
    assert.equal(masked[1], unmasked[1], `${mode}: l'estrella veïna conserva la mateixa llum`);
  }
  assert.deepEqual(errors, []);
  console.log("OK: el disc lunar tapa l’estrella de darrere sense alterar la veïna, en els tres modes.");
} finally {
  await browser.close();
}
