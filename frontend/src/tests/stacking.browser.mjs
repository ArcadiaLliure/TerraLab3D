// Vertical real de sèrie, controls, selecció i càmera al focus del tub.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer';
const [url,engine='chrome',output='docs/evidencies/pas19.1']=process.argv.slice(2);
await mkdir(output,{recursive:true});
const firefox=engine==='firefox';
const browser=await puppeteer.launch({browser:firefox?'firefox':'chrome',headless:true,
 executablePath:firefox?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',
 defaultViewport:{width:1440,height:1000}});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.evaluateOnNewDocument(()=>{window.stack={};const Native=window.WebSocket;
  window.WebSocket=class extends Native {constructor(...a){super(...a);window.stack.ws=this;
   this.addEventListener('message',e=>{if(typeof e.data!=='string')return;const m=JSON.parse(e.data);
    if(m.type==='observation_snapshot')window.stack.observation=m;
    if(m.type==='handshake_ack')window.stack.protocol=m.protocolVersion;
    if(m.type==='star_pick_resolved')window.stack.pick=m;
   });}
   send(s){const m=JSON.parse(s);if(/download|delete_resource/.test(m.type))throw Error('La prova no modifica dades');super.send(s);}
  };
 });
 const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
 const send=m=>page.evaluate(m=>window.stack.ws.send(JSON.stringify({observationRevision:window.stack.observation.observationRevision,...m})),m);
 await page.goto(url);await wait(()=>window.__terraLab && window.stack.observation && window.__terraLab.sceneHost.getStarFieldRenderer().getResource('stars:general'));
 assert.equal(await page.evaluate(()=>window.stack.protocol),4);
 await send({type:'set_time_playing',enabled:false});
 await send({type:'set_simulation_time',currentTimeIso:'2024-07-26T23:30:00Z'});
 await send({type:'set_bortle_class',bortleClass:1});
 await send({type:'configure_camera',selectedProfileId:'camera:canon-90d',focalLengthMm:250,fNumber:4,iso:100,
  exposureSeconds:20,frameCount:1,autoDevelop:false,trackingEnabled:false});
 await send({type:'set_observation_mode',mode:'camera'});
 await wait(()=>window.stack.observation.mode==='camera'&&window.stack.observation.camera.frameCount===1);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,1100)));
 const point=await page.evaluate(()=>{
  const app=window.__terraLab,host=app.sceneHost,e=host.getStarFieldRenderer().getResource('stars:general');
  const v=host.camera.position.clone();let index=-1;
  for(let i=0;i<e.starCount;i++){
   v.fromArray(e.equatorialPositions,i*3).applyMatrix3(e.material.uniforms.u_equatorialToENUMatrix.value);
   if(e.magnitudesArray[i]<2 && v.y>.5){index=i;break;}
  }
  if(index<0)throw Error('No hi ha una font brillant visible per a la prova');
  const az=(Math.atan2(v.x,-v.z)*180/Math.PI+360)%360,alt=Math.asin(v.y)*180/Math.PI;
  window.stack.star=Array.from(e.equatorialPositions.slice(index*3,index*3+3));
  app.cameraRig.setPose({azimuthDeg:az-.8,altitudeDeg:alt,horizontalFovDeg:8,rollDeg:0});
  return {index,az,alt};
 });
 await send({type:'configure_camera',trackingEnabled:true});await wait(()=>window.stack.observation.camera.trackingEnabled);
 const before=await page.evaluate(()=>window.stack.observation.photographicPreview);
 await page.$eval('.optics-panel input[data-field="frameCount"]',el=>{el.value='16';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await wait(()=>window.stack.observation.camera.frameCount===16);
 const stack=await page.evaluate(()=>window.stack.observation.photographicPreview);
 assert.equal(stack.integrationSeconds,320);assert.equal(stack.skyElectronsPerPixel,before.skyElectronsPerPixel);
 assert.ok(Math.abs(stack.backgroundNoiseElectrons*4/before.backgroundNoiseElectrons-1)<.00001);
 const pixel=await page.evaluate(()=>{
  const host=window.__terraLab.sceneHost,e=host.getStarFieldRenderer().getResource('stars:general'),v=host.camera.position.clone();
  v.fromArray(window.stack.star).applyMatrix3(e.material.uniforms.u_equatorialToENUMatrix.value).multiplyScalar(1e6).add(host.camera.position).project(host.camera);
  const rect=host.renderer.domElement.getBoundingClientRect();return {x:rect.left+(v.x+1)*rect.width/2,y:rect.top+(1-v.y)*rect.height/2,pose:window.__terraLab.cameraRig.pose()};
 });
 await page.mouse.click(pixel.x,pixel.y);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,700)));
 const single=await page.evaluate(()=>window.__terraLab.cameraRig.pose());
 assert.ok(Math.abs(single.azimuthDeg-pixel.pose.azimuthDeg)<.00001,'un clic no mou l’objectiu');
 await page.mouse.click(pixel.x,pixel.y);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,80)));
 await page.mouse.click(pixel.x,pixel.y);
 await page.evaluate(()=>new Promise(r=>setTimeout(r,900)));
 const double=await page.evaluate(()=>window.__terraLab.cameraRig.pose());
 assert.ok(Math.abs(double.azimuthDeg-point.az)<.01,`el doble clic centra la font: ${JSON.stringify({point,pixel,single,double,pick:await page.evaluate(()=>window.stack.pick)})}`);
 await page.screenshot({path:resolve(output,`${engine}-camera-apilada.png`)});
 await send({type:'configure_telescope',observationKind:'photographic',focalLengthMm:800,apertureDiameterMm:100,
  photography:{frameCount:9,exposureSeconds:10,iso:800,trackingEnabled:true,autoDevelop:true}});
 await send({type:'set_observation_mode',mode:'telescope'});
 await wait(()=>window.stack.observation.mode==='telescope'&&window.stack.observation.photographicPreview?.integrationSeconds===90);
 const telescope=await page.evaluate(()=>window.stack.observation);
 assert.equal(telescope.field.shape,'rectangle');assert.equal(telescope.telescope.photography.fNumber,8);
 assert.equal(telescope.camera.frameCount,16);
 await page.screenshot({path:resolve(output,`${engine}-telescopi-fotografic.png`)});
 await send({type:'configure_telescope',observationKind:'visual'});
 await wait(()=>window.stack.observation.field.shape==='circle'&&window.stack.observation.photographicPreview===null);
 assert.deepEqual(errors,[]);
 const result={engine,version:await page.title(),before,stack,single,double,telescope,picking:true,errors};
 await writeFile(resolve(output,`${engine}-apilat.json`),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({engine,integration:stack.integrationSeconds,picking:true,errors}));
}finally{await browser.close();}
