// Dues vistes reals amb configuració científica comuna i cons diferents.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,output]=process.argv.slice(2),browsers=[];
async function open(engine){
 const firefox=engine==='firefox',browser=await puppeteer.launch({browser:firefox?'firefox':'chrome',headless:true,
  executablePath:firefox?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',defaultViewport:{width:1280,height:900}});
 browsers.push(browser);const page=await browser.newPage();
 await page.evaluateOnNewDocument(()=>{window.views={ids:[],metadata:[],picks:[],errors:[],requests:[]};const Native=window.WebSocket;
  window.WebSocket=class extends Native {constructor(...a){super(...a);window.views.ws=this;
   this.addEventListener('message',e=>{
    if(typeof e.data==='string'){const m=JSON.parse(e.data);
     if(m.type==='handshake_ack'){window.views.ids.push(m.sessionId);window.views.id=m.sessionId;}
     if(m.type==='observation_snapshot'){window.views.observation=m;if(m.viewId)window.views.depth=m;}
     if(m.type==='star_pick_resolved')window.views.picks.push(m);
     if(m.type==='star_catalog_status')window.views.catalog=m;
    }else if(e.data instanceof ArrayBuffer){const n=new DataView(e.data).getUint32(0,true);
     const m=JSON.parse(new TextDecoder().decode(new Uint8Array(e.data,4,n)));if(m.role==='deep_tile')window.views.metadata.push(m);}
   });}
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica la biblioteca');
    if(m.type==='request_camera_depth')window.views.requests.push(m);super.send(s);}
  };});
 page.on('pageerror',e=>{throw e;});await page.goto(url);
 await page.waitForFunction(()=>window.__terraLab && window.views.observation && window.views.id,{timeout:60000});return page;
}
const send=(p,m)=>p.evaluate(m=>window.views.ws.send(JSON.stringify({observationRevision:window.views.observation.observationRevision,...m})),m);
async function point(p,azimuthDeg){
 await p.evaluate(async az=>{
  window.__terraLab.cameraRig.setPose({azimuthDeg:az,altitudeDeg:45,horizontalFovDeg:.152,rollDeg:0});
  // Esperar l'actualització de la transformació visual abans de comparar-la
  // amb la consulta: una evaluate immediata encara pot veure el frame antic.
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 },azimuthDeg);
 await p.waitForFunction(()=>{
  const s=window.views,entry=window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera'),q=s.requests.at(-1),m=s.metadata.at(-1);
  if(!entry||!q||!m||m.viewId!==s.id||m.deepQueryRevision!==q.deepQueryRevision||entry.version!==m.version)return false;
  const anchor=window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general').material.uniforms.u_equatorialViewAnchor.value;
  const ra=(Math.atan2(anchor.y,anchor.x)*180/Math.PI+360)%360,dec=Math.asin(anchor.z)*180/Math.PI;
  return Math.abs(ra-q.raDeg)<.001 && Math.abs(dec-q.decDeg)<.001;
 },{timeout:15000}).catch(async error=>{
  console.error(JSON.stringify(await p.evaluate(()=>({id:window.views.id,ids:window.views.ids,
   requests:window.views.requests,metadata:window.views.metadata.map(m=>({id:m.resourceId,owner:m.viewId,revision:m.deepQueryRevision})),
   depth:window.views.depth,pose:window.__terraLab.cameraRig.pose(),
   resources:[...window.__terraLab.sceneHost.getStarFieldRenderer().getResources().values()].map(e=>({id:e.resourceId,version:e.version,count:e.starCount})),
   anchor:window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general')?.material.uniforms.u_equatorialViewAnchor.value.toArray()}))));
  throw error;
 });
 return p.evaluate(()=>{const e=window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera');
  return {id:window.views.id,resourceId:e.resourceId,version:e.version,count:e.starCount,
   metadataOwner:window.views.metadata.at(-1).viewId,pose:window.__terraLab.cameraRig.pose(),query:window.views.requests.at(-1)};});
}
try{
 const a=await open('chrome');
 await send(a,{type:'set_time_playing',enabled:false});await send(a,{type:'set_observation_mode',mode:'eye'});
 await send(a,{type:'set_simulation_time',currentTimeIso:'2026-02-12T19:21:00Z'});
 await send(a,{type:'set_star_catalog_mode',mode:'combined'});
 await send(a,{type:'configure_camera',focalLengthMm:10000,fNumber:1.8,iso:800,exposureSeconds:500,trackingEnabled:false});
 await send(a,{type:'set_observation_mode',mode:'camera'});
 await a.waitForFunction(()=>window.views.observation.mode==='camera'&&!window.views.observation.camera.trackingEnabled,{timeout:60000});
 await a.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 const firstA=await point(a,250),b=await open('firefox');
 const firstB=await point(b,120);
 assert.equal(firstA.pose.azimuthDeg,250);assert.equal(firstA.pose.horizontalFovDeg,.152);
 assert.equal(firstB.pose.azimuthDeg,120);assert.equal(firstB.pose.horizontalFovDeg,.152);
 for(const [p,reference] of [[a,firstA],[b,firstB]])await p.waitForFunction(count=>
  window.views.catalog.deepResidentCount===count,{timeout:10000},reference.count);
 assert.notEqual(firstA.id,firstB.id);assert.notEqual(firstA.resourceId,firstB.resourceId);
 const stableA=await a.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera').version);
 assert.equal(await a.evaluate(()=>window.__terraLab.cameraRig.pose().azimuthDeg),250,'entrar una vista no mou l’objectiu de l’altra');
 assert.equal(stableA,firstA.version,'obrir i consultar la segona vista no substitueix el con de la primera');
 await point(b,140);
 assert.equal(await a.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera').version),firstA.version);
 for(const p of [a,b]){
  const state=await p.evaluate(()=>({ids:window.views.ids,foreign:window.views.metadata.filter(m=>m.viewId!==window.views.id).length}));
  assert.equal(state.ids.length,1);assert.equal(state.foreign,0);
 }
 const pick=async(p,ref,requestId)=>{
  await send(p,{type:'resolve_star_pick',requestId,generation:1,resourceId:ref.resourceId,resourceVersion:ref.version,catalogIndex:0,purpose:'hover'});
  await p.waitForFunction(id=>window.views.picks.some(m=>m.requestId===id),{timeout:10000},requestId);
  return p.evaluate(id=>window.views.picks.find(m=>m.requestId===id),requestId);
 };
 const currentB=await b.evaluate(()=>{const e=window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera');return {resourceId:e.resourceId,version:e.version};});
 const [pickA,pickB]=await Promise.all([pick(a,firstA,'same-id'),pick(b,currentB,'same-id')]);
 assert.equal(pickA.status,'ok');assert.equal(pickB.status,'ok');
 assert.equal(pickA.star.resourceId,firstA.resourceId);assert.equal(pickB.star.resourceId,currentB.resourceId);
 await b.close();let retired;
 for(let i=0;i<20;i++){retired=await pick(a,currentB,`retired-${i}`);if(retired.status==='missing')break;await a.evaluate(()=>new Promise(r=>setTimeout(r,50)));}
 assert.equal(retired.status,'missing','desconnectar retira la taula de picking del propietari');
 const b2=await open('firefox'),reconnected=await point(b2,120);
 assert.notEqual(reconnected.id,firstB.id);
 assert.equal(await a.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera').version),firstA.version);
 // Reconnexió del mateix controlador: reté l'escena i adquireix un propietari nou.
 await b2.evaluate(()=>window.views.ws.close());
 await b2.waitForFunction(old=>window.views.id!==old,{timeout:15000},reconnected.id);
 const socketReconnected=await point(b2,160);
 assert.notEqual(socketReconnected.id,reconnected.id);
 assert.equal(await a.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera').version),firstA.version);
 assert.equal((await pick(a,reconnected,'retired-reconnect')).status,'missing');
 await send(a,{type:'set_star_catalog_mode',mode:'simbad'});
 for(const p of [a,b2])await p.waitForFunction(()=>!window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:deep:camera'),{timeout:60000});
 await send(a,{type:'set_star_catalog_mode',mode:'combined'});
 const restoredA=await point(a,250),restoredB=await point(b2,120);
 assert.ok(restoredA.count>0 && restoredB.count>0);
 const result={firstA,firstB,reconnected,socketReconnected,restoredA,restoredB,picking:true,cleanup:true,localCounts:true,foreignResources:0};
 await writeFile(resolve(output,'dues-vistes.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{for(const browser of browsers)await browser.close();}
