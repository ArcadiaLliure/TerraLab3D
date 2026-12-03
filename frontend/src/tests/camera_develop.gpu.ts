/** Oracle de composició: lectures GPU comparades amb un calculador CPU en double. */
import * as THREE from 'three';
import {CameraImageRenderer} from '../view/three/CameraImageRenderer';

const weights=[.2126,.7152,.0722];
function srgbToLinear(c:number):number {
 return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);
}
function reference(raw:number[],background:number,ceiling:number,stretch:number):number[] {
 if(background>=ceiling)return raw;
 const signal=raw.map(v=>Math.max(0,(v-background)/Math.max(.00001,1-background)));
 const intensity=signal.reduce((sum,v,i)=>sum+v*weights[i]!,0);
 const curve=(x:number)=>Math.asinh(stretch*x)/Math.asinh(stretch);
 const targetY=srgbToLinear(curve(intensity));
 const rgb=signal.map(v=>v*targetY/Math.max(intensity,1e-20));
 const independent=signal.map(v=>srgbToLinear(curve(v)));
 let mix=1;
 for(let c=0;c<3;c++)if(rgb[c]!>1)mix=Math.min(mix,(1-independent[c]!)/(rgb[c]!-independent[c]!));
 return rgb.map((v,c)=>independent[c]!+(v-independent[c]!)*Math.max(0,Math.min(1,mix)));
}

(window as any).runCameraDevelop=()=>{
 const renderer=new THREE.WebGLRenderer({antialias:false});document.body.append(renderer.domElement);
 renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(10,1,.1,2e6),image=new CameraImageRenderer();
 const results=[];
 // Fonts artificials de banc; cap font ni posició de producció es modifica.
 for(const mode of ['camera','telescope'])for(const dpr of [1,2])for(const count of [1,29])for(const background of [.015625,1.5])
 for(const source of [[0,0,0],[.0005,.001,.002],[.004,.003,.001],[1,.2,.05],[2,2,2]]) {
  renderer.setPixelRatio(dpr);renderer.setSize(128,128);
  const target=new THREE.WebGLRenderTarget(128*dpr,128*dpr,{type:THREE.FloatType,depthBuffer:false});
  scene.background=new THREE.Color().setRGB(...source.map(v=>v+background) as [number,number,number]);
  const noise=background<1?Math.sqrt((background*50000+16)/count):0;
  const photo={modelId:'terralab.reference-camera.v3',zeroMagnitudeElectrons:1e10,
   skyElectronsPerPixel:background*50000,readNoiseElectrons:4,fullWellElectrons:50000,digitalGain:1,
   pixelScaleArcsec:140,psfSigmaPixels:1,frameCount:count,backgroundNoiseElectrons:noise};
  const read=(develop:boolean)=>{
   image.setObservation({mode,camera:{trackingEnabled:true,frameRotationDeg:0},
    telescope:{observationKind:'photographic',photography:{trackingEnabled:true,frameRotationDeg:0}},
    field:{widthDeg:7,heightDeg:7},photographicPreview:{...photo,autoDevelop:develop}} as any);
   renderer.setRenderTarget(target);image.render(renderer,scene,camera);
   const p=new Float32Array(128*128*dpr*dpr*4);renderer.readRenderTargetPixels(target,0,0,128*dpr,128*dpr,p);return p;
  };
  const raw=read(false),developed=read(true),height=128;
  const singleNoise=noise*Math.sqrt(count)/50000;
  const stretch=Math.max(1,Math.min(10000,.18/Math.max(singleNoise,.00001)));
  let maxError=0,maxChromaError=0,outsideDifference=0,finite=true;const channelMeans=[0,0,0];let n=0;
  for(let y=0;y<128*dpr;y++)for(let x=0;x<128*dpr;x++){
   const i=(y*128*dpr+x)*4;
   if(x<8*dpr||y<8*dpr){for(let c=0;c<3;c++)outsideDifference=Math.max(outsideDifference,Math.abs(raw[i+c]!-developed[i+c]!));}
   if(x<40*dpr||x>=88*dpr||y<40*dpr||y>=88*dpr)continue;
   const expected=reference(Array.from(raw.slice(i,i+3)),background,1,stretch);
   if(background<1&&Math.max(...expected)<.99){
    const signal=Array.from(raw.slice(i,i+3),v=>Math.max(0,v-background));
    const sourceY=signal.reduce((sum,v,c)=>sum+v*weights[c]!,0);
    const outputY=weights.reduce((sum,v,c)=>sum+v*developed[i+c]!,0);
    if(sourceY>1e-8&&outputY>1e-8)for(let c=0;c<3;c++)
     maxChromaError=Math.max(maxChromaError,Math.abs(signal[c]!/sourceY-developed[i+c]!/outputY));
   }
   for(let c=0;c<3;c++){
    maxError=Math.max(maxError,Math.abs(developed[i+c]!-expected[c]!));
    finite&&=Number.isFinite(developed[i+c])&&developed[i+c]!>=0&&developed[i+c]!<=1.00001;
    channelMeans[c]!+=developed[i+c]!;
   }
   n++;
  }
  results.push({mode,dpr,count,background,source,stretch,maxError,maxChromaError,outsideDifference,finite,mean:channelMeans.map(v=>v/n)});
  target.dispose();
 }
 image.dispose();renderer.dispose();return results;
};
