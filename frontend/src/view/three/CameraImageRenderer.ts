import * as THREE from 'three';
import type {ObservationSnapshotMessage} from '../../contracts/observation_contracts';
import {cameraPresentation} from './cameraPhotometry';
import {UranusCameraRingLayer,type UranusCameraRingInput} from './UranusCameraRingLayer';

/** Composició de càmera en llum lineal. La corba s'aplica després de sumar
 * fons i fonts; el marc i la UI es dibuixen després i conserven els seus colors. */
export class CameraImageRenderer {
  private readonly scene=new THREE.Scene();
  private readonly camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  private readonly geometry=new THREE.PlaneGeometry(2,2);
  private readonly size=new THREE.Vector2();
  private readonly lunarDisc=new THREE.Vector4(0,0,-1,-1);
  private readonly lunarCameraDirection=new THREE.Vector3();
  private lunarMean=0;
  private readonly material=new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{u_image:{value:null},u_v3:{value:false},u_linearDisplay:{value:false},u_develop:{value:false},u_noise:{value:0},
      u_background:{value:0},u_singleNoise:{value:0},u_shotNoise:{value:0},u_dpr:{value:1},u_ceiling:{value:1},
      u_halfSize:{value:new THREE.Vector2(1,1)},u_rotation:{value:0},
      u_lunarMean:{value:0},u_lunarDisc:{value:new THREE.Vector4(0,0,-1,-1)},
      u_lunarInvProjection:{value:new THREE.Matrix4()},u_lunarTap:{value:new THREE.Vector2()}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader:`uniform sampler2D u_image;varying vec2 vUv;
      uniform bool u_v3,u_linearDisplay,u_develop;uniform float u_noise,u_singleNoise,u_shotNoise,u_dpr,u_ceiling,u_background,u_rotation;uniform vec2 u_halfSize;
      uniform float u_lunarMean;
      uniform vec4 u_lunarDisc;
      uniform mat4 u_lunarInvProjection;
      uniform vec2 u_lunarTap;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      vec3 asinhStretch(vec3 value,float stretch){
        vec3 x=value*stretch;
        return log(x+sqrt(x*x+1.0))/log(stretch+sqrt(stretch*stretch+1.0));
      }
      float srgbToLinear(float c){return c<=0.04045?c/12.92:pow((c+0.055)/1.055,2.4);}
      vec3 srgbToLinear3(vec3 c){return vec3(srgbToLinear(c.r),srgbToLinear(c.g),srgbToLinear(c.b));}
      vec3 develop(vec3 value){
        // El pedestal conegut del detector no és senyal astronòmic.
        // B-3σ deixava un vel gris que després s'estirava amb les estrelles.
        float black=u_background;
        vec3 signal=max(vec3(0.0),(value-black)/max(0.00001,1.0-black));
        // Corba comuna a igual subpresa en espai del sensor, sense doble gamma.
        float stretch=clamp(0.18/max(u_singleNoise,0.00001),1.0,10000.0);
        float intensity=dot(signal,vec3(0.2126,0.7152,0.0722));
        float targetY=srgbToLinear(asinhStretch(vec3(intensity),stretch).x);
        vec3 rgb=signal*(targetY/max(intensity,1e-20));
        // RGB blend (Siril): preservar cromaticitat mentre és representable;
        // acostar-se a la corba per canal només quan un canal sortiria de gamut.
        vec3 perChannel=srgbToLinear3(asinhStretch(signal,stretch));
        float blend=1.0;
        if(rgb.r>1.0)blend=min(blend,(1.0-perChannel.r)/max(rgb.r-perChannel.r,1e-20));
        if(rgb.g>1.0)blend=min(blend,(1.0-perChannel.g)/max(rgb.g-perChannel.g,1e-20));
        if(rgb.b>1.0)blend=min(blend,(1.0-perChannel.b)/max(rgb.b-perChannel.b,1e-20));
        return mix(perChannel,rgb,clamp(blend,0.0,1.0));
      }
      float lunarDevelopY(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
      float lunarRawY(vec2 uv){return lunarDevelopY(texture2D(u_image,uv).rgb);}
      vec3 developResolvedMoon(vec3 sensor,vec3 raw,float noise2,float radius2){
        vec3 signal=max(vec3(0.0),sensor-vec3(u_background));
        float Y=lunarDevelopY(signal);
        float crisp=Y;
        // La corba lunar és la mateixa fins al limbe. Només s'esvaeix el realç
        // espacial, per no llegir el cel amb els taps a la vora.
        if(radius2<0.92){
          float neighbours=0.25*(lunarRawY(vUv+vec2(u_lunarTap.x,0.0))+lunarRawY(vUv-vec2(u_lunarTap.x,0.0))
            +lunarRawY(vUv+vec2(0.0,u_lunarTap.y))+lunarRawY(vUv-vec2(0.0,u_lunarTap.y)));
          float detail=lunarDevelopY(raw)-neighbours;
          float sigma=sqrt(max(noise2,1e-12));
          float detailWeight=(1.0-smoothstep(0.76,0.92,radius2))
            *smoothstep(2.0,5.0,(lunarDevelopY(raw)-u_background)/sigma)
            *smoothstep(2.0,5.0,abs(detail)/sigma);
          crisp=max(0.0,Y+detail*detailWeight);
        }
        // Exposició de *revelat*, no del sensor. Conserva el cromatisme de la mostra.
        float relative=0.22*crisp/max(u_lunarMean,1e-7);
        float above=max(0.0,relative-0.5);
        float mapped=min(relative,0.5)+0.5*above/(0.5+above);
        return signal*(mapped/max(Y,max(signal.r,max(signal.g,signal.b))*mapped+1e-10));
      }
      void main(){
        // Evitar inf/inf a l'espatlla si una font extrema desborda FP16.
        vec3 light=clamp(texture2D(u_image,vUv).rgb,vec3(0.0),vec3(60000.0));
        if(u_linearDisplay){
          float knee=0.85;
          vec3 excessDisplay=max(light-knee,vec3(0.0));
          gl_FragColor=vec4(min(light,vec3(knee))+(1.0-knee)*excessDisplay/((1.0-knee)+excessDisplay),1.0);
          #include <colorspace_fragment>
          return;
        }
        vec3 excess=max(light-0.1,vec3(0.0));
        // Peu lineal i espatlla hiperbòlica: no retalla cada estrella a blanc.
        vec3 color=min(light,vec3(0.1))+0.9*excess/(0.9+excess);
        if(u_v3){
          vec2 ndc=vUv*2.0-1.0;float c=cos(u_rotation),s=sin(u_rotation);
          bool outside=any(greaterThan(abs(mat2(c,-s,s,c)*ndc),u_halfSize));
          // La llavor és estable: no es genera una captura nova a cada frame.
          vec2 pixel=floor(gl_FragCoord.xy/u_dpr);
          vec3 noise=vec3(hash(pixel)+hash(pixel.yx+73.1)-1.0,
            hash(pixel+19.7)+hash(pixel.yx+91.3)-1.0,hash(pixel+37.9)+hash(pixel.yx+52.1)-1.0)*2.44948974;
          vec3 variance=vec3(u_noise*u_noise)+max(light-u_background,vec3(0.0))*u_shotNoise;
          color=clamp(light+noise*sqrt(variance),vec3(0.0),vec3(u_ceiling));
          // Un fons que ja ha saturat no es pot recuperar restant-lo.
          if(u_develop && !outside && u_background<u_ceiling){
            vec3 developed=develop(color);
            // No es reconstrueix cap canal saturat a la presa.
            if(u_lunarMean>0.0 && max(light.r,max(light.g,light.b))<u_ceiling-1e-4){
              vec3 ray=normalize((u_lunarInvProjection*vec4(ndc,0.0,1.0)).xyz);
              vec3 delta=ray-u_lunarDisc.xyz;
              float radius2=dot(delta,delta)/u_lunarDisc.w;
              if(radius2<1.0){
                developed=developResolvedMoon(color,light,variance.g,radius2);
              }
            }
            color=developed;
          }
        }
        gl_FragColor=vec4(color,1.0);
        #include <colorspace_fragment>
      }`,
  });
  private uranusRings:UranusCameraRingLayer|null=null;
  private target:THREE.WebGLRenderTarget|null=null;
  private owner:THREE.WebGLRenderer|null=null;
  private targetBuildCount=0;
  private resizeCount=0;
  private hdr=false;
  private snapshot:ObservationSnapshotMessage|null=null;
  setObservation(snapshot:ObservationSnapshotMessage):void {this.snapshot=snapshot;}
  private readonly onRestore=()=>{this.target?.dispose();this.target=null;this.material.needsUpdate=true;};

  constructor(){const quad=new THREE.Mesh(this.geometry,this.material);quad.frustumCulled=false;this.scene.add(quad);}

  supportsHdr(renderer:THREE.WebGLRenderer):boolean {
    return renderer.extensions.has('EXT_color_buffer_float');
  }

  private ensureTarget(renderer:THREE.WebGLRenderer):void {
    if(!this.owner){this.owner=renderer;renderer.domElement.addEventListener('webglcontextrestored',this.onRestore);}
    renderer.getDrawingBufferSize(this.size);
    if(!this.target){
      this.hdr=this.supportsHdr(renderer);
      this.target=new THREE.WebGLRenderTarget(this.size.x,this.size.y,{
        type:this.hdr?THREE.HalfFloatType:THREE.UnsignedByteType,
        minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:true,
      });
      this.target.texture.name='camera-linear-image';this.targetBuildCount++;
      this.material.uniforms.u_image!.value=this.target.texture;
    }else if(this.target.width!==this.size.x || this.target.height!==this.size.y){
      this.target.setSize(this.size.x,this.size.y);this.resizeCount++;
    }
  }

  renderLinearDisplay(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera):boolean {
    if(!this.supportsHdr(renderer))return false;
    this.ensureTarget(renderer);
    this.material.uniforms.u_linearDisplay!.value=true;
    this.material.uniforms.u_v3!.value=false;
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);renderer.render(scene,camera);
      renderer.setRenderTarget(previous);renderer.render(this.scene,this.camera);
    }finally{renderer.setRenderTarget(previous);}
    return true;
  }

  setLunarDevelop(disc:THREE.Vector4, meanSignal:number):void {
    this.lunarDisc.copy(disc);
    this.lunarMean=meanSignal;
  }

  render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,
    uranusRingInput:UranusCameraRingInput|null=null):void {
    this.ensureTarget(renderer);
    this.material.uniforms.u_linearDisplay!.value=false;
    const cssHeight=renderer.domElement.clientHeight || this.size.y;
    const presentation=camera instanceof THREE.PerspectiveCamera?cameraPresentation(this.snapshot,camera,cssHeight,this.size.y/cssHeight):null;
    const p=presentation?.photo;
    this.material.uniforms.u_v3!.value=p?.modelId==='terralab.reference-camera.v3';
    this.material.uniforms.u_lunarMean!.value=0;
    if(p?.autoDevelop && camera instanceof THREE.PerspectiveCamera && this.lunarMean>0 && this.lunarDisc.w>0){
      const apparentRadius=Math.sqrt(this.lunarDisc.w)*camera.projectionMatrix.elements[5]!*this.size.y/2;
      if(apparentRadius>=16){
        camera.updateMatrixWorld(true);
        const dir=this.lunarCameraDirection.set(this.lunarDisc.x,this.lunarDisc.y,this.lunarDisc.z)
          .transformDirection(camera.matrixWorldInverse);
        if(dir.z<0){
          this.material.uniforms.u_lunarMean!.value=this.lunarMean;
          this.material.uniforms.u_lunarDisc!.value.set(dir.x,dir.y,dir.z,this.lunarDisc.w);
          this.material.uniforms.u_lunarInvProjection!.value.copy(camera.projectionMatrixInverse);
          const cssPixel=this.size.y/cssHeight;
          this.material.uniforms.u_lunarTap!.value.set(cssPixel/this.size.x,cssPixel/this.size.y);
        }
      }
    }
    if(p && presentation){
      const pixelsPerCss=1/(camera.projectionMatrix.elements[5]!*cssHeight/2*Math.PI/(180*3600)*p.pixelScaleArcsec!);
      this.material.uniforms.u_noise!.value=(p.backgroundNoiseElectrons??0)*p.digitalGain!/p.fullWellElectrons!/Math.max(1,pixelsPerCss);
      this.material.uniforms.u_singleNoise!.value=(p.backgroundNoiseElectrons??0)*Math.sqrt(p.frameCount??1)*p.digitalGain!/p.fullWellElectrons!;
      this.material.uniforms.u_shotNoise!.value=p.digitalGain!/p.fullWellElectrons!/
        ((p.frameCount??1)*Math.max(1,pixelsPerCss*pixelsPerCss));
      this.material.uniforms.u_dpr!.value=this.size.y/cssHeight;
      this.material.uniforms.u_ceiling!.value=Math.min(1,p.digitalGain!);
      this.material.uniforms.u_background!.value=p.skyElectronsPerPixel!*p.digitalGain!/p.fullWellElectrons!;
      this.material.uniforms.u_develop!.value=p.autoDevelop??false;
      this.material.uniforms.u_halfSize!.value.copy(presentation.halfSize);
      this.material.uniforms.u_rotation!.value=presentation.rotation;
    }
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);renderer.render(scene,camera);
      if(this.hdr && presentation && camera instanceof THREE.PerspectiveCamera){
        if(uranusRingInput) this.uranusRings??=new UranusCameraRingLayer();
        this.uranusRings?.render(renderer,camera,this.size.x,this.size.y,presentation,uranusRingInput);
      }
      renderer.setRenderTarget(previous);renderer.render(this.scene,this.camera);
    }finally{renderer.setRenderTarget(previous);}
  }

  metrics(){return {hdr:this.hdr,targetBuildCount:this.targetBuildCount,resizeCount:this.resizeCount,
    bytes:this.target?this.target.width*this.target.height*(this.hdr?12:8):0};}

  dispose():void {
    this.owner?.domElement.removeEventListener('webglcontextrestored',this.onRestore);
    this.uranusRings?.dispose();this.uranusRings=null;this.target?.dispose();this.geometry.dispose();this.material.dispose();this.target=null;this.owner=null;
  }
}
