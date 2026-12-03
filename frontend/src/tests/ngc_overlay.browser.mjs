import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import puppeteer from 'puppeteer';
const [engine='chrome',output]=process.argv.slice(2);
const browser=await puppeteer.launch({browser:engine==='firefox'?'firefox':'chrome',headless:true,
 executablePath:engine==='firefox'?'C:/Program Files/Mozilla Firefox/firefox.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('about:blank');
 await page.addScriptTag({path:new URL('../../.test-dist/ngc_overlay.gpu.js',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')});
 const samples=await page.evaluate(()=>window.runNgcOverlay());
 if(output)await writeFile(output,JSON.stringify({engine,samples,errors},null,2)+'\n');
 console.log(JSON.stringify({engine,samples,errors}));assert.deepEqual(errors,[]);
 for(const s of samples){assert.equal(s.different,0,'el revelat no altera cap píxel del marcador');
  assert.ok(s.strokeCss>0&&s.strokeCss<=2,'traç fi i constant en CSS');assert.ok(s.restoredLayers&&s.restoredBackground);}
}finally{await browser.close();}
