// Metadades reals retardades: Baixar ha d'obrir la fitxa demanada.
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import puppeteer from "puppeteer";

const [url,output] = process.argv.slice(2);
const browser = await puppeteer.launch({executablePath:process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--enable-unsafe-swiftshader"],defaultViewport:{width:1280,height:850}});
try {
  const page=await browser.newPage();
  const errors=[]; page.on("pageerror",error=>errors.push(error.message));
  await page.evaluateOnNewDocument(()=>{
    window.resourceModalTest={held:[],released:false}; const Native=window.WebSocket;
    window.WebSocket=class extends Native {
      constructor(...args){
        super(...args); window.resourceModalTest.ws=this;
        this.addEventListener("message",event=>{
          if(typeof event.data !== "string") return;
          const message=JSON.parse(event.data);
          if(message.type==="resource_catalog_snapshot" && !window.resourceModalTest.released){
            window.resourceModalTest.held.push(event.data);event.stopImmediatePropagation();
          }
        },true);
      }
      send(data){
        const message=JSON.parse(data);
        if(["request_resource_download","delete_resource"].includes(message.type)) throw Error("Aquesta prova no pot modificar dades");
        super.send(data);
      }
    };
  });
  await page.goto(url);
  await page.waitForFunction(()=>window.__terraLab && document.querySelector('[aria-label="Cel"]'));
  await page.click('[aria-label="Cel"]');
  await page.$eval('[role="combobox"]',element=>element.scrollIntoView({block:"center"}));
  await page.click('[role="combobox"]');await page.click('[aria-label="Baixar Gaia"]');
  await page.waitForFunction(()=>window.resourceModalTest.held.length>0);
  assert.equal(await page.$('[aria-label="Magnitud G màxima Gaia"]'),null);
  const delayedSnapshots=await page.evaluate(()=>{
    const state=window.resourceModalTest;state.released=true;
    for(const data of state.held) state.ws.dispatchEvent(new MessageEvent("message",{data}));
    return state.held.length;
  });
  await page.waitForSelector('[aria-label="Magnitud G màxima Gaia"]',{visible:true});
  const card=await page.$eval('[data-resource-id="sky.stars.full"]',element=>element.textContent);
  assert(card.includes("43.701.261") && card.includes("fins a G=15"));
  assert(!card.includes("G < 8") && !card.includes("TAP_QUERY"));
  await page.screenshot({path:resolve(output,"biblioteca-gaia-gestio.png")});
  await page.evaluate(()=>window.__terraLab.bridge.setObservationMode("eye",1000));
  assert.deepEqual(errors,[]);
  const result={delayedSnapshots,card,errors};
  await writeFile(resolve(output,"gestor-metadades-retardades.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
} finally {await browser.close();}
