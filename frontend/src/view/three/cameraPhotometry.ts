import * as THREE from "three";
import type { ObservationSnapshotMessage,PhotographicPreviewSnapshot } from "../../contracts/observation_contracts";
import {cameraOverlayHalfSize} from "./layers/ImagingPreviewLayerRenderer";
import {activeCapture} from '../../contracts/observation_contracts';

export interface CameraPresentation {
  photo:PhotographicPreviewSnapshot;
  sigmaCss:number;
  signalZero:number;
  tracking:boolean;
  halfSize:THREE.Vector2;
  rotation:number;
  heightCss:number;
  saturationCss?:number;
  sensorBlurRatio?:number;
}

/** Projecció de la PSF del detector a la pantalla; no canvia els fotons captats. */
export function cameraPresentation(snapshot:ObservationSnapshotMessage|null,camera:THREE.PerspectiveCamera,height:number):CameraPresentation|null {
  const photo=snapshot?.photographicPreview,field=snapshot?.field;
  const capture=activeCapture(snapshot);
  if(!capture || !photo || !['terralab.reference-camera.v2','terralab.reference-camera.v3'].includes(photo.modelId) || !field) return null;
  const cssPerArcsec=camera.projectionMatrix.elements[5]!*height/2*Math.PI/(180*3600);
  const scale=photo.pixelScaleArcsec!;
  const samplesPerCss=1/(cssPerArcsec*scale);
  const sigmaCss=Math.hypot(photo.psfSigmaPixels!*scale*cssPerArcsec,.45);
  const fovH=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*camera.aspect));
  return {photo,sigmaCss,signalZero:photo.zeroMagnitudeElectrons!*photo.digitalGain!/
    (photo.fullWellElectrons!*samplesPerCss*samplesPerCss),tracking:capture.trackingEnabled,
    halfSize:new THREE.Vector2(...cameraOverlayHalfSize(field.widthDeg,field.heightDeg,fovH,camera.aspect)),
    rotation:THREE.MathUtils.degToRad(capture.frameRotationDeg),heightCss:height,
    saturationCss:Math.max(0,Math.min(1,photo.digitalGain!)-photo.skyElectronsPerPixel!*photo.digitalGain!/photo.fullWellElectrons!)*
      (photo.psfSigmaPixels!/(samplesPerCss*sigmaCss))**2,
    sensorBlurRatio:photo.psfSigmaPixels!/(samplesPerCss*sigmaCss)};
}

export function cameraSnr(magnitude:number,eqZ:number,extinction:number,state:CameraPresentation):number {
  const p=state.photo;
  const signal=p.zeroMagnitudeElectrons!*10**(-.4*(magnitude+extinction));
  const trail=state.tracking?0:15.041067*p.exposureSeconds!*Math.sqrt(Math.max(0,1-eqZ*eqZ))/p.pixelScaleArcsec!;
  const pixels=4*Math.PI*p.psfSigmaPixels!**2+2*p.psfSigmaPixels!*trail;
  return Math.sqrt(p.frameCount??1)*signal/Math.sqrt(signal+pixels*(p.skyElectronsPerPixel!+p.readNoiseElectrons!**2));
}

export function outsidePhotograph(x:number,y:number,state:CameraPresentation):boolean {
 const c=Math.cos(state.rotation),s=Math.sin(state.rotation);
 return Math.abs(c*x+s*y)>state.halfSize.x || Math.abs(-s*x+c*y)>state.halfSize.y;
}

export function cameraUniforms() {
 return {u_photographic:{value:false},u_photoSignalZero:{value:0},u_photoSigmaCss:{value:.45},u_photoMaxPointSize:{value:64},
  u_photoZeroElectrons:{value:0},u_photoSkyElectrons:{value:0},u_photoReadNoise:{value:4},u_photoFrameCount:{value:1},
  u_photoV3:{value:false},u_photoSaturationCss:{value:1},u_photoSensorBlurRatio:{value:1},
  u_photoPixelScale:{value:1},u_photoSigmaSensor:{value:1},u_photoTracking:{value:true},u_photoExposure:{value:0},
  u_photoHalfSize:{value:new THREE.Vector2(1,1)},u_photoRotation:{value:0},u_photoDpr:{value:1},u_photoViewport:{value:new THREE.Vector2(1,1)}};
}

export function updateCameraUniforms(uniforms:Record<string,THREE.IUniform>,state:CameraPresentation|null,width:number,height:number):void {
 uniforms.u_photographic!.value=state!==null;
 if(!state)return;
 const p=state.photo;
 for(const [key,value] of Object.entries({u_photoSignalZero:state.signalZero,u_photoSigmaCss:state.sigmaCss,
  u_photoZeroElectrons:p.zeroMagnitudeElectrons,u_photoSkyElectrons:p.skyElectronsPerPixel,u_photoReadNoise:p.readNoiseElectrons,
  u_photoFrameCount:p.frameCount??1,
  u_photoV3:p.modelId==='terralab.reference-camera.v3',u_photoSaturationCss:state.saturationCss??1,
  u_photoSensorBlurRatio:state.sensorBlurRatio??1,
  u_photoPixelScale:p.pixelScaleArcsec,u_photoSigmaSensor:p.psfSigmaPixels,u_photoTracking:state.tracking,
  u_photoExposure:p.exposureSeconds,u_photoRotation:state.rotation,u_photoDpr:height/state.heightCss})) uniforms[key]!.value=value;
 uniforms.u_photoHalfSize!.value.copy(state.halfSize);uniforms.u_photoViewport!.value.set(width,height);
}

export const CAMERA_GLSL = `
 uniform bool u_photographic,u_photoTracking;
 uniform float u_photoSignalZero,u_photoSigmaCss,u_photoZeroElectrons,u_photoSkyElectrons,u_photoReadNoise;
 uniform float u_photoPixelScale,u_photoSigmaSensor,u_photoExposure,u_photoRotation,u_photoDpr;
 uniform float u_photoMaxPointSize;
 uniform float u_photoFrameCount;
 uniform bool u_photoV3;
 uniform float u_photoSaturationCss,u_photoSensorBlurRatio;
 uniform vec2 u_photoHalfSize,u_photoViewport;
 // Halo de presentació individual: redistribueix com a màxim l'1% del flux
 // quan la PSF supera la saturació de pantalla. Cap halo per a fonts febles.
 float photoGlareFraction(float peak){return 0.01*smoothstep(1.0,8.0,peak);}
 // Integral exacta de min(P exp(-r²/2σ²), C) / integral sense retall.
 // C ja inclou el fons i la projecció sensor→CSS. Independent de N.
 vec3 photoRetainedFlux(vec3 peak,float cap){
  vec3 ratio=vec3(cap)/max(peak,vec3(1e-30));
  return min(vec3(1.0),ratio*(vec3(1.0)+log(max(vec3(1.0),peak/max(cap,1e-30)))));
 }
 vec3 photoPointLight(vec3 peak,float radiusSquared,float sigma){
  float core=exp(-0.5*radiusSquared/(sigma*sigma));
  float halo=photoGlareFraction(max(peak.r,max(peak.g,peak.b)));
  if(!u_photoV3)return peak*((1.0-halo)*core+halo/9.0*exp(-radiusSquared/(18.0*sigma*sigma)));
  float cap=u_photoSaturationCss;
  halo=photoGlareFraction(max(peak.r,max(peak.g,peak.b))/max(cap,1e-30));
  vec3 retained=photoRetainedFlux(peak,cap);
  // Quan el detector queda submostrejat, el filtre de pantalla difon el
  // flux JA retallat. Retallar una PSF prèviament eixamplada produïa discs
  // massa plans. Reconstrucció gaussiana pels moments del perfil saturat.
  vec3 t=log(max(vec3(1.0),peak/max(cap,1e-30)));
  vec3 varianceFactor=(vec3(1.0)+t+0.5*t*t)/(vec3(1.0)+t);
  float q2=u_photoSensorBlurRatio*u_photoSensorBlurRatio;
  vec3 spread=q2*varianceFactor+vec3(1.0-q2);
  vec3 resampled=peak*retained/spread*exp(-0.5*radiusSquared/(sigma*sigma*spread));
  vec3 captured=mix(min(peak*core,vec3(cap)),resampled,1.0-q2);
  return (1.0-halo)*captured+
    halo*peak*retained/9.0*exp(-radiusSquared/(18.0*sigma*sigma));
 }
 bool outsidePhoto(vec2 ndc){float c=cos(u_photoRotation),s=sin(u_photoRotation);
  return any(greaterThan(abs(mat2(c,-s,s,c)*ndc),u_photoHalfSize));}
 float photoSnr(float magnitude,float eqZ,float extinction){
  float signal=u_photoZeroElectrons*pow(10.0,-0.4*(magnitude+extinction));
  float trail=u_photoTracking?0.0:15.041067*u_photoExposure*sqrt(max(0.0,1.0-eqZ*eqZ))/u_photoPixelScale;
  float pixels=12.5663706*u_photoSigmaSensor*u_photoSigmaSensor+2.0*u_photoSigmaSensor*trail;
  return sqrt(u_photoFrameCount)*signal/sqrt(max(1e-20,signal+pixels*(u_photoSkyElectrons+u_photoReadNoise*u_photoReadNoise)));
 }
`;
