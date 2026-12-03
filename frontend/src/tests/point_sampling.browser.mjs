import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const [engine='chrome',output,verify='true']=process.argv.slice(2);
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/point_sampling.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 const samples=JSON.parse(await page.evaluate(()=>JSON.stringify(window.runPointSampling())));
 if(output)await writeFile(output,JSON.stringify({engine,samples,errors},null,2)+'\n');
 console.log(JSON.stringify({engine,samples:samples.map(({phases,...s})=>s),errors}));assert.deepEqual(errors,[]);
 if(verify==='true')for(const s of samples){assert.ok(s.fluxVariation<.01,JSON.stringify(s));assert.ok(s.maxCentroidError<.02,JSON.stringify(s));}
}finally{await browser.close();}
