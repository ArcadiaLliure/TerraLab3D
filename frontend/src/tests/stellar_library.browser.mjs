// Biblioteca real: gestió i profunditat >8. Cap baixada ni eliminació de dades reals.
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import puppeteer from "puppeteer";

const [url,output] = process.argv.slice(2);
const browser = await puppeteer.launch({executablePath:process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850}});
try {
  const page=await browser.newPage(); const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{if(message.type()==="error" && /shader/i.test(message.text())) errors.push(message.text());});
  await page.evaluateOnNewDocument(()=>{
    window.libraryTest={downloads:[],requests:[],refreshes:0}; const Native=window.WebSocket;
    window.WebSocket=class extends Native {
      constructor(...args){
        super(...args); window.libraryTest.ws=this;
        this.addEventListener("message",({data})=>{
          if(typeof data!=="string") return;
          const value=JSON.parse(data);
          if(value.type==="star_catalog_status") window.libraryTest.catalog=value;
          if(value.type==="observation_snapshot") window.libraryTest.observation=value;
          if(value.type==="temporal_scene_state" && value.authority==="authoritative") window.libraryTest.time=value.simulationTime;
          if(value.type==="resource_catalog_snapshot") window.libraryTest.resources=value;
        });
      }
      send(data){
        const value=JSON.parse(data);
        if(["request_camera_depth","cancel_camera_depth"].includes(value.type)) {
          window.libraryTest.requests.push(value);
        }
        if(value.type==="request_resource_download"){window.libraryTest.downloads.push(value);return;}
        if(value.type==="request_catalog_snapshot" && value.refreshLocal) window.libraryTest.refreshes++;
        if(value.type==="delete_resource") throw new Error("La prova no pot eliminar dades de la biblioteca real");
        return super.send(data);
      }
    };
  });
  const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:90000},arg);
  const send=data=>page.evaluate(data=>window.libraryTest.ws.send(JSON.stringify({
    observationRevision:window.libraryTest.observation?.observationRevision,...data})),data);
  await page.goto(url);
  await wait(()=>window.libraryTest.catalog?.gaiaLibrary?.magnitudeLimit>8 && window.libraryTest.observation && window.__terraLab);
  const initial=await page.evaluate(()=>window.libraryTest.catalog);
  await page.click('button[aria-label="Cel"]');
  await page.$eval('[role="combobox"]',element=>element.scrollIntoView({block:"center"}));
  await page.click('[role="combobox"]');
  assert.equal(await page.$eval('button[aria-label="Baixar Gaia"]',element=>element.disabled),false);
  await page.click('button[aria-label="Baixar Gaia"]');
  await page.waitForSelector('input[aria-label="Magnitud G màxima Gaia"]',{visible:true});
  const gaia='[data-resource-id="sky.stars.full"]';
  assert(await page.$eval(gaia,(element,summary)=>element.textContent.includes(Number(summary.starCount).toLocaleString("ca")) &&
    element.textContent.includes(Number(summary.tileCount).toLocaleString("ca")),initial.gaiaLibrary));
  assert(await page.$eval(gaia,element=>[...element.querySelectorAll("button")].some(button=>button.textContent==="Eliminar instal·lació activa")));
  const version=await page.evaluate(()=>window.libraryTest.catalog.catalogVersion);
  await page.locator(`${gaia} button::-p-text(Verifica biblioteca local)`).click();
  await wait(version=>window.libraryTest.catalog.catalogVersion!==version,version);
  assert.equal(await page.evaluate(()=>window.libraryTest.refreshes),1);
  await page.$eval('input[aria-label="Magnitud G màxima Gaia"]',input=>{input.value="16";input.dispatchEvent(new Event("input",{bubbles:true}));});
  await page.screenshot({path:resolve(output,"biblioteca-gaia-gestio.png")});
  await page.locator(`${gaia} button::-p-text(Descarrega per lots)`).click();
  const downloads=await page.evaluate(()=>window.libraryTest.downloads);
  assert.equal(downloads.at(-1).magnitudeLimit,16);
  assert.equal(downloads.at(-1).resourceId,"sky.stars.full");
  await page.click('button[aria-label="Tanca el gestor de recursos"]');
  await page.reload();
  await wait(()=>window.libraryTest.observation && window.libraryTest.catalog?.catalogMode);
  await send({type:"set_observation_mode",mode:"eye"});
  await wait(()=>window.libraryTest.observation.mode==="eye");
  await send({type:"set_star_catalog_mode",mode:"gaia"});
  await wait(()=>window.libraryTest.catalog.catalogMode==="gaia");
  await send({type:"set_time_playing",enabled:false});
  await send({type:"set_simulation_time",currentTimeIso:"2025-12-15T22:35:00Z"});
  await send({type:"set_light_pollution_enabled",enabled:true});
  await send({type:"set_light_pollution_mode",mode:"magnitude"});
  await send({type:"set_manual_magnitude_limit",magnitudeLimit:10});
  await wait(()=>window.libraryTest.observation.queryMagnitudeLimit===10 && window.libraryTest.time?.startsWith("2025-12-15T22:35:00"));
  await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:142.1,altitudeDeg:31.6,horizontalFovDeg:12,rollDeg:0}));
  const fieldReady=()=>wait(()=>window.libraryTest.observation.deepCatalog.state==="ready" &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.starCount>0);
  const sample=async(min,max)=>{
    await fieldReady();
    const star=await page.evaluate(({min,max})=>{
      const {sceneHost}=window.__terraLab, field=sceneHost.getStarFieldRenderer();
      const entry=field.getResource("stars:deep:camera"), u=entry.material.uniforms;
      const anchor=u.u_equatorialViewAnchor.value, view=u.u_equatorialToViewMatrix.value.elements;
      const projection=sceneHost.camera.projectionMatrix.elements;
      const rect=sceneHost.renderer.domElement.getBoundingClientRect();
      let chosen=null;
      for(let index=0;index<entry.starCount;index++){
        const magnitude=entry.magnitudesArray[index];
        if(magnitude<min || magnitude>max) continue;
        const visual=entry.visualMagnitudesArray?.[index] ?? magnitude;
        if(field.usesNakedEyeResponse() && visual>9.2) continue;
        const [x,y,z]=entry.equatorialPositions.slice(index*3,index*3+3);
        const [dx,dy,dz]=[x-anchor.x,y-anchor.y,z-anchor.z];
        const depth=1-(view[2]*dx+view[5]*dy+view[8]*dz);
        const nx=projection[0]*(view[0]*dx+view[3]*dy+view[6]*dz)/depth-projection[8];
        const ny=projection[5]*(view[1]*dx+view[4]*dy+view[7]*dz)/depth-projection[9];
        if(depth<=0 || Math.abs(nx)>.7 || Math.abs(ny)>.7) continue;
        const distance=nx*nx+ny*ny;
        if(!chosen || distance<chosen.distance) chosen={index,magnitude,visual,nx,ny,distance,eq:[x,y,z]};
      }
      if(!chosen) return null;
      const gl=sceneHost.renderer.getContext(), cx=Math.round((chosen.nx+1)*gl.drawingBufferWidth/2),cy=Math.round((chosen.ny+1)*gl.drawingBufferHeight/2);
      const read=()=>{sceneHost.renderFrame();const pixels=new Uint8Array(100);gl.readPixels(cx-2,cy-2,5,5,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
      const on=read(); let off;
      try {field.setVisible(false);off=read();} finally {field.setVisible(true);}
      return {...chosen,delta:Math.max(...on.map((value,i)=>i%4===3 ? 0 : value-off[i])),
        x:rect.x+(chosen.nx+1)*rect.width/2,y:rect.y+(1-chosen.ny)*rect.height/2,
        hardLimit:field.getMagnitudeLimit(),visibilityLimit:field.getVisibilityState()?.zenithMagnitudeLimit,
        resourceVersion:entry.version};
    },{min,max});
    assert(star,"Cal una font local >8 dins del camp");
    assert(star.delta>0,`Cap flux de la font ${JSON.stringify(star)}`);
    await page.mouse.click(star.x,star.y);
    await wait(index=>window.__getSelectionController().getState().selectedTarget?.catalogIndex===index &&
      window.__getSelectionController().getState().selectedTarget?.resourceId==="stars:deep:camera",star.index);
    const selection=await page.evaluate(()=>window.__getSelectionController().getState().selectedTarget);
    await page.evaluate(()=>document.querySelector("#loc-hud-btn-clear")?.click());
    return {...star,selection};
  };
  const eye=await sample(8.05,8.5);
  console.log("Ull",JSON.stringify(eye));
  await page.screenshot({path:resolve(output,"estrella-superior-8-ull.png")});
  await send({type:"configure_camera",focalLengthMm:200,exposureSeconds:30,iso:1600,fNumber:2.8,trackingEnabled:true});
  await wait(()=>window.libraryTest.observation.camera.focalLengthMm===200);
  await send({type:"set_observation_mode",mode:"camera"});
  await wait(version=>window.libraryTest.observation.mode==="camera" &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.version!==version,eye.resourceVersion);
  const camera=await sample(10,11);
  console.log("Camera",JSON.stringify(camera));
  await page.screenshot({path:resolve(output,"estrella-superior-8-camera.png")});
  await send({type:"configure_camera",trackingEnabled:false});
  await wait(()=>window.libraryTest.observation.camera.trackingEnabled===false &&
    window.__terraLab.sceneHost.getCelestialRoot().getObjectByName("starTrailLines"));
  await fieldReady();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const cameraUntracked=await page.evaluate(eq=>{
    const {sceneHost}=window.__terraLab, field=sceneHost.getStarFieldRenderer();
    const entry=field.getResource("stars:deep:camera"), root=sceneHost.getCelestialRoot().getObjectByName("starTrailsRoot");
    const mesh=root.getObjectByName("starTrailLines"), geometry=mesh.geometry;
    let index=-1;
    for(let i=0;i<entry.starCount;i++) if(eq.every((value,j)=>entry.equatorialPositions[i*3+j]===value)) {index=i;break;}
    const instances=geometry.getAttribute("equatorialPosition").array;
    let included=false;
    for(let i=0;i<instances.length;i+=3) if(instances[i]===eq[0]&&instances[i+1]===eq[1]&&instances[i+2]===eq[2]) {included=true;break;}
    sceneHost.renderFrame();
    const u=mesh.material.uniforms;
    const vector=sceneHost.camera.position.clone().set(...eq).applyMatrix3(u.u_equatorialToENUMatrix.value)
      .multiplyScalar(u.u_radius.value).applyMatrix4(mesh.modelViewMatrix).normalize();
    const nx=2*vector.x/(1-vector.z)*u.u_stereoZoom.value/u.u_aspect.value;
    const ny=2*vector.y/(1-vector.z)*u.u_stereoZoom.value;
    const renderer=sceneHost.renderer, gl=renderer.getContext(), rect=renderer.domElement.getBoundingClientRect();
    const cx=Math.round((nx+1)*gl.drawingBufferWidth/2),cy=Math.round((ny+1)*gl.drawingBufferHeight/2);
    const read=()=>{sceneHost.renderFrame();const pixels=new Uint8Array(100);gl.readPixels(cx-2,cy-2,5,5,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    const on=read(); let off;
    try {root.visible=false;off=read();} finally {root.visible=true;}
    return {index,included,instanceCount:geometry.instanceCount,pointsVisible:entry.points.visible,
      geometryBytes:Object.values(geometry.attributes).reduce((sum,attribute)=>sum+attribute.array.byteLength,geometry.index?.array.byteLength ?? 0),
      delta:Math.max(...on.map((value,i)=>i%4===3 ? 0 : value-off[i])),
      x:rect.x+(nx+1)*rect.width/2,y:rect.y+(1-ny)*rect.height/2};
  },camera.eq);
  assert(cameraUntracked.included && cameraUntracked.delta>0,"La previsualització sense seguiment ha de dibuixar la font profunda");
  await page.mouse.click(cameraUntracked.x,cameraUntracked.y);
  await wait(index=>window.__getSelectionController().getState().selectedTarget?.catalogIndex===index &&
    window.__getSelectionController().getState().selectedTarget?.resourceId==="stars:deep:camera",cameraUntracked.index);
  await page.evaluate(()=>document.querySelector("#loc-hud-btn-clear")?.click());
  await page.screenshot({path:resolve(output,"estrella-superior-8-camera-traces.png")});
  await send({type:"configure_telescope",focalLengthMm:1000,apertureDiameterMm:150,eyepieceFocalLengthMm:40,eyepieceAfovDeg:68});
  await wait(()=>window.libraryTest.observation.telescope.eyepieceFocalLengthMm===40);
  await send({type:"set_observation_mode",mode:"telescope"});
  await wait(version=>window.libraryTest.observation.mode==="telescope" &&
    window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:deep:camera")?.version!==version,camera.resourceVersion);
  const telescope=await sample(8.05,9);
  console.log("Telescopi",JSON.stringify(telescope));
  await page.screenshot({path:resolve(output,"estrella-superior-8-telescopi.png")});
  await send({type:"set_observation_mode",mode:"eye"});
  await send({type:"set_light_pollution_mode",mode:"automatic"});
  await send({type:"set_star_catalog_mode",mode:"combined"});
  assert.deepEqual(errors,[]);
  const result={initial,downloads,eye,camera,cameraUntracked,telescope,errors};
  await writeFile(resolve(output,"biblioteca-profunditat.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({counts:initial.gaiaLibrary,eye:eye.magnitude,camera:camera.magnitude,telescope:telescope.magnitude,downloads,errors}));
} catch (error) {
  const page=(await browser.pages()).at(-1);
  const state=await page?.evaluate(()=>({requests:window.libraryTest?.requests,observation:window.libraryTest?.observation,catalog:window.libraryTest?.catalog,
    pose:window.__terraLab?.cameraRig.pose(),resources:[...window.__terraLab.sceneHost.getStarFieldRenderer().getResources()].map(([key,value])=>[key,value.version,value.starCount,value.points.visible])})).catch(()=>null);
  await writeFile(resolve(output,`prova-fallida-${Date.now()}.json`),JSON.stringify({error:error.message,state},null,2)+"\n");
  console.error(JSON.stringify(state)); throw error;
} finally {await browser.close();}
