// Camp real de les Plèiades: identitat, resposta estel·lar i anotacions NGC.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,label='despres',output='../docs/evidencies/pas19.1/pleiades',engine='chrome']=process.argv.slice(2);
await mkdir(output,{recursive:true});
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',
 defaultViewport:{width:1440,height:1000}});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.evaluateOnNewDocument(()=>{window.pleiades={};const Native=window.WebSocket;
  window.WebSocket=class extends Native{constructor(...a){super(...a);window.pleiades.ws=this;
   this.addEventListener('message',e=>{if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
    if(m.type==='observation_snapshot')window.pleiades.observation=m;
    if(m.type==='temporal_scene_state'&&m.authority==='authoritative')window.pleiades.time=m.simulationTime;});}
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica la biblioteca');super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
 const send=m=>page.evaluate(m=>window.pleiades.ws.send(JSON.stringify({observationRevision:window.pleiades.observation.observationRevision,...m})),m);
 await page.goto(url);await wait(()=>window.__terraLab&&window.pleiades.observation&&window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general'));
 await send({type:'set_time_playing',enabled:false});await send({type:'set_simulation_time',currentTimeIso:'2026-12-02T19:35:20Z'});
 await wait(()=>window.pleiades.time?.startsWith('2026-12-02T19:35:20'));
 await send({type:'set_star_catalog_mode',mode:'combined'});
 await send({type:'set_light_pollution_enabled',enabled:true});await send({type:'set_light_pollution_mode',mode:'bortle'});
 await send({type:'set_bortle_class',bortleClass:4});
 await send({type:'configure_camera',selectedProfileId:'camera:aps-c',focalLengthMm:250,fNumber:4,iso:800,
  exposureSeconds:120,frameCount:20,autoDevelop:false,trackingEnabled:false,frameRotationDeg:0});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.pleiades.observation.mode==='camera'&&window.pleiades.observation.camera.iso===800);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 const revision=await page.evaluate(()=>window.pleiades.observation.deepCatalog.deepQueryRevision);
 await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,e=host.getStarFieldRenderer().getResource('stars:general');
  const ra=56.8711523*Math.PI/180,dec=24.1051357*Math.PI/180,v=host.camera.position.clone()
   .set(Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec)).applyMatrix3(e.material.uniforms.u_equatorialToENUMatrix.value);
  window.__terraLab.cameraRig.setPose({azimuthDeg:(Math.atan2(v.x,-v.z)*180/Math.PI+360)%360,altitudeDeg:Math.asin(v.y)*180/Math.PI,horizontalFovDeg:7.56,rollDeg:0});
 });
 await send({type:'configure_camera',trackingEnabled:true});
 await wait(r=>window.pleiades.observation.deepCatalog.state==='ready'&&window.pleiades.observation.deepCatalog.deepQueryRevision>r,revision);
 const state=await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,entry=host.getStarFieldRenderer().getResource('stars:general');
  host.renderFrame();
  const field=host.getStarFieldRenderer(),u=entry.material.uniforms;
  const gl=host.renderer.getContext(),read=()=>{host.renderFrame();const p=new Uint8Array(41*41*4);
   gl.readPixels(Math.floor(gl.drawingBufferWidth/2)-20,Math.floor(gl.drawingBufferHeight/2)-20,41,41,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
  const on=read();field.setVisible(false);const off=read();field.setVisible(true);host.renderFrame();
  const signal=Array.from(on, (v,i)=>Math.max(0,v-off[i]));
  const photometry={signalZero:u.u_photoSignalZero.value,sigma:u.u_photoSigmaCss.value,cap:u.u_photoSaturationCss.value,
   q:u.u_photoSensorBlurRatio.value,photographic:u.u_photographic.value,
   magnitude:entry.geometry.getAttribute('visualMagnitude').getX(128),color:[...entry.geometry.getAttribute('color').array.slice(128*3,128*3+3)],
   pointVisible:entry.points.visible,parentVisible:entry.points.parent.visible,maxSignal:Math.max(...signal),sumSignal:signal.reduce((a,b)=>a+b,0)};
  const stars=[];for(let i=0;i<entry.starCount;i++){
   const v=host.camera.position.clone().fromArray(entry.equatorialPositions,i*3);
   const ra=(Math.atan2(v.y,v.x)*180/Math.PI+360)%360,dec=Math.asin(v.z)*180/Math.PI;
   if(ra<56||ra>58||dec<23.8||dec>24.9||entry.visualMagnitudesArray[i]>6)continue;
   v.applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value).multiplyScalar(1e6).add(host.camera.position).project(host.camera);
   stars.push({index:i,V:entry.visualMagnitudesArray[i],ndc:[v.x,v.y]});
  }
  return {stars,photometry,observation:window.pleiades.observation,pose:window.__terraLab.cameraRig.pose(),image:host.getCameraImageMetrics()};
 });
 await page.evaluate(()=>window.__terraLab.sceneHost.getDeepSkyRenderer().setVisible(false));
 await page.screenshot({path:resolve(output,`${label}-${engine}-estrelles.png`)});
 await page.evaluate(()=>window.__terraLab.sceneHost.getDeepSkyRenderer().setVisible(true));
 await page.screenshot({path:resolve(output,`${label}-${engine}-ngc.png`)});
 await send({type:'configure_camera',autoDevelop:true});await wait(()=>window.pleiades.observation.camera.autoDevelop);
 await page.screenshot({path:resolve(output,`${label}-${engine}-ngc-revelat.png`)});
 await page.evaluate(()=>window.__terraLab.cameraRig.zoomTo(1.22));
 await page.screenshot({path:resolve(output,`${label}-${engine}-zoom.png`)});
 await writeFile(resolve(output,`${label}-${engine}.json`),JSON.stringify({state,errors},null,2)+'\n');
 console.log(JSON.stringify({stars:state.stars,photometry:state.photometry,depth:state.observation.deepCatalog,errors}));
 assert.ok(state.stars.some(s=>Math.abs(s.V-2.87)<.001));assert.ok(state.stars.length>=10);assert.deepEqual(errors,[]);
}finally{await browser.close();}
