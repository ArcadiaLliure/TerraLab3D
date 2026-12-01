import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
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
            if (meta.type === "star_resource") {
              const payload = data.slice(data.byteLength-meta.byteLength);
              crypto.subtle.digest("SHA-256",payload).then(hash => {
                meta.verifiedHash = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("").slice(0,16);
              });
              window.catalogTest.packets.push(meta);
            }
          } else if (typeof data === "string") {
            const msg = JSON.parse(data);
            if (msg.type === "temporal_scene_state" && msg.authority === "authoritative") window.catalogTest.time = msg.simulationTime;
            if (msg.type === "celestial_frame_transform") window.catalogTest.matrix = msg.matrix3x3;
            if (msg.type === "observation_snapshot") window.catalogTest.observation = msg;
            if (msg.type === "star_catalog_status") window.catalogTest.status = msg;
            if (msg.type === "observer_location_changed" && !msg.navigation) window.catalogTest.location = msg;
            if (msg.requestId) window.catalogTest.results[msg.requestId] = msg;
          }
        });
      }
    };
  });
  page.on("pageerror", error => console.error(error.message));
  await page.goto(url);
  await page.waitForFunction(() => window.catalogTest.packets.length && window.__terraLab, {timeout:90000});
  if (label === "simbad-exclusiu") {
    await page.evaluate(() => window.catalogTest.ws.send(JSON.stringify({type:"set_star_catalog_mode",mode:"simbad"})));
    await page.waitForFunction(() => window.catalogTest.status?.catalogMode === "simbad", {timeout:90000});
  }
  await page.evaluate(s => {
    const send = data => window.catalogTest.ws.send(JSON.stringify(data));
    send({type:"set_observer_location",lat:s.lat,lon:s.lon});
    send({type:"set_time_playing",enabled:false});
    send({type:"set_simulation_time",currentTimeIso:s.instant});
    window.__terraLab.cameraRig.setPose(s.pose);
  }, scenario);
  await page.waitForFunction(instant => Date.parse(window.catalogTest.time) === Date.parse(instant),{timeout:60000},scenario.instant);
  const settled = s=>page.waitForFunction(s=>{
    const expected=window.catalogTest.matrix;
    const actual=window.__terraLab?.sceneHost.getStarFieldRenderer().getResource("stars:general")?.material.uniforms.u_equatorialToENUMatrix.value.elements;
    const days=Date.parse(s.instant)/86400000 + 2440587.5 - 2451545.0;
    const sidereal=(280.46061837+360.98564736629*days+s.lon)*Math.PI/180;
    return actual && expected && Math.abs(expected[0]+Math.sin(sidereal))<0.012 &&
      Math.abs(expected[1]-Math.cos(sidereal))<0.012 && Math.abs(expected[5]-Math.sin(s.lat*Math.PI/180))<1e-6 &&
      [0,3,6,1,4,7,2,5,8].every((row,i)=>Math.abs(expected[row]-actual[i])<1e-7);
  },{timeout:60000},s);
  await settled(scenario);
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
      verifiedHash:meta.verifiedHash, estimatedAttributeBytes:[...sceneHost.getStarFieldRenderer().getResources().values()]
        .reduce((total,r)=>total+[...new Set(Object.values(r.geometry.attributes))].reduce((sum,a)=>sum+a.array.byteLength,0),0),
      drawCalls:sceneHost.renderer.info.render.calls, gpu:sceneHost.renderer.getContext().getParameter(7937)};
  });
  assert.equal(metrics.retransmissions,0);
  assert.equal(metrics.hash,metrics.verifiedHash);
  if (label === "simbad-exclusiu") {
    assert.equal(metrics.status.effectiveSource, "simbad");
    assert.equal(metrics.status.reconciliation.gaia, 0);
    assert.equal(metrics.status.deepResidentCount, 0);
    assert.equal(metrics.starCount, metrics.status.reconciliation.suplements);
  }
  await page.evaluate(() => window.__setConstellationsVisible(false));
  await page.screenshot({path:resolve(output,label+".png")});
  await page.evaluate(() => { window.__getConstellationController().setShowAll(true); window.__setConstellationsVisible(true); window.__terraLab.sceneHost.renderFrame(); });
  await page.screenshot({path:resolve(output,label+"-tracat.png")});
  await page.evaluate(() => { window.__getConstellationController().setShowAll(false); window.__setConstellationsVisible(false); });
  metrics.effectiveHeight = await page.evaluate(() => window.catalogTest.location?.effectiveHeight);
  if (!label.startsWith("antic")) {
    metrics.orio = {};
    const wait = (predicate,arg) => page.waitForFunction(predicate,{timeout:30000},arg);
    const search = async (name) => {
      await page.evaluate(name => window.catalogTest.ws.send(JSON.stringify({type:"astronomical_search_request",
        requestId:name,generation:1,query:name})),name);
      await wait(name => window.catalogTest.results[name],name);
      return page.evaluate(name => window.catalogTest.results[name].results.find(r => r.star &&
        (r.displayName === name || r.star.photometry?.name?.replace(/\s+/g," ").trim() === name ||
          r.star.photometry?.aliases.some(a=>a===name || a==="NAME "+name)))?.star,name);
    };
    const project = async (star) => page.evaluate(star => {
      const {sceneHost}=window.__terraLab;
      const renderer=sceneHost.renderer;
      const field=sceneHost.getStarFieldRenderer();
      const entry=field.getResource(star.resourceId);
      const u=entry.material.uniforms, i=star.catalogIndex*3;
      const anchor=u.u_equatorialViewAnchor.value, view=u.u_equatorialToViewMatrix.value.elements;
      const [x,y,z]=entry.equatorialPositions.slice(i,i+3);
      const [dx,dy,dz]=[x-anchor.x,y-anchor.y,z-anchor.z];
      const depth=1-(view[2]*dx+view[5]*dy+view[8]*dz);
      const p=sceneHost.camera.projectionMatrix.elements;
      const nx=p[0]*(view[0]*dx+view[3]*dy+view[6]*dz)/depth-p[8];
      const ny=p[5]*(view[1]*dx+view[4]*dy+view[7]*dz)/depth-p[9];
      const rect=renderer.domElement.getBoundingClientRect(), gl=renderer.getContext();
      const cx=Math.round((nx+1)*gl.drawingBufferWidth/2), cy=Math.round((ny+1)*gl.drawingBufferHeight/2);
      const read = () => {
        sceneHost.renderFrame();
        const pix=new Uint8Array(100);
        gl.readPixels(cx-2,cy-2,5,5,gl.RGBA,gl.UNSIGNED_BYTE,pix);
        return pix;
      };
      const on=read();
      let off;
      try { field.setVisible(false); off=read(); } finally { field.setVisible(true); sceneHost.renderFrame(); }
      const delta=Math.max(...on.map((v,i)=> i%4===3 ? 0 : Math.max(0,v-off[i])));
      return {x:rect.x+(nx+1)*rect.width/2,y:rect.y+(1-ny)*rect.height/2,delta};
    },star);
    const recording = label === "simbad-gaia" ? await page.screencast({path:resolve(output,"navegacio-picking.webm")}) : null;
    for (const name of scenario.references.Ori) {
      const star=await search(name);
      assert(star,"La cerca resident no troba "+name);
      await page.evaluate(async pose=>{
        window.__terraLab.cameraRig.setPose(pose);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      },scenario.pose);
      const point=await project(star);
      assert(point.delta>0,"Cap flux al píxel projectat de "+name+" "+JSON.stringify(point));
      const t=performance.now();
      console.log("Picking",name,point);
      await page.mouse.click(point.x,point.y);
      await wait(id=>window.__getSelectionController().getState().selectedTarget?.sourceId===id,star.sourceId);
      metrics.orio[name]={delta:point.delta,x:point.x,y:point.y,pickMs:performance.now()-t, band:star.photometry.visualOrigin};
      if (name==="Alnilam") {
        assert(await page.evaluate(()=>document.body.textContent.includes("Johnson V")));
        await page.screenshot({path:resolve(output,label+"-inspeccio.png")});
        await page.evaluate(()=>document.querySelector("#loc-hud-btn-center")?.click());
        await page.evaluate(()=>{
          const follow = document.querySelector("#loc-hud-btn-follow");
          if (!follow?.textContent.includes("Seguint")) follow?.click();
        });
        await wait(()=>document.querySelector("#loc-hud-btn-follow")?.textContent.includes("Seguint"));
        await page.evaluate(()=>document.querySelector("#loc-hud-btn-release")?.click());
      }
      await page.evaluate(pose=>{
        document.querySelector("#loc-hud-btn-clear")?.click();
        window.__terraLab.cameraRig.setPose(pose);
      },scenario.pose);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    }
    await recording?.stop();
    // Conserva el resultat d'Orió si una comprovació estacional posterior falla.
    await writeFile(resolve(output,label+".json"), JSON.stringify(metrics,null,2)+"\n");
    if (label === "simbad-gaia") {
      metrics.constellations = {};
      for (const [group,s] of Object.entries(scenario.visibilityScenarios)) {
        await page.evaluate(s => {
          const send = data => window.catalogTest.ws.send(JSON.stringify(data));
          send({type:"set_observer_location",lat:s.lat,lon:s.lon});
          send({type:"set_simulation_time",currentTimeIso:s.instant});
        },s);
        await wait(s => Date.parse(window.catalogTest.time) === Date.parse(s.instant) &&
          Math.abs(window.catalogTest.location?.lat-s.lat)<0.0001,s);
        await settled(s);
        await page.evaluate(pose=>window.__terraLab.cameraRig.setPose(pose),s.pose);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        console.log("Constel·lació",group);
        const groupMetrics = {};
        for (const name of scenario.references[group]) {
          const star = await search(name);
          assert(star,"Falta la identitat de "+name);
          const point = await project(star);
          assert(point.x>=0 && point.x<scenario.viewport.width && point.y>=0 && point.y<scenario.viewport.height &&
            point.delta>0,"Fora de camp o sense flux "+group+" "+name+" "+JSON.stringify(point));
          groupMetrics[name] = {delta:point.delta, band:star.photometry.visualOrigin};
        }
        metrics.constellations[group] = groupMetrics;
        await writeFile(resolve(output,label+".json"), JSON.stringify(metrics,null,2)+"\n");
      }
    }
    if (label === "instrumental") {
      const send = data=>page.evaluate(data=>window.catalogTest.ws.send(JSON.stringify({
        observationRevision:window.catalogTest.observation.observationRevision,...data})),data);
      await send({type:"set_observation_mode",mode:"telescope"});
      await wait(()=>window.catalogTest.observation?.mode==="telescope");
      metrics.telescope = await page.evaluate(()=>window.catalogTest.observation.field);
      await page.screenshot({path:resolve(output,"telescopi.png")});
      await send({type:"configure_camera",focalLengthMm:200,exposureSeconds:30,iso:1600,fNumber:2.8});
      await wait(()=>window.catalogTest.observation.camera.focalLengthMm===200);
      await send({type:"set_observation_mode",mode:"camera"});
      await wait(()=>window.catalogTest.observation.mode==="camera" &&
        window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.starCount>0);
      metrics.camera = await page.evaluate(()=>({deep:window.catalogTest.observation.deepCatalog,
        count:window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera").starCount,
        limit:window.catalogTest.observation.photographicPreview.estimatedLimitMagnitude}));
      await page.screenshot({path:resolve(output,"camera-profunda.png")});
      await send({type:"set_observation_mode",mode:"eye"});
      await wait(()=>window.catalogTest.observation.mode==="eye" &&
        !window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera"));
    }
    const resyncStart = performance.now();
    await page.reload();
    await wait(()=>window.catalogTest.packets.some(p=>p.resourceId==="stars:general" && p.verifiedHash));
    const restored = await page.evaluate(()=>window.catalogTest.packets.find(p=>p.resourceId==="stars:general").verifiedHash);
    assert.equal(restored, metrics.hash);
    metrics.resyncMs = performance.now()-resyncStart;
  }
  await writeFile(resolve(output,label+".json"), JSON.stringify(metrics,null,2)+"\n");
  console.log(metrics);
} finally { await browser.close(); }
