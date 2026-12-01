// Matriu real Bortle i controls; PSF aïllada amb còpies de recursos, sense I/O astronòmic.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import puppeteer from "puppeteer";

const [url,label,output,instant="2026-07-09T22:35:00Z"] = process.argv.slice(2);
await mkdir(output,{recursive:true});
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850}});
try {
  const page=await browser.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error" && /shader/i.test(m.text())) errors.push(m.text());});
  await page.evaluateOnNewDocument(()=>{
    window.bortleTest={packets:0};const Native=window.WebSocket;
    window.WebSocket=class extends Native {
      constructor(...args){super(...args);window.bortleTest.ws=this;
        this.addEventListener("message",e=>{if(typeof e.data!=="string") return;const m=JSON.parse(e.data);
          if(m.type==="sky_environment_snapshot") window.bortleTest.sky=m;
          if(m.type==="temporal_scene_state" && m.authority==="authoritative") {window.bortleTest.time=m.simulationTime;window.bortleTest.sky=m.skyEnvironment;}
          if(m.type==="observation_snapshot") window.bortleTest.observation=m;
          if(m.type==="star_catalog_status") window.bortleTest.catalog=m;
        });}
    };
  });
  const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
  const send=data=>page.evaluate(data=>window.bortleTest.ws.send(JSON.stringify({observationRevision:window.bortleTest.observation?.observationRevision ?? 0,...data})),data);
  await page.goto(url);await wait(()=>window.__terraLab && window.bortleTest.sky && window.bortleTest.observation && window.bortleTest.catalog);
  const initial=await page.evaluate(()=>({sky:window.bortleTest.sky,time:window.bortleTest.time,mode:window.bortleTest.catalog.catalogMode}));
  await send({type:"set_observation_mode",mode:"eye"});
  await send({type:"set_star_catalog_mode",mode:"gaia"});
  await send({type:"set_time_playing",enabled:false});
  await send({type:"set_simulation_time",currentTimeIso:instant});
  await send({type:"set_light_pollution_mode",mode:"bortle"});
  await send({type:"set_light_pollution_enabled",enabled:true});
  await send({type:"set_atmosphere_enabled",enabled:true});
  await wait(instant=>Date.parse(window.bortleTest.time)===Date.parse(instant) && window.bortleTest.observation.mode==="eye" && window.bortleTest.catalog.catalogMode==="gaia",instant);
  await page.evaluate(()=>window.__terraLab.cameraRig.setPose({azimuthDeg:309.3,altitudeDeg:35.3,horizontalFovDeg:120,rollDeg:0}));

  const measure=()=>page.evaluate(()=>{
    const host=window.__terraLab.sceneHost,field=host.getStarFieldRenderer(),renderer=host.renderer,gl=renderer.getContext();
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const read=()=>{host.renderFrame();const pixels=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    const on=read();let off;try {field.setVisible(false);off=read();} finally {field.setVisible(true);}
    const counts={one:0,four:0,eight:0,sixteen:0};let sum=0;
    for(let i=0;i<on.length;i+=4){const d=Math.max(on[i]-off[i],on[i+1]-off[i+1],on[i+2]-off[i+2]);
      if(d>=1) counts.one++;if(d>=4) counts.four++;if(d>=8) counts.eight++;if(d>=16) counts.sixteen++;sum+=Math.max(0,d);}
    const entry=field.getResource("stars:general"),u=entry.material.uniforms;
    return {sky:window.bortleTest.sky,visibility:field.getVisibilityState(),positivePixels:counts,signalSum:sum,
      generalVersion:entry.version,generalCount:entry.starCount,hardLimit:field.getMagnitudeLimit(),
      pointScale:u.u_pointScale.value,dpr:u.u_devicePixelRatio.value,rendererDpr:renderer.getPixelRatio(),
      toneMapping:renderer.toneMapping,outputColorSpace:renderer.outputColorSpace};
  });
  const classes=[];
  for(let bortle=1;bortle<=9;bortle++) {
    await send({type:"set_bortle_class",bortleClass:bortle});
    await wait(b=>window.bortleTest.sky.bortleClass===b && window.__terraLab.sceneHost.getStarFieldRenderer().getVisibilityState()?.zenithMagnitudeLimit===window.bortleTest.sky.visibility.zenithMagnitudeLimit,bortle);
    const result={bortle,...await measure()};classes.push(result);
    if([1,5,9].includes(bortle)) await page.screenshot({path:resolve(output,`${label}-bortle-${bortle}.png`)});
  }
  await send({type:"set_bortle_class",bortleClass:1});await wait(()=>window.bortleTest.sky.bortleClass===1);
  const toggles={both:await measure()};
  await send({type:"set_atmosphere_enabled",enabled:false});await wait(()=>window.bortleTest.sky.atmosphereEnabled===false);
  toggles.noAtmosphere=await measure();
  await send({type:"set_atmosphere_enabled",enabled:true});await wait(()=>window.bortleTest.sky.atmosphereEnabled===true);
  await send({type:"set_light_pollution_enabled",enabled:false});await wait(()=>window.bortleTest.sky.lightPollutionEnabled===false);
  toggles.noPollution=await measure();
  await send({type:"set_light_pollution_enabled",enabled:true});
  await send({type:"set_bortle_class",bortleClass:9});await wait(()=>window.bortleTest.sky.bortleClass===9);
  await send({type:"set_light_pollution_enabled",enabled:false});await wait(()=>window.bortleTest.sky.lightPollutionEnabled===false);
  toggles.urbanNoPollution=await measure();

  // Laboratori GPU: el mateix shader/material, PSF blanca i una sola font copiada.
  const psf=await page.evaluate(()=>{
    const host=window.__terraLab.sceneHost,entry=host.getStarFieldRenderer().getResource("stars:general");
    const scene=new host.scene.constructor(),camera=host.camera.clone(),points=entry.points.clone();
    points.geometry=entry.geometry.clone();points.material=entry.material.clone();scene.add(points);
    points.geometry.setDrawRange(0,1);const attrs=points.geometry.attributes,u=points.material.uniforms;
    attrs.position.setXYZ(0,...u.u_equatorialViewAnchor.value.toArray());attrs.position.needsUpdate=true;
    attrs.color.setXYZ(0,1,1,1);attrs.color.needsUpdate=true;
    u.u_horizonEnabled.value=0;u.u_extinctionCoefficient.value=0;u.u_twilightSuppression.value=0;
    u.u_zenithMagnitudeLimit.value=7.6;if(u.u_displayReferenceMagnitude) u.u_displayReferenceMagnitude.value=5.8;
    const gl=host.renderer.getContext(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const results=[];
    try {for(const phase of [0,.25,.5,.75]) {
      camera.projectionMatrix.copy(host.camera.projectionMatrix);camera.projectionMatrix.elements[8]=phase*2/width;
      const read=m=>{attrs.magnitude.setX(0,m);attrs.visualMagnitude.setX(0,m);attrs.magnitude.needsUpdate=true;attrs.visualMagnitude.needsUpdate=true;
        host.renderer.render(scene,camera);const p=new Uint8Array(21*21*4);gl.readPixels(Math.floor(width/2)-10,Math.floor(height/2)-10,21,21,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
      const off=read(99);
      for(const magnitude of [0,2,4,6,7,7.4,8]) {
        const on=read(magnitude);let sum=0,peak=0,pixels=0;
        for(let i=0;i<on.length;i+=4){const d=Math.max(0,on[i]-off[i],on[i+1]-off[i+1],on[i+2]-off[i+2]);sum+=d;peak=Math.max(peak,d);if(d) pixels++;}
        results.push({phase,magnitude,sum,peak,pixels});
      }
    }} finally {points.geometry.dispose();points.material.dispose();host.renderFrame();}
    return results;
  });
  assert(toggles.noAtmosphere.visibility.extinctionCoefficient===0);
  assert(toggles.noPollution.visibility.zenithMagnitudeLimit===classes[0].visibility.zenithMagnitudeLimit);
  assert(toggles.urbanNoPollution.signalSum>classes[8].signalSum);
  assert(classes.every((c,i)=>!i || c.visibility.zenithMagnitudeLimit<classes[i-1].visibility.zenithMagnitudeLimit));
  assert(classes.every(c=>c.generalVersion===classes[0].generalVersion && c.generalCount===classes[0].generalCount));
  if(!label.startsWith("abans")) {
    assert(classes.every((c,i)=>!i || c.signalSum<classes[i-1].signalSum),"Les nou classes han de ser visualment diferents i monòtones");
    assert(psf.filter(p=>p.magnitude===7.4).every(p=>p.peak>0),"Una font admissible no pot desaparèixer segons la fase del píxel");
    assert(psf.filter(p=>p.magnitude===8).every(p=>p.peak===0));
  }
  await send({type:"set_light_pollution_enabled",enabled:true});await send({type:"set_bortle_class",bortleClass:1});
  const result={initial,scenario:{instant,azimuth:309.3,altitude:35.3,fov:120},classes,toggles,psf,errors};
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,`${label}-bortle.json`),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({classes:classes.map(c=>({b:c.bortle,pixels:c.positivePixels,signal:c.signalSum})),psf,toggles:Object.fromEntries(Object.entries(toggles).map(([k,v])=>[k,v.signalSum]))}));
} finally {await browser.close();}
