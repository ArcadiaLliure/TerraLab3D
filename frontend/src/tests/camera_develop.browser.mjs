import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const [engine='chrome',output]=process.argv.slice(2);
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try {
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/camera_develop.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 const samples=JSON.parse(await page.evaluate(()=>JSON.stringify(window.runCameraDevelop())));
 if(output)await writeFile(output,JSON.stringify({engine,samples,errors},null,2)+'\n');
 console.log(JSON.stringify({engine,count:samples.length,maxError:Math.max(...samples.map(s=>s.maxError)),errors}));
 assert.deepEqual(errors,[]);
 for(const sample of samples){
  assert.ok(sample.finite,JSON.stringify(sample));
  assert.ok(sample.maxError<.00005,JSON.stringify(sample));
  assert.ok(sample.maxChromaError<.00005,'cromaticitat invariant abans de sortir del gamut');
  assert.equal(sample.outsideDifference,0,'el revelat només afecta el sensor');
  if(sample.background>=1)assert.deepEqual(sample.mean,[1,1,1],'no recupera un fons saturat');
 }
 for(const mode of ['camera','telescope'])for(const dpr of [1,2]){
  const noise=count=>samples.find(s=>s.mode===mode&&s.dpr===dpr&&s.count===count&&s.background<1&&s.source.every(v=>v===0));
  assert.ok(noise(29).mean[1]<noise(1).mean[1],'apilar continua reduint el gra revelat');
  assert.ok(noise(29).mean[1]<.002,'no introdueix un pedestal positiu de tres sigma');
 }
} finally {await browser.close();}
