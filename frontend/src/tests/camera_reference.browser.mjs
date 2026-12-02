// Mateix camp i configuració als dos navegadors, sense baixades ni moviment del cursor.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import puppeteer from "puppeteer";
const [url,engine,label,output]=process.argv.slice(2);
await mkdir(output,{recursive:true});
const firefox=engine==="firefox";
const browser=await puppeteer.launch({browser:firefox?"firefox":"chrome",
  executablePath:firefox?"C:/Program Files/Mozilla Firefox/firefox.exe":"C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,defaultViewport:{width:1280,height:850},args:firefox?[]:["--enable-unsafe-swiftshader"]});
try {
 const page=await browser.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error' && /shader/i.test(m.text())) errors.push(m.text());});
 await page.evaluateOnNewDocument(()=>{
  window.cameraTest={requests:[]};const Native=window.WebSocket;
  window.WebSocket=class extends Native {constructor(...args){super(...args);window.cameraTest.ws=this;
   this.addEventListener("message",e=>{if(typeof e.data!=="string") return;const m=JSON.parse(e.data);
    if(m.type==="observation_snapshot") window.cameraTest.observation=m;
    if(m.type==="star_catalog_status") window.cameraTest.catalog=m;
    if(m.type==="sky_environment_snapshot") window.cameraTest.sky=m;
    if(m.type==="temporal_scene_state" && m.authority==="authoritative") {window.cameraTest.time=m.simulationTime;window.cameraTest.sky=m.skyEnvironment;}
   });}
   send(data){const m=JSON.parse(data);if(["request_resource_download","delete_resource"].includes(m.type)) throw Error("No es poden modificar dades");
    if(["configure_camera","request_camera_depth","cancel_camera_depth"].includes(m.type)) window.cameraTest.requests.push(m);super.send(data);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:90000},arg);
 const send=data=>page.evaluate(data=>window.cameraTest.ws.send(JSON.stringify({observationRevision:window.cameraTest.observation?.observationRevision ?? 0,...data})),data);
 await page.goto(url);await wait(()=>window.__terraLab && window.cameraTest.observation && window.cameraTest.catalog);
 await send({type:"set_star_catalog_mode",mode:"combined"});await send({type:"set_time_playing",enabled:false});
 await send({type:"set_simulation_time",currentTimeIso:"2026-07-09T22:35:00Z"});
 await send({type:"set_atmosphere_enabled",enabled:true});await send({type:"set_light_pollution_enabled",enabled:true});
 await send({type:"set_light_pollution_mode",mode:"bortle"});await send({type:"set_bortle_class",bortleClass:1});
 await wait(()=>window.cameraTest.time?.startsWith("2026-07-09T22:35:00"));
 await send({type:"configure_camera",focalLengthMm:250,fNumber:4,iso:800,exposureSeconds:2,trackingEnabled:false});
 await send({type:"set_observation_mode",mode:"camera"});await wait(()=>window.cameraTest.observation.mode==="camera");
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:16.6,altitudeDeg:13.8,horizontalFovDeg:7,rollDeg:0}));
 const samples=[];
 for(const setting of [{exposureSeconds:2,iso:800,trackingEnabled:true},{exposureSeconds:50,iso:200,trackingEnabled:true},
  {exposureSeconds:50,iso:1600,trackingEnabled:true},{exposureSeconds:2,iso:800,trackingEnabled:false}]) {
  const previous=await page.evaluate(()=>window.cameraTest.observation.deepCatalog.deepQueryRevision);
  const started=Date.now();await send({type:"configure_camera",...setting});
  await wait(({setting,previous})=>{const o=window.cameraTest.observation;return Object.entries(setting).every(([k,v])=>o.camera[k]===v) && o.deepCatalog.state==="ready" && o.deepCatalog.deepQueryRevision>previous &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.starCount>0;},{setting,previous});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const sample=await page.evaluate(()=>{
   const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),gl=host.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
   const root=host.getCelestialRoot().getObjectByName("starTrailsRoot");
   const read=()=>{host.renderFrame();const p=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
   const on=read();let off;const rootVisible=root?.visible;
   try {field.setVisible(false);if(root)root.visible=false;off=read();} finally {field.setVisible(true);if(root)root.visible=rootVisible;}
   let pixels=0,saturated=0,sum=0,linearEnergy=0,outsidePixels=0;
   const decode=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};
   const photo=field.getCameraPresentation();
   for(let i=0;i<on.length;i+=4){const d=Math.max(0,on[i]-off[i],on[i+1]-off[i+1],on[i+2]-off[i+2]);if(d)pixels++;if(d>240)saturated++;sum+=d;
    linearEnergy+=Math.max(0,decode(on[i])-decode(off[i]),decode(on[i+1])-decode(off[i+1]),decode(on[i+2])-decode(off[i+2]));
    const x=(i/4%w+.5)/w*2-1,y=(Math.floor(i/4/w)+.5)/h*2-1,c=Math.cos(photo.rotation),s=Math.sin(photo.rotation);
    if(d && (Math.abs(c*x+s*y)>photo.halfSize.x+.002 || Math.abs(-s*x+c*y)>photo.halfSize.y+.002))outsidePixels++;
   }
   const ext=gl.getExtension("WEBGL_debug_renderer_info");
   return {observation:window.cameraTest.observation,pose:window.__terraLab.cameraRig.pose(),pixels,saturated,sum,linearEnergy,outsidePixels,
    diffuse:host.getGalacticSkyRenderer().getLayerVisibility(),
    uniforms:[...field.getResources().values()].map(e=>({id:e.resourceId,visible:e.points.visible,limit:e.material.uniforms.u_zenithMagnitudeLimit.value,
      signal:e.material.uniforms.u_photoSignalZero.value,sigma:e.material.uniforms.u_photoSigmaCss.value,useV:e.material.uniforms.u_useVisualMagnitude.value})),
    actualDpr:host.renderer.getPixelRatio(),gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
    generalCount:field.getResource("stars:general")?.starCount,deepCount:field.getResource("stars:deep:camera")?.starCount,
    trails:!!root?.getObjectByName("starTrailLines"),version:document.title};
  });
  samples.push({...sample,latencyMs:Date.now()-started});
  samples.at(-1).frames=await page.evaluate(async()=>{
    const times=[];let last=await new Promise(r=>requestAnimationFrame(r));
    for(let i=0;i<60;i++){const now=await new Promise(r=>requestAnimationFrame(r));times.push(now-last);last=now;}
    times.sort((a,b)=>a-b);const r=window.__terraLab.sceneHost.renderer;
    return {p50Ms:times[30],p95Ms:times[57],calls:r.info.render.calls,geometries:r.info.memory.geometries,textures:r.info.memory.textures};
  });
  await page.screenshot({path:resolve(output,`${label}-${engine}-${setting.exposureSeconds}s-iso${setting.iso}-${setting.trackingEnabled?"seguiment":"fixa"}.png`)});
 }
 assert.deepEqual(errors,[]);
 if(samples[0].observation.photographicPreview.modelId==='terralab.reference-camera.v2'){
  assert.ok(samples[2].sum>samples[1].sum,'ISO té resposta sense moviment del cursor');
  assert.equal(samples[2].observation.photographicPreview.estimatedLimitMagnitude,samples[1].observation.photographicPreview.estimatedLimitMagnitude);
  for(const sample of samples){assert.equal(sample.outsidePixels,0);assert.equal(sample.diffuse.milkyWayVisible,false);}
 }
 // Edició real del formulari, seguida d'un snapshot intermedi abans del debounce.
 const draftStart=Date.now();
 await page.evaluate(()=>{
  const iso=document.querySelector('.optics-panel input[data-field="iso"]');iso.value='400';iso.dispatchEvent(new Event('input',{bubbles:true}));
  const tracking=document.querySelector('.optics-panel input[type="checkbox"]');tracking.checked=true;tracking.dispatchEvent(new Event('change',{bubbles:true}));
  window.cameraTest.ws.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(window.cameraTest.observation)}));
 });
 await wait(()=>window.cameraTest.observation.camera.iso===400 && window.cameraTest.observation.camera.trackingEnabled && window.cameraTest.observation.deepCatalog.state==='ready');
 const draftTest={latencyMs:Date.now()-draftStart,camera:await page.evaluate(()=>window.cameraTest.observation.camera)};
 // La prova de salt temporal amb objectiu fix exigeix desactivar la muntura.
 await send({type:'configure_camera',trackingEnabled:false});
 await wait(()=>!window.cameraTest.observation.camera.trackingEnabled && window.cameraTest.observation.deepCatalog.state==='ready');
 const beforeJump=await page.evaluate(()=>({revision:window.cameraTest.observation.deepCatalog.deepQueryRevision,
   ra:window.cameraTest.requests.filter(m=>m.type==='request_camera_depth').at(-1).raDeg}));
 await send({type:'set_simulation_time',currentTimeIso:'2026-07-10T02:35:00Z'});
 await wait(before=>window.cameraTest.time?.startsWith('2026-07-10T02:35:00') &&
   window.cameraTest.observation.deepCatalog.deepQueryRevision>before.revision && window.cameraTest.observation.deepCatalog.state==='ready' &&
   Math.abs(window.cameraTest.requests.filter(m=>m.type==='request_camera_depth').at(-1).raDeg-before.ra)>1,beforeJump);
 const timeJump=await page.evaluate(()=>({pose:window.__terraLab.cameraRig.pose(),query:window.cameraTest.requests.filter(m=>m.type==='request_camera_depth').at(-1)}));
 const result={engine,browserVersion:await browser.version(),samples,errors,draftTest,timeJump,requests:await page.evaluate(()=>window.cameraTest.requests)};
 await writeFile(resolve(output,`${label}-${engine}.json`),JSON.stringify(result,null,2)+"\n");
 console.log(JSON.stringify({engine,samples:samples.map(s=>({camera:s.observation.camera,limit:s.observation.photographicPreview.estimatedLimitMagnitude,pixels:s.pixels,saturated:s.saturated,sum:s.sum,latency:s.latencyMs})),errors}));
} catch(e) {for(const p of await browser.pages()) {console.error(await p.evaluate(()=>({url:location.href,title:document.title,state:window.cameraTest,app:!!window.__terraLab})).catch(()=>null));} console.error(e);throw e;} finally {await browser.close();}
