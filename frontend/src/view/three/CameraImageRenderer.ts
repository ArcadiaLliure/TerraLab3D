import * as THREE from 'three';

/** Composició de càmera en llum lineal. La corba s'aplica després de sumar
 * fons i fonts; el marc i la UI es dibuixen després i conserven els seus colors. */
export class CameraImageRenderer {
  private readonly scene=new THREE.Scene();
  private readonly camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  private readonly geometry=new THREE.PlaneGeometry(2,2);
  private readonly size=new THREE.Vector2();
  private readonly material=new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{u_image:{value:null}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader:`uniform sampler2D u_image;varying vec2 vUv;
      void main(){
        // Evitar inf/inf a l'espatlla si una font extrema desborda FP16.
        vec3 light=clamp(texture2D(u_image,vUv).rgb,vec3(0.0),vec3(60000.0));
        vec3 excess=max(light-0.1,vec3(0.0));
        // Peu lineal i espatlla hiperbòlica: no retalla cada estrella a blanc.
        vec3 color=min(light,vec3(0.1))+0.9*excess/(0.9+excess);
        gl_FragColor=vec4(color,1.0);
        #include <colorspace_fragment>
      }`,
  });
  private target:THREE.WebGLRenderTarget|null=null;
  private owner:THREE.WebGLRenderer|null=null;
  private targetBuildCount=0;
  private resizeCount=0;
  private hdr=false;
  private readonly onRestore=()=>{this.target?.dispose();this.target=null;this.material.needsUpdate=true;};

  constructor(){const quad=new THREE.Mesh(this.geometry,this.material);quad.frustumCulled=false;this.scene.add(quad);}

  render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera):void {
    if(!this.owner){this.owner=renderer;renderer.domElement.addEventListener('webglcontextrestored',this.onRestore);}
    renderer.getDrawingBufferSize(this.size);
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
