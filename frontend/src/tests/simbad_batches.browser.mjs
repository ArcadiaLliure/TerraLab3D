// Prova amb dades reals: adquisició autoritzada fins a V=8 des del gestor.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import puppeteer from "puppeteer";

const [url,output] = process.argv.slice(2);
const cached = process.argv.includes("--cached");
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true, args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850} });
try {
  const page=await browser.newPage();
  await page.evaluateOnNewDocument(()=>{
    window.batchTest={history:[]};
    const Native=window.WebSocket;
    window.WebSocket=class extends Native {
      constructor(...args){
        super(...args); window.batchTest.ws=this;
        this.addEventListener("message",({data})=>{
          if(typeof data!=="string") return;
          const message=JSON.parse(data);
          if(message.type==="star_catalog_status") window.batchTest.catalog=message;
          if(message.type==="resource_catalog_snapshot") window.batchTest.resources=message;
          if(message.type==="download_job_snapshot" && message.resourceId==="sky.stars.simbad") {
            window.batchTest.job=message; window.batchTest.history.push(message);
          }
        });
      }
    };
  });
  await page.goto(url);
  const wait=(fn,arg,timeout=90000)=>page.waitForFunction(fn,{timeout},arg);
  await wait(()=>window.batchTest.catalog?.effectiveSource==="simbad");
  const before=await page.evaluate(()=>window.batchTest.catalog);
  await page.locator("button::-p-text(Gestionar capes)").click();
  await page.locator("button::-p-text(Espai Profund)").click();
  await page.locator('input[aria-label="Magnitud V màxima SIMBAD"]').fill("8");
  await page.locator('[data-resource-id="sky.stars.simbad"] button::-p-text(Descarrega per lots)').click();
  await wait(()=>["DOWNLOADING","READY"].includes(window.batchTest.job?.state));
  if (!cached) await page.screenshot({path:resolve(output,"lots-simbad-descarrega.png")});
  console.log(cached ? "Comprovant biblioteca local V=8" : "Descàrrega real fins a V=8 iniciada al gestor");
  const timer=setInterval(async()=>{
    try { console.log(await page.evaluate(()=>window.batchTest.job?.currentFile || window.batchTest.job?.state)); } catch {}
  },30000);
  try {
    // Poll al procés de prova: no manté una avaluació CDP pendent durant tota l'adquisició.
    const deadline=Date.now()+1200000;
    while (Date.now()<deadline) {
      const state=await page.evaluate(()=>window.batchTest.job?.state);
      if (["READY","ERROR"].includes(state)) break;
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  } finally { clearInterval(timer); }
  const job=await page.evaluate(()=>window.batchTest.job);
  assert.equal(job.state,"READY",JSON.stringify(job));
  await page.evaluate(()=>window.batchTest.ws.send(JSON.stringify({type:"request_catalog_snapshot"})));
  await wait(()=>window.batchTest.catalog?.simbadMagnitudeLimit>=8);
  await wait(()=>window.batchTest.resources?.installedStates["sky.stars.simbad::johnson-v65"]?.manifestData?.magnitudeLimit>=8);
  const result=await page.evaluate(before=>({before,after:window.batchTest.catalog,
    installed:window.batchTest.resources.installedStates["sky.stars.simbad::johnson-v65"],history:window.batchTest.history}),before);
  assert.equal(result.after.reconciliation.gaia,0);
  assert.equal(result.installed.manifestData.starCount,40811);
  assert(result.after.fallbackStarCount>8142);
  await page.screenshot({path:resolve(output,"lots-simbad-complet.png")});
  await writeFile(resolve(output,cached ? "lots-simbad-represa.json" : "lots-simbad.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result.after));
} finally { await browser.close(); }
