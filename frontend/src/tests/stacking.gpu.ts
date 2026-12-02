/** Banc GPU: fonts artificials exclusivament aïllades del catàleg de producció. */
import * as THREE from 'three';
import {STAR_VERTEX_SHADER, STAR_FRAGMENT_SHADER} from '../view/three/shaders/starShader';
import {cameraUniforms, updateCameraUniforms, type CameraPresentation} from '../view/three/cameraPhotometry';
import {CameraImageRenderer} from '../view/three/CameraImageRenderer';

(window as any).runStackingGpu=()=>{
 const renderer=new THREE.WebGLRenderer({antialias:false});
 document.body.append(renderer.domElement);
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(10,1,.1,2e6);
 const transform=new THREE.Matrix3().set(0,0,1,0,1,0,-1,0,0);
 const uniforms={...cameraUniforms(),u_equatorialToENUMatrix:{value:transform},u_equatorialToViewMatrix:{value:transform},
  u_equatorialViewAnchor:{value:new THREE.Vector3(1,0,0)},u_magnitudeLimit:{value:30},u_useVisualMagnitude:{value:true},
  u_nakedEyeResponse:{value:false},u_pointScale:{value:1},u_devicePixelRatio:{value:1},u_radius:{value:1e6},
  u_zenithMagnitudeLimit:{value:30},u_extinctionCoefficient:{value:0},u_twilightSuppression:{value:0},u_fadeWidthMag:{value:.75},
  u_displayReferenceMagnitude:{value:5.8},u_horizonTexture:{value:null},u_horizonSampleCount:{value:0},
  u_horizonTextureWidth:{value:1},u_horizonTextureHeight:{value:1},u_horizonEnabled:{value:0},u_geometricHorizonDeg:{value:-90}};
 const geometry=new THREE.BufferGeometry();
 for(const [key,data,size] of [['position',[1,0,0],3],['color',[1,1,1],3],['magnitude',[10],1],['visualMagnitude',[10],1]] as const)
  geometry.setAttribute(key,new THREE.Float32BufferAttribute(data,size));
 const material=new THREE.ShaderMaterial({vertexShader:STAR_VERTEX_SHADER,fragmentShader:STAR_FRAGMENT_SHADER,
  uniforms,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false});
 const points=new THREE.Points(geometry,material);points.frustumCulled=false;scene.add(points);
 const samples=[];
 for(const dpr of [1,2]){
  renderer.setPixelRatio(dpr);renderer.setSize(512,512);uniforms.u_devicePixelRatio.value=dpr;
  const target=new THREE.WebGLRenderTarget(512*dpr,512*dpr,{type:THREE.FloatType,depthBuffer:false});
  for(const color of [[1,1,1],[.527115,.672443,1],[1,.3,.1]])
  for(const sigma of [1.5,3])for(const q of [.15,.8,1])for(const cap of [.2,.7])for(const peak of [.05,.4,4,400]){
   geometry.getAttribute('color').setXYZ(0,...color as [number,number,number]);geometry.getAttribute('color').needsUpdate=true;
   const state={photo:{modelId:'terralab.reference-camera.v3',zeroMagnitudeElectrons:1e12,skyElectronsPerPixel:0,
    readNoiseElectrons:4,pixelScaleArcsec:3,psfSigmaPixels:1,exposureSeconds:20,frameCount:1},
    sigmaCss:sigma,signalZero:peak*2*Math.PI*sigma*sigma*1e4,tracking:true,
    halfSize:new THREE.Vector2(.99,.99),rotation:0,heightCss:512,saturationCss:cap,sensorBlurRatio:q} as CameraPresentation;
   updateCameraUniforms(uniforms,state,512*dpr,512*dpr);
   uniforms.u_photoMaxPointSize.value=renderer.getContext().getParameter(renderer.getContext().ALIASED_POINT_SIZE_RANGE)[1];
   renderer.setRenderTarget(target);renderer.render(scene,camera);
   const pixels=new Float32Array(512*512*dpr*dpr*4);renderer.readRenderTargetPixels(target,0,0,512*dpr,512*dpr,pixels);
   let energy=0,max=0;for(let i=0;i<pixels.length;i+=4){
    const luminance=.2126*pixels[i]!+.7152*pixels[i+1]!+.0722*pixels[i+2]!;
    energy+=luminance/dpr**2;max=Math.max(max,luminance);
   }
   samples.push({dpr,sigma,q,cap,peak,color,energy,max});
  }
  target.dispose();
 }
 points.visible=false;renderer.setPixelRatio(1);renderer.setSize(256,256);
 scene.background=new THREE.Color().setRGB(.1,.1,.1);
 const image=new CameraImageRenderer(),target=new THREE.WebGLRenderTarget(256,256,{type:THREE.FloatType,depthBuffer:false});
 const noise=[],bench=[];
 for(const count of [1,16,10000]){
  image.setObservation({mode:'camera',camera:{trackingEnabled:true,frameRotationDeg:0},
   field:{widthDeg:9,heightDeg:9},photographicPreview:{modelId:'terralab.reference-camera.v3',
    zeroMagnitudeElectrons:1e10,skyElectronsPerPixel:5000,readNoiseElectrons:4,
    fullWellElectrons:50000,digitalGain:1,pixelScaleArcsec:140,psfSigmaPixels:1,
    frameCount:count,backgroundNoiseElectrons:Math.sqrt(5016/count),autoDevelop:false}} as any);
  renderer.setRenderTarget(target);image.render(renderer,scene,camera);
  const pixels=new Float32Array(256*256*4);renderer.readRenderTargetPixels(target,0,0,256,256,pixels);
  let sum=0,square=0,n=0;for(let y=40;y<216;y++)for(let x=40;x<216;x++){
   const value=pixels[(y*256+x)*4]!;sum+=value;square+=value*value;n++;
  }
  noise.push({count,mean:sum/n,sigma:Math.sqrt(square/n-(sum/n)**2)});
  const times=[];for(let i=0;i<30;i++){
   const start=performance.now();image.render(renderer,scene,camera);renderer.getContext().finish();times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);bench.push({count,medianMs:times[15],p95Ms:times[28],image:image.metrics(),memory:{...renderer.info.memory}});
 }
 target.dispose();image.dispose();geometry.dispose();material.dispose();renderer.dispose();
 return {samples,noise,bench};
};
