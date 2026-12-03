import * as THREE from 'three';
import {DeepSkyRenderer} from '../view/three/DeepSkyRenderer';
import {CameraImageRenderer} from '../view/three/CameraImageRenderer';

(window as any).runNgcOverlay=()=>{
 const renderer=new THREE.WebGLRenderer({antialias:false});document.body.append(renderer.domElement);
 const scene=new THREE.Scene(),parent=new THREE.Group(),camera=new THREE.PerspectiveCamera(6,1,.1,2e6);
 scene.add(parent);scene.background=new THREE.Color(0);camera.up.set(0,0,-1);camera.lookAt(0,1,0);camera.updateMatrixWorld(true);
 const ngc=new DeepSkyRenderer(),image=new CameraImageRenderer();ngc.attachToParent(parent);
 const samples=[];
 for(const mode of ['camera','telescope'])for(const dpr of [1,2])for(const size of [60,180]){
  renderer.setPixelRatio(dpr);renderer.setSize(256,256);
  const buffer=new ArrayBuffer(68),layout:Record<string,{offset:number}>={};
  let offset=0;
  for(const [key,values] of Object.entries({equatorialDirections:[0,1,0],northTangents:[0,0,-1],eastTangents:[1,0,0],
   majorAxisArcmin:[size],minorAxisArcmin:[size],positionAngleDeg:[0],magnitude:[4],surfaceBrightness:[12]})){
   layout[key]={offset};new Float32Array(buffer,offset,values.length).set(values);offset+=values.length*4;
  }
  for(const [key,value] of Object.entries({familyCode:2,flags:0,catalogIndex:0})){
   layout[key]={offset};new Uint32Array(buffer,offset,1)[0]=value;offset+=4;
  }
  ngc.registerBinaryResource({resourceId:'ngc-fixture',recordCount:1,version:String(size),bufferLayout:layout},buffer);
  const render=(develop:boolean)=>{
   image.setObservation({mode,camera:{trackingEnabled:true,frameRotationDeg:0},
    telescope:{observationKind:'photographic',photography:{trackingEnabled:true,frameRotationDeg:0}},field:{widthDeg:5.4,heightDeg:3.6},
    photographicPreview:{modelId:'terralab.reference-camera.v3',pixelScaleArcsec:3.3,psfSigmaPixels:1,
     zeroMagnitudeElectrons:1e9,digitalGain:8,fullWellElectrons:50000,skyElectronsPerPixel:0,
     backgroundNoiseElectrons:0,frameCount:20,autoDevelop:develop}} as any);
   renderer.autoClear=true;image.render(renderer,scene,camera);ngc.renderOverlay(renderer,scene,camera);
   const gl=renderer.getContext(),pixels=new Uint8Array(256*256*dpr*dpr*4);gl.readPixels(0,0,256*dpr,256*dpr,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   return pixels;
  };
  const plain=render(false),developed=render(true);
  let different=0,lit=0;for(let i=0;i<plain.length;i++)if(plain[i]!==developed[i])different++;
  for(let x=128*dpr;x<256*dpr;x++)if(plain[((128*dpr)*(256*dpr)+x)*4]!>10)lit++;
  samples.push({mode,dpr,size,different,strokeCss:lit/dpr,restoredLayers:camera.layers.mask===1,
   restoredBackground:scene.background!==null});
 }
 ngc.dispose();image.dispose();renderer.dispose();return samples;
};
