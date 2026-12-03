/** Mostreig de la PSF real: flux i centroid a fases fraccionàries de píxel. */
import * as THREE from 'three';
import {STAR_VERTEX_SHADER,STAR_FRAGMENT_SHADER} from '../view/three/shaders/starShader';
import {cameraUniforms,updateCameraUniforms,type CameraPresentation} from '../view/three/cameraPhotometry';

(window as any).runPointSampling=()=>{
 const renderer=new THREE.WebGLRenderer({antialias:false});document.body.append(renderer.domElement);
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
 const material=new THREE.ShaderMaterial({vertexShader:STAR_VERTEX_SHADER,fragmentShader:STAR_FRAGMENT_SHADER,uniforms,
  blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false});
 const points=new THREE.Points(geometry,material);points.frustumCulled=false;scene.add(points);
 const samples=[];
 for(const dpr of [1,2]){
  renderer.setPixelRatio(dpr);renderer.setSize(128,128);uniforms.u_devicePixelRatio.value=dpr;
  const width=128*dpr,target=new THREE.WebGLRenderTarget(width,width,{type:THREE.FloatType,depthBuffer:false});
  for(const sigma of [.45,.6,1.5])for(const peak of [.05,4]){
   const state={photo:{modelId:'terralab.reference-camera.v3',zeroMagnitudeElectrons:1e12,skyElectronsPerPixel:0,
    readNoiseElectrons:4,pixelScaleArcsec:3,psfSigmaPixels:1,exposureSeconds:20,frameCount:1},
    sigmaCss:sigma,signalZero:peak*2*Math.PI*sigma*sigma*1e4,tracking:true,
    halfSize:new THREE.Vector2(.99,.99),rotation:0,heightCss:128,saturationCss:.2,sensorBlurRatio:.15} as CameraPresentation;
   updateCameraUniforms(uniforms,state,width,width);
   uniforms.u_photoMaxPointSize.value=renderer.getContext().getParameter(renderer.getContext().ALIASED_POINT_SIZE_RANGE)[1];
   const phases=[];
   for(let phase=0;phase<=1;phase+=.125){
    const x=64+phase/dpr,y=64+.27/dpr;
    const tan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    geometry.getAttribute('position').setXYZ(0,1,(y/64-1)*tan,(x/64-1)*tan);geometry.getAttribute('position').needsUpdate=true;
    renderer.setRenderTarget(target);renderer.render(scene,camera);
    const pixels=new Float32Array(width*width*4);renderer.readRenderTargetPixels(target,0,0,width,width,pixels);
    let flux=0,cx=0,cy=0,maximum=0;
    for(let py=0;py<width;py++)for(let px=0;px<width;px++){
     const v=pixels[(py*width+px)*4]!/dpr**2;flux+=v;cx+=v*(px+.5)/dpr;cy+=v*(py+.5)/dpr;maximum=Math.max(maximum,v*dpr**2);
    }
    phases.push({phase,flux,cx:cx/flux,cy:cy/flux,expectedX:x,expectedY:y,maximum});
   }
   const mean=phases.reduce((v,p)=>v+p.flux,0)/phases.length;
   samples.push({dpr,sigma,peak,phases,fluxVariation:(Math.max(...phases.map(p=>p.flux))-Math.min(...phases.map(p=>p.flux)))/mean,
    maxCentroidError:Math.max(...phases.map(p=>Math.hypot(p.cx-p.expectedX,p.cy-p.expectedY)))});
  }
  target.dispose();
 }
 geometry.dispose();material.dispose();renderer.dispose();return samples;
};
