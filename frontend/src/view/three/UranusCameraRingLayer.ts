import * as THREE from "three";
import type { BodyOrientationState, SolarSystemBodyState } from "../../contracts/solar_system_contracts";
import type { UranusRingPhotoSample } from "../../contracts/uranus_ring_contracts";
import { ringDetectorVSignal } from "../../domain/planetRingPhotometry";
import { meanRadialProfileOverPixel } from "../../domain/planetRingRadialProfile";
import { ellipsoidBlocks, focalRadiusKm, intersectFocalPlane, radialProfileAtAnomaly, ringGaussianCore, type Vec3 } from "../../domain/uranusRingPhoto";
import { threeFromEnu, threeQuaternionFromBodyToEnu } from "./celestialCoordinates";
import type { CameraPresentation } from "./cameraPhotometry";

const RAD_PER_ARCSEC = Math.PI / (180 * 3600);
const MAX_REFERENCE_PIXELS = 65_536;
const tuple = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];
const bounds = (position: number, depth: number, radius: number): readonly [number, number] => {
  const values = [(position - radius) / (depth + radius), (position - radius) / (depth - radius),
    (position + radius) / (depth + radius), (position + radius) / (depth - radius)];
  return [Math.min(...values), Math.max(...values)];
};

export interface UranusCameraRingInput {
  readonly sample: UranusRingPhotoSample;
  readonly body: SolarSystemBodyState;
  readonly transmissionV: number;
}
interface RingRaster {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly linearV: Float32Array;
}

/** Raster de referència acotat al camp ocupat pel disc i els anells.
 * No modifica els materials dels planetes. Si la projecció no està
 * prou resolta per al jacobià local o excedeix el pressupost, no inventa senyal.
 */
export function rasterUranusCameraRings(
  input: UranusCameraRingInput, camera: THREE.PerspectiveCamera,
  width: number, height: number, presentation: CameraPresentation,
): RingRaster | null {
  const { sample, body } = input;
  const { photo } = presentation;
  if (photo.modelId !== "terralab.reference-camera.v3" || !photo.referenceDetector || !presentation.tracking ||
      !(photo.atmosphericTransmission > 0) || !body.radiiKm ||
      !body.radiiKm.every(r => Number.isFinite(r) && r > 0) || !body.orientation ||
      !("equatorialToENUQuaternion" in body.orientation) || !["HIGH_PRECISION", "IAU_MODEL"].includes(body.orientation.quality) ||
      !(body.distanceKm > 0) || !body.orientation.bodyToENUQuaternion) return null;
  const orientation: BodyOrientationState = body.orientation;
  const gain = ringDetectorVSignal(1, sample.heliocentricDistanceAu, {
    zeroMagnitudeElectronsAboveAtmosphere: (photo.zeroMagnitudeElectrons ?? 0) / photo.atmosphericTransmission,
    pixelScaleArcsec: photo.pixelScaleArcsec ?? 0,
    digitalGain: photo.digitalGain ?? 0,
    fullWellElectrons: photo.fullWellElectrons ?? 0,
    atmosphericTransmissionV: input.transmissionV,
  });
  if (gain === null || gain === 0) return null;
  const p = camera.projectionMatrix.elements;
  const centerWorld = threeFromEnu(body.directionENU).normalize().multiplyScalar(body.distanceKm);
  const centerView = centerWorld.clone().applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()).invert());
  const radiusKm = Math.max(...sample.components.map(c =>
    Math.max(c.radiance.outerKm,c.radianceAtApoapsis?.outerKm ?? 0) * (1 + c.eccentricity)));
  const depth = -centerView.z;
  if (!(depth > radiusKm) || radiusKm * p[5]! * height / (2 * depth) < 3) return null;
  const [u0, u1] = bounds(centerView.x, depth, radiusKm);
  const [v0, v1] = bounds(centerView.y, depth, radiusKm);
  const sigma = (photo.psfSigmaPixels ?? 0) * (photo.pixelScaleArcsec ?? 0) * RAD_PER_ARCSEC * p[5]! * height / 2;
  if (!(sigma > 0) || !Number.isFinite(sigma)) return null;
  const pad = Math.ceil(4 * sigma) + 2;
  const left = Math.max(-pad, Math.floor((u0 * p[0]! - p[8]! + 1) * width / 2) - pad);
  const bottom = Math.max(-pad, Math.floor((v0 * p[5]! - p[9]! + 1) * height / 2) - pad);
  const right = Math.min(width + pad, Math.ceil((u1 * p[0]! - p[8]! + 1) * width / 2) + pad);
  const top = Math.min(height + pad, Math.ceil((v1 * p[5]! - p[9]! + 1) * height / 2) + pad);
  const w = right - left, h = top - bottom;
  if (w <= 0 || h <= 0 || w * h * sample.components.length > MAX_REFERENCE_PIXELS) return null;
  const values = new Float32Array(w * h);
  const worldToBody = threeQuaternionFromBodyToEnu(orientation.bodyToENUQuaternion!).invert();
  const centerInBody = centerWorld.clone().applyQuaternion(worldToBody);
  const sunBody = tuple(threeFromEnu(sample.sunDirectionENU).applyQuaternion(worldToBody));
  if (!sunBody.every(Number.isFinite) || Math.hypot(...sunBody) < 0.9) return null;
  const inverseRadii: Vec3 = [1 / body.radiiKm[0], 1 / body.radiiKm[1], 1 / body.radiiKm[2]];
  const viewToWorld = camera.getWorldQuaternion(new THREE.Quaternion());
  const invProj = camera.projectionMatrixInverse;
  const sampleRay = new THREE.Vector3();
  const localBody = new THREE.Vector3();
  for (const component of sample.components) {
    const focalToWorld = threeQuaternionFromBodyToEnu(component.focalToENUQuaternion);
    const worldToFocal = focalToWorld.clone().invert();
    const transform = worldToFocal.clone().multiply(viewToWorld);
    const focalToBody = worldToBody.clone().multiply(focalToWorld);
    const center = tuple(centerWorld.clone().applyQuaternion(worldToFocal));
    // No ofereix fals límit de cantell: li cal un perfil vertical calibrat.
    if (Math.abs(center[2] / body.distanceKm) < 0.02) continue;
    const pointAt = (x: number, y: number): Vec3 | null => {
      sampleRay.set(2 * x / width - 1, 2 * y / height - 1, 0).applyMatrix4(invProj).applyQuaternion(transform);
      return intersectFocalPlane(tuple(sampleRay), center);
    };
    const e = component.eccentricity;
    const minRadius = Math.min(component.radiance.innerKm,component.radianceAtApoapsis?.innerKm ?? Infinity);
    const maxRadius = Math.max(component.radiance.outerKm,component.radianceAtApoapsis?.outerKm ?? 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = left + x + 0.5, py = bottom + y + 0.5;
      const location = pointAt(px, py), dx = pointAt(px + 1, py), dy = pointAt(px, py + 1);
      if (!location || !dx || !dy) continue;
      const a = focalRadiusKm(location[0], location[1], e);
      const gx = focalRadiusKm(dx[0], dx[1], e) - a, gy = focalRadiusKm(dy[0], dy[1], e) - a;
      const halfSpan = (Math.abs(gx)+Math.abs(gy))*0.5;
      if (a+halfSpan < minRadius || a-halfSpan > maxRadius) continue;
      const profile = radialProfileAtAnomaly(component.radiance,component.radianceAtApoapsis,
        location[0] / (Math.hypot(location[0],location[1]) || 1));
      const mean = meanRadialProfileOverPixel(profile, a, gx, gy);
      if (!(mean > 0)) continue;
      localBody.set(...location).applyQuaternion(focalToBody);
      const point = tuple(localBody);
      const toObserver = tuple(localBody.add(centerInBody).negate());
      if (!ellipsoidBlocks(point, toObserver, inverseRadii) && !ellipsoidBlocks(point, sunBody, inverseRadii)) {
        const i = y * w + x;
        values[i] = values[i]! + mean * gain;
      }
    }
  }
  if (!values.some(v => v > 0)) return null;
  return {x:left, y:bottom, width:w, height:h, linearV:ringGaussianCore(values, w, h, sigma)};
}

/** Dibuix additiu al mateix framebuffer que consumeix el revelat V3. */
export class UranusCameraRingLayer {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly geometry = new THREE.PlaneGeometry(2, 2);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: {u_ring: { value: null as THREE.DataTexture | null }, u_rect: {value: new THREE.Vector4()},
      u_halfSize: {value: new THREE.Vector2()}, u_rotation: {value: 0}},
    vertexShader: `uniform vec4 u_rect;varying vec2 vUv,vNdc;
      void main(){vUv=uv;vNdc=mix(u_rect.xy,u_rect.zw,uv);gl_Position=vec4(vNdc,0.,1.);}`,
    fragmentShader: `uniform sampler2D u_ring;uniform vec2 u_halfSize;uniform float u_rotation;
      varying vec2 vUv,vNdc;void main(){float c=cos(u_rotation),s=sin(u_rotation);
      if(any(greaterThan(abs(mat2(c,-s,s,c)*vNdc),u_halfSize))) discard;
      gl_FragColor=vec4(vec3(texture2D(u_ring,vUv).r),0.);}`,
    depthTest: false, depthWrite: false, toneMapped: false,
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  private key = "";
  private sample: UranusRingPhotoSample | null = null;
  private texture: THREE.DataTexture | null = null;

  constructor() {
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  render(
    renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, width: number, height: number,
    presentation: CameraPresentation, input: UranusCameraRingInput | null,
  ): void {
    if (!input) {
      this.release();
      return;
    }
    const p = presentation.photo;
    const { directionENU, distanceKm, radiiKm, orientation } = input.body;
    // La mostra fotomètrica i la posició del disc tenen cicles d'actualització diferents.
    const key = [width,height,...directionENU,distanceKm,...(radiiKm ?? []),
      orientation?.quality,...(orientation?.bodyToENUQuaternion ?? []),
      orientation && "equatorialToENUQuaternion" in orientation,...camera.getWorldQuaternion(new THREE.Quaternion()).toArray(),
      ...camera.projectionMatrix.elements,input.transmissionV,p.pixelScaleArcsec,p.psfSigmaPixels,
      p.zeroMagnitudeElectrons,p.atmosphericTransmission,p.digitalGain,p.fullWellElectrons,
      p.referenceDetector,p.modelId,presentation.tracking].join("|");
    if (input.sample !== this.sample || key !== this.key) {
      const raster = rasterUranusCameraRings(input,camera,width,height,presentation);
      if (raster) {
        if (this.texture?.image.width !== raster.width || this.texture.image.height !== raster.height) {
          this.texture?.dispose();
          this.texture = new THREE.DataTexture(raster.linearV, raster.width, raster.height, THREE.RedFormat, THREE.FloatType);
        } else {
          (this.texture.image.data as Float32Array).set(raster.linearV);
        }
        this.texture.needsUpdate = true;
        this.material.uniforms.u_ring!.value = this.texture;
        this.material.uniforms.u_rect!.value.set(2*raster.x/width-1,2*raster.y/height-1,
          2*(raster.x+raster.width)/width-1,2*(raster.y+raster.height)/height-1);
      } else {
        this.release();
      }
      this.key = key;
      this.sample = input.sample;
    }
    if (!this.texture) return;
    this.material.uniforms.u_halfSize!.value.copy(presentation.halfSize);
    this.material.uniforms.u_rotation!.value = presentation.rotation;
    const autoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.scene,this.camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  private release(): void {
    this.texture?.dispose();
    this.texture = null;
    this.sample = null;
    this.key = "";
    this.material.uniforms.u_ring!.value = null;
  }

  dispose(): void {this.release(); this.geometry.dispose(); this.material.dispose();}
}
