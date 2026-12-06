/** Regressió WebGL del revelat V3 amb un disc de senyal uniforme. */
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import puppeteer from 'puppeteer';

const {outputFiles} = await build({bundle:true,write:false,stdin:{
  resolveDir:dirname(fileURLToPath(import.meta.url)),
  contents:`
    import * as THREE from 'three';
    import {CameraImageRenderer} from '../view/three/CameraImageRenderer';
    window.measureLimb = () => {
      const size=256, radius=100, background=.01, surface=.06;
      const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true});
      renderer.setSize(size,size);
      const post=new CameraImageRenderer();
      const camera=new THREE.PerspectiveCamera(1.12,1,0.1,1000);
      const chord2=2-2/Math.hypot(1,Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*2*radius/size);
      const signal=new Float32Array(size*size*4);
      const center=size/2;
      for(let y=0;y<size;y++) for(let x=0;x<size;x++){
        const d=Math.hypot(x+.5-center,y+.5-center);
        const value=d<radius?(x===center && y===center?.99:surface):(x===center+115 && y===center?surface:background);
        signal.fill(value,(y*size+x)*4,(y*size+x)*4+3);
        signal[(y*size+x)*4+3]=1;
      }
      const texture=new THREE.DataTexture(signal,size,size,THREE.RGBAFormat,THREE.FloatType);
      texture.needsUpdate=true;
      const u=post.material.uniforms;
      u.u_image.value=texture;
      u.u_v3.value=true;
      u.u_background.value=background;
      u.u_ceiling.value=.8;
      u.u_singleNoise.value=.0001;
      u.u_lunarDisc.value.set(0,0,-1,chord2);
      u.u_lunarInvProjection.value.copy(camera.projectionMatrixInverse);
      u.u_lunarTap.value.set(1/size,1/size);
      const gl=renderer.getContext();
      function read(x,y){
        const color=new Uint8Array(4);
        gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,color);
        return color[1];
      }
      function run(develop, lunarMean){
        u.u_develop.value=develop;
        u.u_lunarMean.value=lunarMean;
        renderer.render(post.scene,post.camera);
        return {disc:[30,85,90,95,98,99].map(r=>read(center+r,center)),
          sky:[read(center+100,center),read(center+115,center)],
          saturated:read(center,center)};
      }
      const result={lunar:run(true,.05), general:run(true,0),
        off:run(false,.05), offControl:run(false,0)};
      texture.dispose();
      post.dispose();
      renderer.dispose();
      return result;
    };`
}});
const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_BIN,
  args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  page.on('console', message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addScriptTag({content:outputFiles[0].text});
  const result=await page.evaluate(()=>window.measureLimb());
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(result));
  assert(result.lunar.disc[0]>80,'El revelat lunar ha d’actuar al disc');
  assert(Math.max(...result.lunar.disc)-Math.min(...result.lunar.disc)<=1,
    'Un disc de senyal uniforme no pot guanyar una franja clara al limbe');
  assert.deepEqual(result.lunar.sky,result.general.sky);
  assert.equal(result.lunar.saturated,result.general.saturated);
  assert.deepEqual(result.off,result.offControl);
} finally {
  await browser.close();
}
