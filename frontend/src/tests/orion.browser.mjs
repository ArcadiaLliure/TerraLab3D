// Camp fix M42–Running Man: mateix catàleg, òptica i soroll abans/després.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';

const [url, label='despres', output='../docs/evidencies/pas19.1/orio', engine='chrome']=process.argv.slice(2);
await mkdir(output,{recursive:true});
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',
 defaultViewport:{width:1440,height:1000}});
try {
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.evaluateOnNewDocument(()=>{
  window.orion={};const Native=window.WebSocket;
  window.WebSocket=class extends Native {
   constructor(...args){super(...args);window.orion.ws=this;
    this.addEventListener('message',e=>{
     if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
     if(m.type==='observation_snapshot')window.orion.observation=m;
     if(m.type==='temporal_scene_state'&&m.authority==='authoritative')window.orion.time=m.simulationTime;
    });
   }
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica la biblioteca');super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
 const send=m=>page.evaluate(m=>window.orion.ws.send(JSON.stringify({observationRevision:window.orion.observation.observationRevision,...m})),m);
 await page.goto(url);
 await wait(()=>window.orion.observation&&window.__terraLab?.sceneHost.getStarFieldRenderer().getResource('stars:general'));
 await send({type:'set_time_playing',enabled:false});
 await send({type:'set_simulation_time',currentTimeIso:'2026-12-02T21:00:00Z'});
 await wait(()=>window.orion.time?.startsWith('2026-12-02T21:00:00'));
 await send({type:'set_star_catalog_mode',mode:'combined'});
 await send({type:'set_light_pollution_enabled',enabled:true});
 await send({type:'set_light_pollution_mode',mode:'bortle'});
 await send({type:'set_bortle_class',bortleClass:4});
 await send({type:'configure_camera',selectedProfileId:'camera:aps-c',focalLengthMm:729.574084413184,
  fNumber:1.8,iso:800,exposureSeconds:30,frameCount:29,autoDevelop:true,trackingEnabled:false,frameRotationDeg:0});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.orion.observation.mode==='camera'&&window.orion.observation.camera.frameCount===29);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 const revision=await page.evaluate(()=>window.orion.observation.deepCatalog.deepQueryRevision);
 await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,entry=host.getStarFieldRenderer().getResource('stars:general');
  // Centre del camp entre M42 i NGC 1977, en ICRS; no s'afegeix cap imatge al cel.
  const ra=83.82*Math.PI/180,dec=-5.15*Math.PI/180;
  const v=host.camera.position.clone().set(Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec))
   .applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value);
  window.__terraLab.cameraRig.setPose({azimuthDeg:(Math.atan2(v.x,-v.z)*180/Math.PI+360)%360,
   altitudeDeg:Math.asin(v.y)*180/Math.PI,horizontalFovDeg:2.6,rollDeg:0});
  host.getDeepSkyRenderer().setVisible(false);
  host.getGalacticSkyRenderer().setMilkyWayVisible(true);
  host.getGalacticSkyRenderer().setPlanckDustVisible(false);
 });
 await send({type:'configure_camera',trackingEnabled:true});
 await wait(r=>window.orion.observation.deepCatalog.state==='ready'&&window.orion.observation.deepCatalog.deepQueryRevision>r,revision);
 const samples=[];
 for(const develop of [true,false]) {
  if(!develop)await send({type:'configure_camera',autoDevelop:develop});
  await wait(v=>window.orion.observation.camera.autoDevelop===v&&window.orion.observation.deepCatalog.state==='ready',develop);
  const sample=JSON.parse(await page.evaluate(()=>{
   const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),gl=host.renderer.getContext();
   const read=()=>{
    host.renderFrame();const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,p=new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
    // ROI interior al sensor, lluny del marc i del HUD; mateix camp angular.
    const values=[];let rgb=[0,0,0];
    for(let y=Math.floor(h*.3);y<h*.7;y++)for(let x=Math.floor(w*.3);x<w*.7;x++){
     const i=(y*w+x)*4;values.push(.2126*p[i]+.7152*p[i+1]+.0722*p[i+2]);
     for(let c=0;c<3;c++)rgb[c]+=p[i+c];
    }
    values.sort((a,b)=>a-b);const n=values.length,mean=values.reduce((a,b)=>a+b)/n;
    return {p10:values[Math.floor(n*.1)],median:values[Math.floor(n*.5)],p90:values[Math.floor(n*.9)],
     p99:values[Math.floor(n*.99)],mean,sigma:Math.sqrt(values.reduce((a,b)=>a+(b-mean)**2,0)/n),
     rgbMean:rgb.map(v=>v/n)};
   };
   const full=read();field.setVisible(false);const background=read();field.setVisible(true);host.renderFrame();
   const stars=[];for(const entry of field.getResources().values())for(let i=0;i<entry.starCount;i++){
    if(entry.visualMagnitudesArray[i]>9)continue;
    const eq=host.camera.position.clone().fromArray(entry.equatorialPositions,i*3);
    const ra=(Math.atan2(eq.y,eq.x)*180/Math.PI+360)%360,dec=Math.asin(eq.z)*180/Math.PI;
    if(ra<82.5||ra>85||dec<-6||dec>-4.3)continue;
    const v=eq.clone().applyMatrix3(entry.material.uniforms.u_equatorialToENUMatrix.value)
     .multiplyScalar(1e6).add(host.camera.position).project(host.camera);
    stars.push({resource:entry.resourceId,index:i,V:entry.visualMagnitudesArray[i],ra,dec,ndc:[v.x,v.y]});
   }
   return JSON.stringify({full,background,stars,observation:window.orion.observation,
    pose:window.__terraLab.cameraRig.pose(),image:host.getCameraImageMetrics()});
  }));
  samples.push({develop,...sample});
  await page.screenshot({path:resolve(output,`${label}-${engine}-${develop?'revelat':'lineal'}.png`)});
 }
 // L'evidència publicada conserva recomptes i una empremta, no un extracte Gaia.
 const report=samples.map(({stars,...sample})=>({...sample,auditedBrightSources:stars.length,
  brightSourcesSha256:createHash('sha256').update(JSON.stringify(stars)).digest('hex')}));
 await writeFile(resolve(output,`${label}-${engine}.json`),JSON.stringify({samples:report,errors},null,2)+'\n');
 console.log(JSON.stringify({label,engine,samples:samples.map(s=>({develop:s.develop,full:s.full,background:s.background,
  stars:s.stars.length,depth:s.observation.deepCatalog})),errors}));
 assert.deepEqual(errors,[]);assert.ok(samples[0].stars.length>10);
 assert.deepEqual(samples[0].stars,samples[1].stars,'el revelat no altera les fonts ni les posicions');
} finally {await browser.close();}
