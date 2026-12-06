/** Lluna resolta, a la mateixa data i pose: una presa de disc i la sèrie de cel profund. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";

const url = process.env.TERRALAB_LUNAR_TEST_URL;
assert(url, "Cal TERRALAB_LUNAR_TEST_URL.");
const evidence = process.env.TERRALAB_LUNAR_EVIDENCE_DIR;
if (evidence) await mkdir(evidence,{recursive:true});
const browser = await puppeteer.launch({executablePath:process.env.CHROME_BIN || "/usr/bin/chromium",
  args:["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
  defaultViewport:{width:1160,height:760}});
try {
  const page = await browser.newPage();
  const errors=[];
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", m=>{if(m.type()==="error" && /WebGL|shader/i.test(m.text()))errors.push(m.text());});
  await page.evaluateOnNewDocument(()=>{
    const Native=window.WebSocket;
    window.lunarQA={};
    window.WebSocket=class extends Native {
      constructor(...args){super(...args);window.lunarQA.ws=this;
        this.addEventListener("message",e=>{
          if(typeof e.data!=="string")return;
          const p=JSON.parse(e.data);
          if(p.type==="temporal_scene_state" && p.authority==="authoritative")window.lunarQA.scene=p;
          if(p.type==="observation_snapshot")window.lunarQA.observation=p;
        });
      }
    };
  });
  const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:60000},arg);
  const send=m=>page.evaluate(m=>window.lunarQA.ws.send(JSON.stringify({
    observationRevision:window.lunarQA.observation.observationRevision,...m})),m);
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await wait(()=>window.__terraLab && window.lunarQA.scene && window.lunarQA.observation);
  const time="2026-11-26T22:04:52Z";
  await send({type:"set_time_playing",enabled:false});
  await send({type:"set_simulation_time",currentTimeIso:time});
  await wait(utc=>Date.parse(window.lunarQA.scene.simulationTime)===Date.parse(utc),time);
  const moon=await page.evaluate(()=>window.lunarQA.scene.solarSystem.moon);
  assert(moon.altitudeDeg>33 && moon.altitudeDeg<43);
  await page.evaluate(({altitudeDeg,azimuthDeg})=>
    window.__terraLab.cameraRig.setPose({azimuthDeg,altitudeDeg,horizontalFovDeg:4.27,rollDeg:0}),moon);
  await send({type:"set_observation_mode",mode:"camera"});
  await wait(()=>window.lunarQA.observation.mode==="camera");
  const result={};
  for(const [label,fNumber,iso,exposureSeconds,frameCount,autoDevelop] of [
    ["presa-curta",11,100,.02,1,false],["apilat-cel-profund",1.8,6200,30,90,true],
  ]){
    await send({type:"configure_camera",selectedProfileId:"camera:aps-c",focalLengthMm:550.55,
      fNumber,iso,exposureSeconds,frameCount,autoDevelop,trackingEnabled:true});
    await wait(x=>window.lunarQA.observation.camera.exposureSeconds===x,exposureSeconds);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const clip=await page.evaluate(()=>{
      const r=window.__terraLab.sceneHost.renderer.domElement.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2-12),y:Math.round(r.top+r.height/2-12),width:24,height:24};
    });
    const data=await page.screenshot({clip,encoding:"base64"});
    const levels=await page.evaluate(async data=>{
      const img=new Image();img.src="data:image/png;base64,"+data;await img.decode();
      const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
      const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
      const rgba=ctx.getImageData(0,0,c.width,c.height).data;
      const g=Array.from({length:rgba.length/4},(_,i)=>rgba[4*i+1]).sort((a,b)=>a-b);
      return {p10:g[Math.floor(g.length*.1)],p50:g[g.length>>1],p90:g[Math.floor(g.length*.9)],
        saturated:g.filter(v=>v>=254).length/g.length};
    },data);
    result[label]=levels;
    if(evidence)await writeFile(evidence+"/"+label+".webp",await page.screenshot({type:"webp",quality:88}));
  }
  assert(result["presa-curta"].saturated<.01 && result["presa-curta"].p90-result["presa-curta"].p10>8,JSON.stringify(result));
  assert(result["apilat-cel-profund"].saturated>.95,JSON.stringify(result));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({moonAltitude:moon.altitudeDeg,moonMagnitude:moon.apparentMagnitude,result}));
} finally { await browser.close(); }
