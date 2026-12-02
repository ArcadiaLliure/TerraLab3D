// Picking d'una font feble real i paritat de mostreig amb DPR i FOV diferents.
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import puppeteer from "puppeteer";
const [url,output]=process.argv.slice(2);
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850}});
try {
  const page=await browser.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.evaluateOnNewDocument(()=>{
    window.sampling={};const Native=window.WebSocket;
    window.WebSocket=class extends Native {constructor(...args){super(...args);window.sampling.ws=this;
      this.addEventListener("message",e=>{if(typeof e.data!=="string") return;const m=JSON.parse(e.data);
        if(m.type==="observation_snapshot") window.sampling.observation=m;
        if(m.type==="temporal_scene_state" && m.authority==="authoritative") {window.sampling.time=m.simulationTime;window.sampling.sky=m.skyEnvironment;}
        if(m.type==="sky_environment_snapshot") window.sampling.sky=m;
        if(m.type==="star_catalog_status") window.sampling.catalog=m;
      });}};
  });
  const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
  const send=data=>page.evaluate(data=>window.sampling.ws.send(JSON.stringify({observationRevision:window.sampling.observation?.observationRevision ?? 0,...data})),data);
  await page.goto(url);await wait(()=>window.__terraLab && window.sampling.observation);
  await send({type:"set_observation_mode",mode:"eye"});
  await send({type:"set_star_catalog_mode",mode:"gaia"});
  await send({type:"set_light_pollution_mode",mode:"bortle"});await send({type:"set_light_pollution_enabled",enabled:true});
  await send({type:"set_bortle_class",bortleClass:1});await send({type:"set_atmosphere_enabled",enabled:true});
  await send({type:"set_time_playing",enabled:false});await send({type:"set_simulation_time",currentTimeIso:"2026-07-09T22:35:00Z"});
  await wait(()=>window.sampling.sky?.bortleClass===1 && window.sampling.observation.mode==="eye" && window.sampling.catalog?.catalogMode==="gaia" && window.sampling.time?.startsWith("2026-07-09T22:35:00"));
  await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:309.3,altitudeDeg:35.3,horizontalFovDeg:120,rollDeg:0}));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const candidate=await page.evaluate(()=>{
    const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),entry=field.getResource("stars:general"),u=entry.material.uniforms;
    const anchor=u.u_equatorialViewAnchor.value,view=u.u_equatorialToViewMatrix.value.elements,p=host.camera.projectionMatrix.elements;
    const rect=host.renderer.domElement.getBoundingClientRect(),projected=[];
    for(let i=0;i<entry.starCount;i++) {
      const m=entry.visualMagnitudesArray[i],eq=entry.equatorialPositions.slice(i*3,i*3+3);
      const world=host.camera.position.clone().set(...eq).applyMatrix3(u.u_equatorialToENUMatrix.value);
      const altitude=Math.asin(world.y)*180/Math.PI;
      if(altitude<25 || host.getHorizonOcclusionState().isOccludedDirection(world)) continue;
      const d=[eq[0]-anchor.x,eq[1]-anchor.y,eq[2]-anchor.z],depth=1-(view[2]*d[0]+view[5]*d[1]+view[8]*d[2]);
      const nx=p[0]*(view[0]*d[0]+view[3]*d[1]+view[6]*d[2])/depth-p[8],ny=p[5]*(view[1]*d[0]+view[4]*d[1]+view[7]*d[2])/depth-p[9];
      if(depth<=0 || Math.abs(nx)>.7 || Math.abs(ny)>.7 || m>7.6) continue;
      projected.push({index:entry.catalogIndices[i],magnitude:m,altitude,x:rect.x+(nx+1)*rect.width/2,y:rect.y+(1-ny)*rect.height/2});
    }
    return projected.find(star=>star.magnitude>=6 && star.magnitude<=6.5 &&
      projected.every(other=>other===star || Math.hypot(star.x-other.x,star.y-other.y)>12));
  });
  assert(candidate,"Cal una font feble real aïllada");
  await page.mouse.click(candidate.x,candidate.y);
  await wait(index=>window.__getSelectionController().getState().selectedTarget?.catalogIndex===index,candidate.index);
  const picked=await page.evaluate(()=>window.__getSelectionController().getState().selectedTarget);
  assert(picked.sourceId && picked.resolved?.photometry?.source==="Gaia");
  await page.evaluate(()=>document.querySelector("#loc-hud-btn-clear")?.click());
  await send({type:"set_bortle_class",bortleClass:9});await wait(()=>window.sampling.sky.bortleClass===9);
  await page.mouse.click(candidate.x,candidate.y);
  const excluded=await page.evaluate(index=>window.__getSelectionController().getState().selectedTarget?.catalogIndex!==index,candidate.index);
  assert(excluded,"La mateixa font ha de deixar de ser seleccionable en cel urbà");
  await send({type:"set_bortle_class",bortleClass:1});await wait(()=>window.sampling.sky.bortleClass===1);
  const sampling=[];
  for(const dpr of [1,2]) for(const fov of [45,120]) {
    await page.setViewport({width:1280+dpr,height:850,deviceScaleFactor:dpr});
    await wait(dpr=>dpr===1 || window.__terraLab.sceneHost.renderer.getPixelRatio()>1,dpr);
    await page.evaluate(fov=>window.__terraLab.cameraRig.setPose({azimuthDeg:309.3,altitudeDeg:35.3,horizontalFovDeg:fov,rollDeg:0}),fov);
    const version=await page.evaluate(()=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general").version);
    await send({type:"request_catalog_snapshot",refreshLocal:true});
    await wait(version=>window.__terraLab.sceneHost.getStarFieldRenderer().getResource("stars:general")?.version!==version,version);
    const result=await page.evaluate(()=>{
      const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),entry=field.getResource("stars:general"),u=entry.material.uniforms;
      const actual=host.renderer.getPixelRatio();
      return {requestedDpr:devicePixelRatio,actualDpr:actual,uniformDpr:u.u_devicePixelRatio.value,
        fov:window.__terraLab.cameraRig.pose().horizontalFovDeg,generalCount:entry.starCount,geometryId:entry.geometry.id,
        minCssDiameter:Math.max(1.8*u.u_pointScale.value*actual,2*actual)/actual};
    });
    assert.equal(result.uniformDpr,result.actualDpr);assert.equal(result.generalCount,62723);
    assert(result.minCssDiameter>=2);sampling.push(result);
  }
  assert(sampling.some(s=>s.requestedDpr>s.actualDpr),"Cal exercitar el pressupost de resolució GPU");
  await page.setViewport({width:1280,height:850,deviceScaleFactor:1});
  await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:309.3,altitudeDeg:35.3,horizontalFovDeg:120,rollDeg:0}));
  const frames=await page.evaluate(async()=>{const times=[];let last=await new Promise(r=>requestAnimationFrame(r));
    for(let i=0;i<90;i++){const now=await new Promise(r=>requestAnimationFrame(r));times.push(now-last);last=now;}
    times.sort((a,b)=>a-b);return {p50:times[45],p95:times[85],samples:times.length};});
  assert.deepEqual(errors,[]);
  const result={candidate,picked,excluded,sampling,frames,errors};
  await writeFile(resolve(output,"picking-dpr-fov.json"),JSON.stringify(result,null,2)+"\n");console.log(JSON.stringify(result));
} finally {await browser.close();}
