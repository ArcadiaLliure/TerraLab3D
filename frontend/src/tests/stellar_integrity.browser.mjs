import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import puppeteer from "puppeteer";

const [url, label, output] = process.argv.slice(2);
const scenario = JSON.parse(await readFile(new URL("../../../docs/reference-scenarios/stellar-catalog-integrity.json", import.meta.url)));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true, args: ["--enable-unsafe-swiftshader"], defaultViewport: scenario.viewport });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    window.catalogTest = { packets: [], results: {} };
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.catalogTest.ws = this;
        this.addEventListener("message", ({data}) => {
          if (data instanceof ArrayBuffer) {
            const len = new DataView(data).getUint32(0,true);
            const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,len)));
            if (meta.type === "star_resource") window.catalogTest.packets.push(meta);
          } else if (typeof data === "string") {
            const msg = JSON.parse(data);
            if (msg.type === "temporal_scene_state" && msg.authority === "authoritative") window.catalogTest.time = msg.simulationTime;
            if (msg.type === "star_catalog_status") window.catalogTest.status = msg;
            if (msg.requestId) window.catalogTest.results[msg.requestId] = msg;
          }
        });
      }
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => window.catalogTest.packets.length && window.__terraLab, {timeout:90000});
  await page.evaluate(s => {
    const send = data => window.catalogTest.ws.send(JSON.stringify(data));
    send({type:"set_observer_location",lat:s.lat,lon:s.lon});
    send({type:"timeline_drag_started"});
    send({type:"set_simulation_time",currentTimeIso:s.instant});
    send({type:"timeline_drag_finished"});
    window.__terraLab.cameraRig.setPose(s.pose);
  }, scenario);
  await page.waitForFunction(instant => Date.parse(window.catalogTest.time) === Date.parse(instant),{timeout:60000},scenario.instant);
  await page.evaluate(pose => window.__terraLab.cameraRig.setPose(pose),scenario.pose);
  const metrics = await page.evaluate(async () => {
    const {sceneHost} = window.__terraLab;
    const initial = window.catalogTest.packets.length;
    const times = [];
    let last = performance.now();
    for (let i=0;i<60;i++) {
      await new Promise(requestAnimationFrame);
      const now=performance.now(); times.push(now-last); last=now;
    }
    times.sort((a,b)=>a-b);
    const meta=window.catalogTest.packets.at(-1);
    return {status:window.catalogTest.status,starCount:meta.starCount,bytes:meta.byteLength,hash:meta.contentHash,
      retransmissions:window.catalogTest.packets.length-initial, frameP50:times[30],frameP95:times[57],
      drawCalls:sceneHost.renderer.info.render.calls, gpu:sceneHost.renderer.getContext().getParameter(7937)};
  });
  assert.equal(metrics.retransmissions,0);
  await page.screenshot({path:resolve(output,label+".png")});
  await writeFile(resolve(output,label+".json"), JSON.stringify(metrics,null,2)+"\n");
  console.log(metrics);
} finally { await browser.close(); }
