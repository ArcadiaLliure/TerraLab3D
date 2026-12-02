/** Fixture GPU aïllada: no s'incorpora cap font sintètica al catàleg real. */
import * as THREE from 'three';
import {STAR_VERTEX_SHADER,STAR_FRAGMENT_SHADER} from '../view/three/shaders/starShader';
import {cameraUniforms,updateCameraUniforms,type CameraPresentation} from '../view/three/cameraPhotometry';
import {StarTrailLayerRendererImpl} from '../view/three/layers/StarTrailLayerRendererImpl';
import {StarPickProvider} from '../view/three/picking/StarPickProvider';
import {DEFAULT_SKY_VISIBILITY} from '../contracts/sky_visibility_defaults';
import {CameraImageRenderer} from '../view/three/CameraImageRenderer';

(window as any).runCameraGpu=()=>{
 const canvas=document.createElement('canvas'),renderer=new THREE.WebGLRenderer({canvas,antialias:false});
 document.body.append(canvas);
 const camera=new THREE.PerspectiveCamera(10,1,.1,2e6),scene=new THREE.Scene();
 const root=new THREE.Group();scene.add(root);
 const transform=new THREE.Matrix3().set(0,0,1,0,1,0,-1,0,0);
 const photo={photo:{zeroMagnitudeElectrons:1e10,skyElectronsPerPixel:0,readNoiseElectrons:4,
   pixelScaleArcsec:3.3,psfSigmaPixels:1,exposureSeconds:2},sigmaCss:1.5,signalZero:30000,
   halfSize:new THREE.Vector2(.8,.8),rotation:0,tracking:false,heightCss:256} as CameraPresentation;
 const uniforms={...cameraUniforms(),u_equatorialToENUMatrix:{value:transform},u_equatorialToViewMatrix:{value:transform},
  u_equatorialViewAnchor:{value:new THREE.Vector3(1,0,0)},u_magnitudeLimit:{value:20},u_useVisualMagnitude:{value:true},
  u_nakedEyeResponse:{value:false},u_pointScale:{value:1},u_devicePixelRatio:{value:1},u_radius:{value:1e6},
  u_zenithMagnitudeLimit:{value:20},u_extinctionCoefficient:{value:0},u_twilightSuppression:{value:0},u_fadeWidthMag:{value:.75},
  u_displayReferenceMagnitude:{value:5.8},u_horizonTexture:{value:null},u_horizonSampleCount:{value:0},
  u_horizonTextureWidth:{value:1},u_horizonTextureHeight:{value:1},u_horizonEnabled:{value:0},u_geometricHorizonDeg:{value:-90}};
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute([1,0,0],3));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute([1,1,1],3));
 geometry.setAttribute('magnitude',new THREE.Float32BufferAttribute([10],1));
 geometry.setAttribute('visualMagnitude',new THREE.Float32BufferAttribute([10],1));
 const material=new THREE.ShaderMaterial({vertexShader:STAR_VERTEX_SHADER,fragmentShader:STAR_FRAGMENT_SHADER,
  uniforms,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false});
 const points=new THREE.Points(geometry,material);points.frustumCulled=false;scene.add(points);
 const resource={resourceId:'fixture',version:'1',role:'general',starCount:1,geometry,material,points,
  equatorialPositions:new Float32Array([1,0,0]),magnitudesArray:new Float32Array([10]),visualMagnitudesArray:new Float32Array([10]),catalogIndices:new Uint32Array([0])} as any;
 const trails=new StarTrailLayerRendererImpl(root,{getResources:()=>new Map([['fixture',resource]]),
  setTrailSuppressed:s=>{points.visible=!s},getCameraPresentation:()=>photo},camera,renderer);
 trails.setTransformState({isValid:true,equatorialToThree:transform} as any);
 const decode=(v:number)=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
 const samples=[];
 for(const dpr of [1,2]){
  renderer.setPixelRatio(dpr);renderer.setSize(256,256);uniforms.u_devicePixelRatio.value=dpr;
  updateCameraUniforms(uniforms,photo,256*dpr,256*dpr);
  for(const magnitude of [10,11])for(const trail of [false,true]){
   geometry.getAttribute('visualMagnitude').setX(0,magnitude);geometry.getAttribute('visualMagnitude').needsUpdate=true;
   resource.magnitudesArray[0]=magnitude;resource.visualMagnitudesArray[0]=magnitude;resource.version=`${magnitude}`;
   trails.setCameraPreview(trail,2,20);trails.update(1);
   renderer.render(scene,camera);
   const gl=renderer.getContext(),pixels=new Uint8Array(256*256*dpr*dpr*4);gl.readPixels(0,0,256*dpr,256*dpr,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   let energy=0,lit=0;for(let i=0;i<pixels.length;i+=4){energy+=decode(pixels[i]!/255)/dpr**2;if(pixels[i])lit++;}
   samples.push({dpr,magnitude,trail,energy,lit});
  }
 }
 const picker=new StarPickProvider({camera,renderer,worldRoot:root,
  transformState:{isValid:true,equatorialToThree:transform,threeToEquatorial:transform.clone().invert()} as any,
  getStarResources:()=>new Map([['fixture',resource]]),getMagnitudeLimit:()=>30,
  getSkyVisibilityState:()=>({...DEFAULT_SKY_VISIBILITY,zenithMagnitudeLimit:30,extinctionCoefficient:0,twilightSuppression:0}),
  getPointScale:()=>1,isStarLayerVisible:()=>true,isResourcePickable:()=>true,getCameraPresentation:()=>photo,usesVisualMagnitude:()=>true});
 const rect=canvas.getBoundingClientRect();camera.updateMatrixWorld(true);
 const center=picker.pick(rect.left+128,rect.top+128)?.ref.resourceId;
 const outside=picker.pick(rect.left+250,rect.top+128);
 resource.visualMagnitudesArray[0]=25;
 const faint=picker.pick(rect.left+128,rect.top+128);
 picker.dispose();
 // Fons 0,2 lineal + PSF: composició HDR abans de la corba i d'una sola gamma.
 trails.setCameraPreview(false,2,20);renderer.setPixelRatio(1);renderer.setSize(256,256);
 uniforms.u_devicePixelRatio.value=1;updateCameraUniforms(uniforms,photo,256,256);
 scene.background=new THREE.Color().setRGB(.2,.2,.2);
 const image=new CameraImageRenderer();
 const profile=(magnitude:number)=>{
  geometry.getAttribute('visualMagnitude').setX(0,magnitude);geometry.getAttribute('visualMagnitude').needsUpdate=true;
  image.render(renderer,scene,camera);
  const gl=renderer.getContext(),pixels=new Uint8Array(256*256*4);gl.readPixels(0,0,256,256,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  return [0,1,2,3,4,6,9,12].map(offset=>pixels[((128*256)+128+offset)*4]);
 };
 const composition={weak:profile(10),bright:profile(4),extreme:profile(-10),metrics:image.metrics()};
 image.dispose();
 trails.dispose();geometry.dispose();material.dispose();renderer.dispose();
 return {samples,picking:{center,outside,faint},composition};
};
