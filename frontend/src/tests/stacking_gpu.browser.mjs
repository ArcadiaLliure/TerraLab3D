import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const [engine='chrome',output]=process.argv.slice(2);
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/stacking.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 const {samples,noise,bench}=await page.evaluate(()=>window.runStackingGpu());
 for(const sample of samples){
  const {sigma,cap,peak}=sample;
  // Integral analítica, contrastada separadament amb quadratura NumPy.
  sample.expected=2*Math.PI*sigma*sigma*(peak<=cap?peak:cap*(1+Math.log(peak/cap)));
  sample.relativeError=sample.energy/sample.expected-1;
 }
 const result={engine,samples,noise,bench,errors};if(output)await writeFile(output,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({engine,count:samples.length,maxError:Math.max(...samples.map(s=>Math.abs(s.relativeError))),noise,bench,errors}));
 assert.deepEqual(errors,[]);
 for(const sample of samples)assert.ok(Math.abs(sample.relativeError)<.05,JSON.stringify(sample));
 assert.ok(Math.abs(noise[1].sigma/noise[0].sigma-.25)<.005,'la GPU conserva la reducció √N');
 for(const sample of noise)assert.ok(Math.abs(sample.mean-.1)<.0001,'la mitjana no multiplica el fons');
 for(const sample of bench){assert.equal(sample.image.targetBuildCount,1);assert.deepEqual(sample.memory,bench[0].memory);}
}finally{await browser.close();}
