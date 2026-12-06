import * as THREE from "three";
import { CameraImageRenderer } from "../view/three/CameraImageRenderer";
import { cameraPresentation } from "../view/three/cameraPhotometry";
import { rasterUranusCameraRings, type UranusCameraRingInput } from "../view/three/UranusCameraRingLayer";
import type { ObservationSnapshotMessage } from "../contracts/observation_contracts";
import type { UranusRingPhotoSample } from "../contracts/uranus_ring_contracts";
import type { SolarSystemBodyState } from "../contracts/solar_system_contracts";

const align = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as const;
const fixture: UranusRingPhotoSample = {
  schema: "terralab.uranus-ring-photo.v1", status: "validated", band: "V",
  provenance: "SINTÈTIC, NOMÉS BANC GPU", timestampUtc: "2026-07-09T00:00:00Z",
  observerGeneration: 1, heliocentricDistanceAu: 20,sunDirectionENU:[0,0,-1],
  components: [{id:"epsilon",focalToENUQuaternion:align,semiMajorKm:51149,eccentricity:0.0079,
    radiance:{kind:"uniform",innerKm:51120,outerKm:51180,radialIntegralKm:.24}}],
};
const body = {
  id:"uranus",naifId:799,directionENU:[0,0,1],distanceKm:2.85e9,radiiKm:[25559,25559,24973],
  bodyToSunDirectionENU:[0,0,-1],quality:"precise",
  orientation:{quality:"IAU_MODEL",bodyToENUQuaternion:align,equatorialToENUQuaternion:align},
} as SolarSystemBodyState;
const photo = {modelId:"terralab.reference-camera.v3",referenceDetector:true,
  zeroMagnitudeElectrons:4e11,atmosphericTransmission:.8,fullWellElectrons:60000,digitalGain:1,
  skyElectronsPerPixel:1200,psfSigmaPixels:.8,pixelScaleArcsec:.15,
  frameCount:10_000_000,backgroundNoiseElectrons:0,autoDevelop:false};
const input: UranusCameraRingInput={sample:fixture,body,transmissionV:.8};

(window as unknown as {testUranusPhoto: () => object}).testUranusPhoto = () => {
  const size=128;
  const renderer=new THREE.WebGLRenderer({antialias:false});
  renderer.setSize(size,size);document.body.append(renderer.domElement);
  renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
  const observation={mode:"camera",camera:{trackingEnabled:true,frameRotationDeg:0},
    field:{widthDeg:.004,heightDeg:.004},photographicPreview:photo} as unknown as ObservationSnapshotMessage;
  const camera=new THREE.PerspectiveCamera(.006,1,.1,2e6);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color().setRGB(.02,.02,.02);
  const image=new CameraImageRenderer();
  image.setObservation(observation);
  const target=new THREE.WebGLRenderTarget(size,size,{type:THREE.FloatType,depthBuffer:false});
  const read=(arg:UranusCameraRingInput|null)=>{
    renderer.setRenderTarget(target);image.render(renderer,scene,camera,arg);
    const data=new Float32Array(size*size*4);
    renderer.readRenderTargetPixels(target,0,0,size,size,data);
    return data;
  };
  const blank=read(null), drawn=read(input), removed=read(null);
  const geometry=cameraPresentation(observation,camera,size)!;
  const raster=rasterUranusCameraRings(input,camera,size,size,geometry)!;
  const dimRaster=rasterUranusCameraRings({...input,transmissionV:.4},camera,size,size,geometry)!;
  const sum=(values:Float32Array)=>values.reduce((a,b)=>a+b,0);
  let peak=0,center=0,corner=0,unchanged=true,channelError=0,shapeError=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(y*size+x);
    const differential=drawn[i]!-blank[i]!;
    peak=Math.max(peak,differential);
    if(x===64&&y===64)center=differential;
    if(x<8||y<8)corner=Math.max(corner,Math.abs(differential));
    channelError=Math.max(channelError,Math.abs(differential-(drawn[i+1]!-blank[i+1]!)));
    unchanged&&=blank[i]===removed[i];
    if(Math.abs(x-63.5)<35&&Math.abs(y-63.5)<35&&x>=raster.x&&y>=raster.y&&x<raster.x+raster.width&&y<raster.y+raster.height){
      const expected=raster.linearV[(y-raster.y)*raster.width+x-raster.x]!;
      shapeError=Math.max(shapeError,Math.abs(expected-differential));
    }
  }
  // Mateixa amplada equivalent, però amb una banda trenta vegades més estreta.
  const epsilon=fixture.components[0]!;
  const narrow={...input,sample:{...fixture,components:[{...epsilon,radiance:{
    kind:"uniform" as const,innerKm:51149,outerKm:51151,radialIntegralKm:.24,
  }}]}};
  const shifted={...input,body:{...body,directionENU:[.000012,0,1] as const}};
  read(input);
  const shiftedBody=read(shifted);
  // En canviar el centre amb la mateixa mostra, la textura no pot quedar en memòria cau.
  read(null);
  const recomputed=read(shifted);
  const signal=(pixels:Float32Array,x0=0,x1=size,y0=0,y1=size)=>{
    let total=0;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++) {
      const i=4*(y*size+x);
      total+=pixels[i]!-blank[i]!;
    }
    return total;
  };
  const maxDifference=(a:Float32Array,b:Float32Array)=>a.reduce(
    (max,value,index)=>Math.max(max,Math.abs(value-b[index]!)),0);
  const inclined=(openingDeg:number,sunSign:-1|1):UranusCameraRingInput=>{
    const angle=(Math.PI/2+THREE.MathUtils.degToRad(90-openingDeg))/2;
    return {...input,sample:{...fixture,sunDirectionENU:[sunSign,0,0],
      components:[{...epsilon,focalToENUQuaternion:[Math.sin(angle),0,0,Math.cos(angle)]}]}};
  };
  const fromEast=read(inclined(12,1)), fromWest=read(inclined(12,-1));
  const edge=read(inclined(.5,1));
  const slope=read(inclined(2,1));
  const narrowPhoto=read(narrow);
  target.dispose();image.dispose();renderer.dispose();
  return {peak,center,corner,unchanged,channelError,shapeError,captured:sum(raster.linearV),
    dimRatio:sum(dimRaster.linearV)/sum(raster.linearV),width:raster.width,height:raster.height,
    subpixelRatio:signal(narrowPhoto)/signal(drawn),
    moved: maxDifference(drawn,shiftedBody), stale: maxDifference(shiftedBody,recomputed),
    eastShadow: signal(fromEast,20,45,57,71), eastLit: signal(fromEast,83,108,57,71),
    westShadow: signal(fromWest,83,108,57,71), westLit: signal(fromWest,20,45,57,71),
    edge: maxDifference(edge,blank), justOutsideEdge: signal(slope)};
};
