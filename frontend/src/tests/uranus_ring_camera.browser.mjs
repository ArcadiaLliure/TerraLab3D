import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import puppeteer from "puppeteer";

const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||undefined,
  args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage(),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{if(message.type()==="error")errors.push(message.text());});
  await page.addScriptTag({path:fileURLToPath(new URL("../../.test-dist/uranus_ring_camera.gpu.js",import.meta.url))});
  const result=await page.evaluate(()=>window.testUranusPhoto());
  console.log(JSON.stringify({result,errors}));
  assert.deepEqual(errors,[]);
  assert.ok(result.peak>1e-4);
  assert.equal(result.center,0);
  assert.equal(result.corner,0);
  assert.equal(result.unchanged,true);
  assert.ok(result.channelError<1e-5);
  assert.ok(result.shapeError<5e-5);
  assert.ok(Math.abs(result.dimRatio-.5)<1e-7);
}finally{await browser.close();}
