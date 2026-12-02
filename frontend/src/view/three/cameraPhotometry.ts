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
  u_photoHaloFraction:{value:.0075},u_photoHaloScale:{value:3},
  u_photoOuterFraction:{value:.0025},u_photoOuterScale:{value:24},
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
  u_photoHaloFraction:p.opticalHaloFraction??.0075,u_photoHaloScale:p.opticalHaloScale??3,
  u_photoOuterFraction:p.opticalHaloOuterFraction??.0025,u_photoOuterScale:p.opticalHaloOuterScale??24,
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
 uniform float u_photoHaloFraction,u_photoHaloScale;
 uniform float u_photoOuterFraction,u_photoOuterScale;
 uniform vec2 u_photoHalfSize,u_photoViewport;
 // Resposta heretada V2. V3 rep el perfil òptic del model Python.
 float photoGlareFraction(float peak){return 0.01*smoothstep(1.0,8.0,peak);}
 vec3 photoOpticalProfile(vec3 peak,vec3 t){
  float w2=u_photoHaloScale*u_photoHaloScale,h=u_photoHaloFraction;
  float v2=u_photoOuterScale*u_photoOuterScale,f=u_photoOuterFraction;
  return peak*((1.0-h-f)*exp(-t)+(h/w2)*exp(-t/w2)+(f/v2)*exp(-t/v2));
 }
 // Radi de retall del perfil òptic COMPLET, en unitats r²/(2σ²).
 // Les ales existeixen abans de la saturació, també quan el nucli es crema.
 vec3 photoClipRadius(vec3 peak,float cap){
  if(max(peak.r,max(peak.g,peak.b))<=cap)return vec3(0.0);
  vec3 low=vec3(0.0),high=u_photoOuterScale*u_photoOuterScale*log(max(vec3(1.0),peak/max(cap,1e-30)));
  for(int i=0;i<22;i++){
   vec3 mid=(low+high)*0.5;
   bvec3 over=greaterThan(photoOpticalProfile(peak,mid),vec3(cap));
   low=mix(low,mid,over);high=mix(mid,high,over);
  }
  return (low+high)*0.5;
 }
 vec3 photoPointLight(vec3 peak,float radiusSquared,float sigma,vec3 cut){
  float core=exp(-0.5*radiusSquared/(sigma*sigma));
  float halo=photoGlareFraction(max(peak.r,max(peak.g,peak.b)));
  if(!u_photoV3)return peak*((1.0-halo)*core+halo/9.0*exp(-radiusSquared/(18.0*sigma*sigma)));
  float cap=u_photoSaturationCss;
  if(cap<=0.0)return vec3(0.0);
  float h=u_photoHaloFraction,w2=u_photoHaloScale*u_photoHaloScale;
  float f=u_photoOuterFraction,v2=u_photoOuterScale*u_photoOuterScale;
  vec3 disk=cap*cut,tailCore=peak*(1.0-h-f)*exp(-cut),tailWing=peak*h*exp(-cut/w2);
  vec3 tailOuter=peak*f*exp(-cut/v2);
  float q2=u_photoSensorBlurRatio*u_photoSensorBlurRatio;
  // Moments de cada component captada, després del retall del sensor.
  // El filtre CSS difon el flux ja captat; no limita de nou cada component.
  vec3 vd=max(vec3(1e-8),q2*0.5*cut+vec3(1.0-q2));
  vec3 vc=q2*(cut+1.0)+vec3(1.0-q2),vw=q2*(cut+w2)+vec3(1.0-q2);
  vec3 vo=q2*(cut+v2)+vec3(1.0-q2);
  float t=0.5*radiusSquared/(sigma*sigma);
  vec3 resampled=disk/vd*exp(-t/vd)+tailCore/vc*exp(-t/vc)+tailWing/vw*exp(-t/vw)+tailOuter/vo*exp(-t/vo);
  return mix(min(photoOpticalProfile(peak,vec3(t)),vec3(cap)),resampled,1.0-q2);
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
