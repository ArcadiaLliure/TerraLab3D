import * as THREE from 'three';
import type {ObservationSnapshotMessage} from '../../contracts/observation_contracts';
import {cameraPresentation} from './cameraPhotometry';

/** Composició de càmera en llum lineal. La corba s'aplica després de sumar
 * fons i fonts; el marc i la UI es dibuixen després i conserven els seus colors. */
export class CameraImageRenderer {
  private readonly scene=new THREE.Scene();
  private readonly camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  private readonly geometry=new THREE.PlaneGeometry(2,2);
  private readonly size=new THREE.Vector2();
  private readonly material=new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{u_image:{value:null},u_v3:{value:false},u_develop:{value:false},u_noise:{value:0},
      u_background:{value:0},u_halfSize:{value:new THREE.Vector2(1,1)},u_rotation:{value:0}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader:`uniform sampler2D u_image;varying vec2 vUv;
      uniform bool u_v3,u_develop;uniform float u_noise,u_background,u_rotation;uniform vec2 u_halfSize;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        // Evitar inf/inf a l'espatlla si una font extrema desborda FP16.
        vec3 light=clamp(texture2D(u_image,vUv).rgb,vec3(0.0),vec3(60000.0));
        vec3 excess=max(light-0.1,vec3(0.0));
        // Peu lineal i espatlla hiperbòlica: no retalla cada estrella a blanc.
        vec3 color=min(light,vec3(0.1))+0.9*excess/(0.9+excess);
        if(u_v3){
          vec2 ndc=vUv*2.0-1.0;float c=cos(u_rotation),s=sin(u_rotation);
          bool outside=any(greaterThan(abs(mat2(c,-s,s,c)*ndc),u_halfSize));
          // La llavor és estable: no es genera una captura nova a cada frame.
          float noise=(hash(gl_FragCoord.xy)+hash(gl_FragCoord.yx+73.1)-1.0)*2.44948974*u_noise;
          color=clamp(light+vec3(outside?0.0:noise),vec3(0.0),vec3(1.0));
          if(u_develop && !outside){
            float black=max(0.0,u_background-3.0*u_noise);
            float stretch=clamp(0.12/max(u_noise,0.00001),1.0,10000.0);
            vec3 normalized=max(vec3(0.0),(color-black)/max(0.00001,1.0-black));
            vec3 x=stretch*normalized;
            color=log(x+sqrt(x*x+1.0))/log(stretch+sqrt(stretch*stretch+1.0));
          }
        }
        gl_FragColor=vec4(color,1.0);
        #include <colorspace_fragment>
      }`,
  });
  private target:THREE.WebGLRenderTarget|null=null;
  private owner:THREE.WebGLRenderer|null=null;
  private targetBuildCount=0;
  private resizeCount=0;
  private hdr=false;
  private snapshot:ObservationSnapshotMessage|null=null;
  setObservation(snapshot:ObservationSnapshotMessage):void {this.snapshot=snapshot;}
  private readonly onRestore=()=>{this.target?.dispose();this.target=null;this.material.needsUpdate=true;};

  constructor(){const quad=new THREE.Mesh(this.geometry,this.material);quad.frustumCulled=false;this.scene.add(quad);}

  render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera):void {
    if(!this.owner){this.owner=renderer;renderer.domElement.addEventListener('webglcontextrestored',this.onRestore);}
    renderer.getDrawingBufferSize(this.size);
    const cssHeight=renderer.domElement.clientHeight || this.size.y;
    const presentation=camera instanceof THREE.PerspectiveCamera?cameraPresentation(this.snapshot,camera,cssHeight):null;
    const p=presentation?.photo;
    this.material.uniforms.u_v3!.value=p?.modelId==='terralab.reference-camera.v3';
    if(p && presentation){
      const pixelsPerCss=1/(camera.projectionMatrix.elements[5]!*cssHeight/2*Math.PI/(180*3600)*p.pixelScaleArcsec!);
      this.material.uniforms.u_noise!.value=(p.backgroundNoiseElectrons??0)*p.digitalGain!/p.fullWellElectrons!/Math.max(1,pixelsPerCss);
      this.material.uniforms.u_background!.value=p.skyElectronsPerPixel!*p.digitalGain!/p.fullWellElectrons!;
      this.material.uniforms.u_develop!.value=p.autoDevelop??false;
      this.material.uniforms.u_halfSize!.value.copy(presentation.halfSize);
      this.material.uniforms.u_rotation!.value=presentation.rotation;
    }
    if(!this.target){
      this.hdr=renderer.extensions.has('EXT_color_buffer_float');
      this.target=new THREE.WebGLRenderTarget(this.size.x,this.size.y,{
        type:this.hdr?THREE.HalfFloatType:THREE.UnsignedByteType,
        minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:true,
      });
      this.target.texture.name='camera-linear-image';this.targetBuildCount++;
      this.material.uniforms.u_image!.value=this.target.texture;
    }else if(this.target.width!==this.size.x || this.target.height!==this.size.y){
      this.target.setSize(this.size.x,this.size.y);this.resizeCount++;
    }
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);renderer.render(scene,camera);
      renderer.setRenderTarget(previous);renderer.render(this.scene,this.camera);
    }finally{renderer.setRenderTarget(previous);}
  }

  metrics(){return {hdr:this.hdr,targetBuildCount:this.targetBuildCount,resizeCount:this.resizeCount,
    bytes:this.target?this.target.width*this.target.height*(this.hdr?12:8):0};}

  dispose():void {
    this.owner?.domElement.removeEventListener('webglcontextrestored',this.onRestore);
    this.target?.dispose();this.geometry.dispose();this.material.dispose();this.target=null;this.owner=null;
  }
}
