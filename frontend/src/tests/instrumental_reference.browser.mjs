// Mateix camp i òptica: una presa llarga contra una sèrie curta.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,output]=process.argv.slice(2);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
 defaultViewport:{width:1440,height:1000}});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.evaluateOnNewDocument(()=>{window.reference={};const Native=window.WebSocket;
  window.WebSocket=class extends Native{constructor(...a){super(...a);window.reference.ws=this;
   this.addEventListener('message',e=>{if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
    if(m.type==='observation_snapshot')window.reference.observation=m;});}
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica la biblioteca');super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
 const send=m=>page.evaluate(m=>window.reference.ws.send(JSON.stringify({observationRevision:window.reference.observation.observationRevision,...m})),m);
 await page.goto(url);await wait(()=>window.__terraLab && window.reference.observation && window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general'));
 await page.addScriptTag({path:new URL('../../.test-dist/photographic_diagnostics.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 await send({type:'configure_camera',selectedProfileId:'camera:canon-90d',focalLengthMm:250,fNumber:4,iso:100,
  exposureSeconds:120,frameCount:1,autoDevelop:false,trackingEnabled:false,frameRotationDeg:0});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.reference.observation.camera.focalLengthMm===250);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:193.2,altitudeDeg:27.7,horizontalFovDeg:9.15,rollDeg:0}));
 const beforeTracking=await page.evaluate(()=>window.reference.observation.deepCatalog.deepQueryRevision);
 await send({type:'configure_camera',trackingEnabled:true});
 await wait(r=>window.reference.observation.deepCatalog.state==='ready' &&
  window.reference.observation.deepCatalog.deepQueryRevision>r,beforeTracking);
 const capture=()=>page.evaluate(()=>({observation:window.reference.observation,
  counts:window.inspectPhotographicField(window.__terraLab,window.reference.observation),
  image:window.__terraLab.sceneHost.getCameraImageMetrics()}));
 const long=await capture();await page.screenshot({path:resolve(output,'250mm-presa-120s.png')});
 const revision=long.observation.deepCatalog.deepQueryRevision;
 await send({type:'configure_camera',exposureSeconds:20,frameCount:6});
 await wait(r=>window.reference.observation.deepCatalog.state==='ready' &&
  window.reference.observation.deepCatalog.deepQueryRevision>r,revision);
 const stack=await capture();await page.screenshot({path:resolve(output,'250mm-sis-preses.png')});
 const a=long.observation.photographicPreview,b=stack.observation.photographicPreview;
 assert.equal(a.integrationSeconds,b.integrationSeconds);assert.ok(Math.abs(a.skyElectronsPerPixel/b.skyElectronsPerPixel-6)<1e-8);
 assert.equal(a.sensorSaturationElectrons,b.sensorSaturationElectrons);assert.deepEqual(errors,[]);
 await writeFile(resolve(output,'250mm-referencia.json'),JSON.stringify({long,stack,errors},null,2)+'\n');
 console.log(JSON.stringify({long:long.counts,stack:stack.counts,image:stack.image,errors}));
}finally{await browser.close();}
