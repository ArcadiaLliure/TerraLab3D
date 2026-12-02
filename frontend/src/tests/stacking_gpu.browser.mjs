import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const [engine='chrome',output]=process.argv.slice(2);
const reference=JSON.parse(await readFile(new URL('../../../docs/evidencies/pas19.1/pleiades/referencia-psf.json',import.meta.url),'utf8'));
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/stacking.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 // BiDi pot limitar la profunditat d'arrays dins d'objectes retornats.
 // Serialització explícita per conservar també els vectors RGB a Firefox.
 const {samples,noise,bench}=JSON.parse(await page.evaluate(()=>JSON.stringify(window.runStackingGpu())));
 for(const sample of samples){
  const {sigma,cap,peak,color}=sample;
  // Quadratura NumPy independent del shader, amb ales ÒPTIQUES abans del pou.
  sample.expected=reference.samples.find(row=>row.cap===cap&&row.peak===peak&&row.color.every((v,i)=>v===color[i])).integral*sigma*sigma;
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
