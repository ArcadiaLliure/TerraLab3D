// Seguiment sideral, renovació i zoom amb la vertical real i dades locals.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,engine,label,output]=process.argv.slice(2);
await mkdir(output,{recursive:true});
const firefox=engine==='firefox';
const browser=await puppeteer.launch({browser:firefox?'firefox':'chrome',headless:true,
 executablePath:firefox?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',
 defaultViewport:{width:1280,height:900}});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error' && /shader/i.test(m.text())) errors.push(m.text());});
 await page.evaluateOnNewDocument(()=>{window.continuity={requests:[]};const Native=window.WebSocket;
  window.WebSocket=class extends Native {constructor(...a){super(...a);window.continuity.ws=this;
   this.addEventListener('message',e=>{if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
    if(m.type==='observation_snapshot')window.continuity.observation=m;
    if(m.type==='temporal_scene_state' && m.authority==='authoritative')window.continuity.time=m.simulationTime;
   });}
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('Adquisició no autoritzada en aquesta prova');
    if(m.type==='request_camera_depth')window.continuity.requests.push(m);super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
 const send=m=>page.evaluate(m=>window.continuity.ws.send(JSON.stringify({observationRevision:window.continuity.observation?.observationRevision??0,...m})),m);
 await page.goto(url);await wait(()=>window.__terraLab && window.continuity.observation);
 await send({type:'set_time_playing',enabled:false});await send({type:'set_observation_mode',mode:'eye'});
 await send({type:'set_simulation_time',currentTimeIso:'2026-02-12T19:21:00Z'});
 await send({type:'set_star_catalog_mode',mode:'combined'});await send({type:'set_bortle_class',bortleClass:1});
 await send({type:'set_light_pollution_mode',mode:'bortle'});await send({type:'set_light_pollution_enabled',enabled:true});
 await send({type:'set_atmosphere_enabled',enabled:true});
 await wait(()=>window.continuity.time?.startsWith('2026-02-12T19:21:00'));
 await send({type:'configure_camera',focalLengthMm:10000,fNumber:1.8,iso:800,exposureSeconds:500,trackingEnabled:false});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.continuity.observation.mode==='camera' && !window.continuity.observation.camera.trackingEnabled && window.continuity.observation.camera.focalLengthMm===10000);
 // El salt temporal interpola el marc visual; fixar l'enquadrament quan acaba.
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:250.4,altitudeDeg:51.3,horizontalFovDeg:.152,rollDeg:0}));
 const previous=await page.evaluate(()=>({revision:window.continuity.observation.deepCatalog.deepQueryRevision,
   version:window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera')?.version}));
 await send({type:'configure_camera',trackingEnabled:true});
 await wait(previous=>window.continuity.observation.camera.trackingEnabled && window.continuity.observation.deepCatalog.state==='ready' &&
  window.continuity.observation.deepCatalog.deepQueryRevision>previous.revision &&
  window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera')?.starCount>0 &&
  window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera')?.version!==previous.version,previous);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 await page.screenshot({path:resolve(output,`${label}-${engine}-camp-estret.png`)});
 const initial=await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,entry=host.getStarFieldRenderer().getResource('stars:deep:camera'),v=host.camera.position.clone();
  let best=Infinity,index=0;
  for(let i=0;i<entry.starCount;i++){
   v.fromArray(entry.equatorialPositions,i*3).applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value)
    .multiplyScalar(1e6).add(host.camera.position).project(host.camera);
   const d=v.x*v.x+v.y*v.y;if(d<best){best=d;index=i;}
  }
  window.continuity.star=Array.from(entry.equatorialPositions.slice(index*3,index*3+3));
  return {pose:window.__terraLab.cameraRig.pose(),count:entry.starCount,star:window.continuity.star,
   observation:window.continuity.observation,requestCount:window.continuity.requests.length};
 });
 await send({type:'set_time_rate',rate:60});await send({type:'set_time_playing',enabled:true});
 const tracking=await page.evaluate(async()=>{
  const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),v=host.camera.position.clone(),samples=[];
  const gl=host.renderer.getContext(),dpr=host.renderer.getPixelRatio();let patchX=0,patchY=0;
  const centroid=()=>{
   const read=()=>{host.renderFrame();const p=new Uint8Array(21*21*4);gl.readPixels(patchX,patchY,21,21,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
   const on=read();let off;try{field.setVisible(false);off=read();}finally{field.setVisible(true);host.renderFrame();}
   let sum=0,x=0,y=0;
   for(let i=0;i<21*21;i++){const j=i*4,w=Math.max(0,on[j]-off[j],on[j+1]-off[j+1],on[j+2]-off[j+2]);sum+=w;x+=(i%21+.5)*w;y+=(Math.floor(i/21)+.5)*w;}
   return sum?{signal:sum,x:(patchX+x/sum)/dpr,y:(patchY+y/sum)/dpr}:null;
  };
  let firstGpu=null;
  const begin=performance.now();while(performance.now()-begin<6500){await new Promise(r=>requestAnimationFrame(r));
   const general=field.getResource('stars:general'),deep=field.getResource('stars:deep:camera');
   v.fromArray(window.continuity.star).applyMatrix3(general.material.uniforms.u_equatorialToENUMatrix.value)
    .multiplyScalar(1e6).add(host.camera.position).project(host.camera);
   if(!samples.length){patchX=Math.floor((v.x+1)*gl.drawingBufferWidth/2)-10;patchY=Math.floor((v.y+1)*gl.drawingBufferHeight/2)-10;firstGpu=centroid();}
   samples.push({x:v.x*host.renderer.domElement.clientWidth/2,y:v.y*host.renderer.domElement.clientHeight/2,
    present:!!deep,count:deep?.starCount??0});
  }
  const lastGpu=centroid(),gpuDrift=firstGpu&&lastGpu?Math.hypot(firstGpu.x-lastGpu.x,firstGpu.y-lastGpu.y):null;
  const first=samples[0];return {frames:samples.length,absent:samples.filter(s=>!s.present).length,gpu:{before:firstGpu,after:lastGpu,driftPx:gpuDrift},
   driftPx:Math.max(...samples.map(s=>Math.hypot(s.x-first.x,s.y-first.y))),pose:window.__terraLab.cameraRig.pose(),
   requestCount:window.continuity.requests.length};
 });
 await send({type:'set_time_playing',enabled:false});
 await send({type:'set_time_rate',rate:1});
 const zoom=await page.evaluate(async()=>{
  const app=window.__terraLab,field=app.sceneHost.getStarFieldRenderer();let absent=0;
  const startRequests=window.continuity.requests.length;
  for(const fov of [.10,.20,.12,.25,.152]){
   app.cameraRig.zoomTo(fov);
   for(let i=0;i<12;i++){await new Promise(r=>requestAnimationFrame(r));if(!field.getResource('stars:deep:camera'))absent++;}
  }
  return {absent,requests:window.continuity.requests.length-startRequests};
 });
 // Renovació instrumental: mantenir el recurs antic mentre arriba el nou.
 const oldVersion=await page.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera').version);
 await page.evaluate(()=>{window.continuity.renew={frames:0,absent:0,run:true};
  const sample=()=>{const s=window.continuity.renew;if(!s.run)return;s.frames++;
   if(!window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera'))s.absent++;requestAnimationFrame(sample);};requestAnimationFrame(sample);});
 await send({type:'configure_camera',focalLengthMm:8000});
 await wait(version=>window.continuity.observation.camera.focalLengthMm===8000 && window.continuity.observation.deepCatalog.state==='ready' &&
  window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera')?.version!==version,oldVersion);
 const renewal=await page.evaluate(()=>{const s=window.continuity.renew;s.run=false;return {frames:s.frames,absent:s.absent};});
 await send({type:'configure_camera',trackingEnabled:false});
 await wait(()=>!window.continuity.observation.camera.trackingEnabled);
 await send({type:'set_time_playing',enabled:true});
 const fixed=await page.evaluate(async()=>{
  const app=window.__terraLab,start=app.cameraRig.pose(),requests=window.continuity.requests.length,begin=performance.now();
  let absent=0,frames=0;while(performance.now()-begin<12000){await new Promise(r=>requestAnimationFrame(r));frames++;
   if(!app.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera'))absent++;}
  return {frames,absent,start,end:app.cameraRig.pose(),requests:window.continuity.requests.length-requests};
 });
 await send({type:'set_time_playing',enabled:false});
 const image=await page.evaluate(()=>window.__terraLab.sceneHost.getCameraImageMetrics?.()??null);
 const result={engine,label,version:await page.title(),initial,tracking,zoom,renewal,fixed,image,errors};
 await writeFile(resolve(output,`${label}-${engine}.json`),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({engine,tracking,zoom,renewal,fixed,errors}));
 if(!label.startsWith('abans')){
  assert.equal(tracking.absent,0);assert.ok(tracking.driftPx<.5,'el camp sideral ha de romandre fix dins de mig píxel');
  assert.ok(tracking.gpu.driftPx!==null && tracking.gpu.driftPx<.5,'el centroide llegit del framebuffer també queda fix');
  assert.equal(zoom.absent,0);assert.equal(zoom.requests,0);assert.equal(renewal.absent,0);assert.equal(fixed.absent,0);
  assert.ok(fixed.requests>0,'la muntura fixa renova el con quan el cel es desplaça');
  assert.equal(fixed.start.azimuthDeg,fixed.end.azimuthDeg);assert.equal(fixed.start.altitudeDeg,fixed.end.altitudeDeg);assert.equal(fixed.start.rollDeg,fixed.end.rollDeg);
  assert.deepEqual(errors,[]);
 }
}finally{await browser.close();}
