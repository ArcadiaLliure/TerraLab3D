// Selector real; les proves dels botons sense dades intercepten únicament la petició de baixar.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import puppeteer from "puppeteer";

const [url,output] = process.argv.slice(2);
const browser = await puppeteer.launch({executablePath:process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850}});
try {
  const page = await browser.newPage();
  const errors = []; page.on("pageerror",error=>errors.push(error.message));
  await page.evaluateOnNewDocument(()=>{
    window.selectorTest={requests:[]};
    const Native=window.WebSocket;
    window.WebSocket=class extends Native {
      constructor(...args){
        super(...args); window.selectorTest.ws=this;
        this.addEventListener("message",({data})=>{
          if(typeof data!=="string") return;
          const value=JSON.parse(data);
          if(value.type==="star_catalog_status") window.selectorTest.status=value;
          if(value.type==="observation_snapshot") window.selectorTest.observation=value;
        });
      }
      send(data){
        const value=JSON.parse(data);
        if(window.selectorTest.interceptDownloads && value.type==="request_resource_download") {
          window.selectorTest.requests.push(value); return;
        }
        return super.send(data);
      }
    };
  });
  const wait=(fn,arg)=>page.waitForFunction(fn,{timeout:90000},arg);
  const open=async()=>{
    const combo=await page.$('[role="combobox"][aria-label="Catàleg estel·lar"]');
    if(await combo.evaluate(element=>element.getAttribute("aria-expanded"))!=="true") await combo.click();
  };
  const showSky=async()=>{
    await page.click('button[aria-label="Cel"]');
    await page.$eval('[role="combobox"][aria-label="Catàleg estel·lar"]',element=>element.scrollIntoView({block:"center"}));
  };
  const choose=async mode=>{
    await open(); const started=performance.now();
    await page.click(`[role="row"][data-catalog="${mode}"] [role="gridcell"]:first-child button`);
    await wait(mode=>window.selectorTest.status.catalogMode===mode,mode);
    return {milliseconds:performance.now()-started,status:await page.evaluate(()=>window.selectorTest.status)};
  };
  await page.goto(url);
  await wait(()=>window.selectorTest.status?.availableCatalogs?.gaia && window.selectorTest.status?.availableCatalogs?.simbad && window.__terraLab);
  const initial=await page.evaluate(()=>window.selectorTest.status);
  assert.equal(initial.catalogMode,"combined"); assert.equal(initial.automaticSelection,true);
  await showSky(); await open();
  assert.equal(await page.$$eval('[role="grid"] button[aria-label^="Baixar "]',buttons=>buttons.length),2);
  await page.screenshot({path:resolve(output,"selector-catalegs-combinat.png")});
  const modes={simbad:await choose("simbad"),gaia:await choose("gaia"),combined:await choose("combined")};
  assert.equal(modes.simbad.status.reconciliation.gaia,0);
  assert.equal(modes.gaia.status.reconciliation.simbad,0);
  assert(modes.combined.status.reconciliation.exactes+modes.combined.status.reconciliation.astrometriques>0);
  await choose("simbad"); await page.reload();
  await wait(()=>window.selectorTest.status?.catalogMode==="simbad");
  const restored=await page.evaluate(()=>window.selectorTest.status);
  assert.equal(restored.automaticSelection,false);
  await showSky();
  await page.focus('[role="combobox"]'); await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End"); await page.keyboard.press("Enter");
  await wait(()=>window.selectorTest.status.catalogMode==="combined");
  await open(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Escape");
  assert.equal(await page.$eval('[role="combobox"]',element=>element.getAttribute("aria-expanded")),"false");
  // Fixture d'interacció: els fitxers reals es mantenen intactes i no s'envia cap consulta TAP.
  for(const name of ["simbad","gaia"]) {
    await page.evaluate(name=>{
      window.selectorTest.interceptDownloads=true;
      const state=window.selectorTest.status;
      window.selectorTest.savedStatus=state;
      window.selectorTest.ws.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({
        ...state,availableCatalogs:{...state.availableCatalogs,[name]:false},
      })}));
    },name);
    await open(); await page.click(`button[aria-label="Baixar ${name==="simbad" ? "SIMBAD" : "Gaia"}"]`);
    const resource = name === "simbad" ? "sky.stars.simbad" : "sky.stars.full";
    await page.locator(`[data-resource-id="${resource}"] button::-p-text(Descarrega per lots)`).click();
    await page.click('button[aria-label="Tanca el gestor de recursos"]');
    assert.equal(await page.evaluate(()=>window.selectorTest.status.catalogMode),"combined");
    await page.evaluate(()=>{
      window.selectorTest.ws.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(window.selectorTest.savedStatus)}));
      window.selectorTest.ws.send(JSON.stringify({type:"request_catalog_snapshot"}));
    });
  }
  const requests=await page.evaluate(()=>window.selectorTest.requests);
  assert.deepEqual(requests.map(r=>r.resourceId),["sky.stars.simbad","sky.stars.full"]);
  await page.evaluate(()=>window.selectorTest.interceptDownloads=false);
  assert.deepEqual(errors,[]);
  const result={initial,modes,restored,keyboard:true,downloadRequestsIntercepted:requests,errors};
  await writeFile(resolve(output,"selector-catalegs.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({initial:initial.catalogMode,modes:Object.fromEntries(Object.entries(modes).map(([k,v])=>[k,v.status.generalStarCount+v.status.fallbackStarCount])),keyboard:true,downloads:requests.length}));
} finally { await browser.close(); }
