import * as THREE from 'three';
import {CameraRigImpl,threeDirectionToCameraPose} from '../view/three/CameraRigImpl';
import {CelestialTransformState} from '../view/three/CelestialTransformState';
import {FocusTrackingController} from '../view/three/picking/FocusTrackingController';
import {TrackingTargetResolver} from '../view/three/picking/TrackingTargetResolver';
import {ObservationModeController} from '../application/ObservationModeController';

const assert={ok:(value:unknown,message='')=>{if(!value)throw Error(message);},
 equal:(a:unknown,b:unknown,message='')=>{if(a!==b)throw Error(message||`${a} !== ${b}`);}};

const camera=new THREE.PerspectiveCamera(1,1280/900,.01,2e6),rig=new CameraRigImpl(camera);
const frame=new CelestialTransformState(),base=new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationX(.7));
const row=(m:THREE.Matrix3)=>m.clone().transpose().toArray();
frame.update(1,row(base),0);
const resolver=new TrackingTargetResolver();resolver.updateCelestialTransform(frame);
const focus=new FocusTrackingController(rig,resolver);
const eq=new THREE.Vector3(.3,.8,.5).normalize();
rig.setPose({...threeDirectionToCameraPose(eq.clone().applyMatrix3(base)),horizontalFovDeg:1,rollDeg:17});
const controller=Object.assign(Object.create(ObservationModeController.prototype),{
 snapshot:{mode:'camera',camera:{trackingEnabled:true}},cameraNeedsAnchor:true,cameraAnchor:null,
 cameraRig:rig,focusTrackingController:focus,trackingResolver:resolver,transform:frame,direction:new THREE.Vector3(),
});
controller.updateTracking();
const anchor=controller.cameraAnchor;
controller.onSelectionChanged({kind:'coordinate',frame:'J2000',raDeg:20,decDeg:30});
assert.equal(controller.cameraAnchor,anchor,'seleccionar no reancora la muntura fotogràfica');
rig.updateMatrices();
assert.equal(focus.getTrackingState(),'tracking');
assert.ok(Math.abs(rig.pose().rollDeg-17)<1e-10,'activar seguiment conserva l’orientació inicial');
const neighbour=eq.clone().add(new THREE.Vector3(.0005,0,0)).normalize();
const project=(direction:THREE.Vector3)=>{camera.updateMatrixWorld(true);return direction.clone().applyMatrix3(frame.equatorialToThree)
 .multiplyScalar(1e6).add(camera.position).project(camera).multiply(new THREE.Vector3(640,450,1));};
const start=project(eq),offset=project(neighbour),initialPose=rig.pose();
for(let i=1;i<=12;i++){
 const next=base.clone().multiply(new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationZ(i*.01)));
 frame.update(i+1,row(next),0);focus.update();rig.updateMatrices();
 assert.ok(project(eq).distanceTo(start)<.001,`el centre celeste queda fix: ${project(eq).distanceTo(start)}; ${JSON.stringify(rig.pose())}; ${JSON.stringify(controller.cameraAnchor)}`);
 assert.ok(project(neighbour).distanceTo(offset)<.001,'la rotació del camp també queda compensada');
}
assert.ok(Math.abs(rig.pose().azimuthDeg-initialPose.azimuthDeg)>.1,'el seguiment mou físicament la càmera');
assert.equal(controller.onUserInteraction(),true);rig.orbit(.1,.1);controller.updateTracking();
assert.equal(focus.getTrackingState(),'tracking','el pan reancora el seguiment');
const anchored=controller.cameraAnchor;rig.zoomTo(.5);controller.updateTracking();
assert.equal(controller.cameraAnchor,anchored,'el zoom no canvia la coordenada seguida');
controller.onSelectionChanged(null);
assert.equal(focus.getTrackingState(),'tracking','la retirada de la selecció no atura la muntura');
controller.snapshot.camera.trackingEnabled=false;controller.syncInstrumentTracking();
assert.equal(focus.getTrackingState(),'inactive');
console.log('Seguiment de càmera: centre, rotació, pan, zoom i desactivació verificats');
