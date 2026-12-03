// Diagnòstic de la capa real: càrrega, shader, orientació i resposta a captura.
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,output='docs/evidencies/pas19.1']=process.argv.slice(2);
await mkdir(output,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
 defaultViewport:{width:1440,height:1000}});
try{
 const page=await browser.newPage(),errors=[],failed=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('requestfailed',r=>failed.push({url:r.url(),error:r.failure()?.errorText}));
 await page.evaluateOnNewDocument(()=>{window.diffuse={};const Native=window.WebSocket;
  window.WebSocket=class extends Native{constructor(...a){super(...a);window.diffuse.ws=this;this.addEventListener('message',e=>{
   if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
   if(m.type==='observation_snapshot')window.diffuse.observation=m;
   if(m.type==='resource_catalog_snapshot')window.diffuse.catalog=m;
   if(m.type==='temporal_scene_state' && m.authority==='authoritative')window.diffuse.time=m.simulationTime;
  });}
  send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica la biblioteca');super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:180000},arg);
 const send=m=>page.evaluate(m=>window.diffuse.ws.send(JSON.stringify({observationRevision:window.diffuse.observation.observationRevision,...m})),m);
 await page.goto(url);await wait(()=>window.__terraLab && window.diffuse.observation && window.diffuse.catalog);
 await page.addScriptTag({path:new URL('../../.test-dist/photographic_diagnostics.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 await send({type:'set_time_playing',enabled:false});await send({type:'set_simulation_time',currentTimeIso:'2024-07-26T22:30:00Z'});
 await wait(()=>window.diffuse.time?.startsWith('2024-07-26T22:30:00'));
 await send({type:'set_light_pollution_enabled',enabled:true});await send({type:'set_light_pollution_mode',mode:'bortle'});
 await send({type:'set_bortle_class',bortleClass:1});
 await send({type:'configure_camera',selectedProfileId:'camera:canon-90d',focalLengthMm:14,fNumber:2.8,iso:3200,
  exposureSeconds:20,frameCount:1,autoDevelop:false,trackingEnabled:false,frameRotationDeg:0});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.diffuse.observation.camera.focalLengthMm===14&&window.diffuse.observation.mode==='camera');
 await wait(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general'));
 // El salt de data interpola la transformació visual durant un segon.
 // Fixar l'objectiu abans d'acabar-lo apuntava el camp sota l'horitzó.
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 const beforePoint=await page.evaluate(()=>window.diffuse.observation.deepCatalog.deepQueryRevision);
 await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,e=host.getStarFieldRenderer().getResource('stars:general');
  const ra=271*Math.PI/180,dec=-20*Math.PI/180,v=host.camera.position.clone().set(Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec))
   .applyMatrix3(e.material.uniforms.u_equatorialToENUMatrix.value);
  window.__terraLab.cameraRig.setPose({azimuthDeg:(Math.atan2(v.x,-v.z)*180/Math.PI+360)%360,altitudeDeg:Math.asin(v.y)*180/Math.PI,horizontalFovDeg:100,rollDeg:0});
 });
 await wait(()=>window.__terraLab.sceneHost.getGalacticSkyRenderer().metrics().diffuseTextureLoadCount>0);
 await wait(revision=>window.diffuse.observation.deepCatalog.state==='ready' &&
   window.diffuse.observation.deepCatalog.deepQueryRevision>revision,beforePoint);
 const automatic=await page.evaluate(()=>window.__terraLab.sceneHost.getGalacticSkyRenderer().metrics());
 const state=await page.evaluate(()=>({diffuseResource:{
  descriptor:window.diffuse.catalog.descriptors.find(d=>d.id==='sky.milky_way.diffuse'),
  installation:window.diffuse.catalog.installedStates['sky.milky_way.diffuse::eso-diffuse-3k']},
  metrics:window.__terraLab.sceneHost.getGalacticSkyRenderer().metrics(),
  visibility:window.__terraLab.sceneHost.getGalacticSkyRenderer().getLayerVisibility(),observation:window.diffuse.observation,
  counts:window.inspectPhotographicField(window.__terraLab,window.diffuse.observation),
  credit:document.querySelector('.observation-hud')?.innerText}));
 await page.screenshot({path:resolve(output,'via-lactia-natural.png')});
 const revision=state.observation.deepCatalog.deepQueryRevision;
 await send({type:'configure_camera',frameCount:16,autoDevelop:true});
 await wait(()=>window.diffuse.observation.camera.frameCount===16);
 await wait(revision=>window.diffuse.observation.deepCatalog.state==='ready' &&
   window.diffuse.observation.deepCatalog.deepQueryRevision>revision,revision);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,500)));
 await page.screenshot({path:resolve(output,'via-lactia-apilada-revelada.png')});
 const stacked=await page.evaluate(()=>({counts:window.inspectPhotographicField(window.__terraLab,window.diffuse.observation),observation:window.diffuse.observation}));
 await writeFile(resolve(output,'via-lactia.json'),JSON.stringify({state,stacked,automatic,errors,failed},null,2)+'\n');
 console.log(JSON.stringify({metrics:state.metrics,counts:state.counts,stacked:stacked.counts,visibility:state.visibility,credit:state.credit,errors,failed}));
 assert.deepEqual(errors,[]);assert.ok(state.credit.includes('ESO/S. Brunier'));
 assert.ok(state.counts.aboveHorizon>0 && state.counts.snr5>0,'la fixture ha d’apuntar sobre l’horitzó');
 assert.ok(automatic.diffuseTextureLoadCount>0 && state.visibility.diffuseVisible,'la càrrega automàtica ha de mostrar el fons');
}finally{await browser.close();}
