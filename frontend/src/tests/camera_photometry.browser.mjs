import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const engine=process.argv[2]??'chrome',output=process.argv[3];
const firefox=engine==='firefox';
const browser=await puppeteer.launch({browser:firefox?'firefox':'chrome',headless:true,
 executablePath:firefox?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/camera_photometry.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 const {samples,picking,composition}=await page.evaluate(()=>window.runCameraGpu());
 const result={engine,samples,picking,composition,errors};console.log(JSON.stringify(result));
 if(output)await writeFile(output,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(errors,[]);
 for(const sample of samples)assert.ok(Math.abs(sample.energy/(3*10**(-.4*(sample.magnitude-10)))-1)<.06,'energia fotomètrica conservada dins el 6%');
 assert.deepEqual(picking,{center:'fixture',outside:null,faint:null});
 assert.equal(composition.metrics.hdr,true);
 assert.equal(composition.metrics.targetBuildCount,1,'la passada HDR reutilitza el recurs');
 assert.ok(composition.weak[0]>145 && composition.weak[0]<170,'fons i PSF se sumen en lineal, no en sRGB');
 assert.ok(composition.bright[0]<255 && composition.bright[0]>composition.bright[2] && composition.bright[2]>composition.bright[4], 'la brillant no forma un disc blanc pla');
 assert.ok(composition.bright[6]>composition.weak[6],'halo individual només per a la font intensa');
 assert.equal(composition.extreme[0],255,'una font que excedeix FP16 continua saturada i no es torna negra');
}finally{await browser.close();}
