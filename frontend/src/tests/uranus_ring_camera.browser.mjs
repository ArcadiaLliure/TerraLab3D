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
  assert.ok(Math.abs(result.subpixelRatio-1)<.01, "El senyal lineal integrat no depèn de l’amplada subpíxel");
  assert.ok(result.eastLit>0 && result.westLit>0);
  assert.ok(result.eastShadow<.25*result.eastLit && result.westShadow<.25*result.westLit,
    "Invertir la llum desplaça l’ombra a l’ansa oposada; la PSF hi deixa llum residual");
  assert.equal(result.edge,0,"Sense perfil vertical no es dibuixa un cantell fictici");
  assert.ok(result.justOutsideEdge>0);
  assert.ok(result.moved>1e-4);
  assert.ok(result.stale<1e-7,"La posició actualitzada invalida la textura encara que la mostra no canviï");
}finally{await browser.close();}
