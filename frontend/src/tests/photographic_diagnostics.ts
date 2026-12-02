import * as THREE from 'three';
import {cameraPresentation,cameraSnr,outsidePhotograph} from '../view/three/cameraPhotometry';

/** Recompte de la cadena real; no és un detector d'estrelles sobre una fotografia. */
(window as any).inspectPhotographicField=(app:any,observation:any)=>{
 const host=app.sceneHost,field=host.getStarFieldRenderer(),camera=host.camera;
 const state=cameraPresentation(observation,camera,host.renderer.domElement.clientHeight)!;
 const eq=new THREE.Vector3(),world=new THREE.Vector3(),screen=new THREE.Vector3();
 const result={resident:0,inSensor:0,aboveHorizon:0,snr3:0,snr5:0,renderEligible:0,resources:[] as any[]};
 for(const entry of field.getResources().values()){
  if(entry.role==='fallback' && field.getResource('stars:general'))continue;
  result.resources.push({id:entry.resourceId,count:entry.starCount,version:entry.version});result.resident+=entry.starCount;
  const u=entry.material.uniforms;
  for(let i=0;i<entry.starCount;i++){
   eq.fromArray(entry.equatorialPositions,i*3);world.copy(eq).applyMatrix3(u.u_equatorialToENUMatrix.value);
   screen.copy(world).multiplyScalar(1e6).add(camera.position).project(camera);
   if(screen.z>1 || screen.z< -1 || outsidePhotograph(screen.x,screen.y,state))continue;
   result.inSensor++;
   if(host.getHorizonOcclusionState().isOccludedDirection(world))continue;
   result.aboveHorizon++;
   const alt=THREE.MathUtils.radToDeg(Math.asin(Math.max(-1,Math.min(1,world.y))));
   const h=Math.max(0,alt),airmass=1/(Math.sin(h*Math.PI/180)+.50572*(h+6.07995)**-1.6364);
   const extinction=u.u_extinctionCoefficient.value*(airmass-1),magnitude=entry.visualMagnitudesArray[i];
   const snr=cameraSnr(magnitude,eq.z,extinction,state);
   if(snr>=3)result.snr3++;if(snr>=5)result.snr5++;
   if(snr>=3.17 && magnitude<=u.u_magnitudeLimit.value &&
    magnitude<=u.u_zenithMagnitudeLimit.value-extinction-u.u_twilightSuppression.value)result.renderEligible++;
  }
 }
 return result;
};
