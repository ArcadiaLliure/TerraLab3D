import * as THREE from "three";
import {CAMERA_GLSL,cameraUniforms,updateCameraUniforms,type CameraPresentation} from "../cameraPhotometry";
import {HORIZON_GLSL_FUNCTIONS,HORIZON_GLSL_UNIFORMS} from "../shaders/horizonOcclusionShader";
import type { SceneDelta } from "../../../contracts/scene";
import type { CelestialTransformState } from "../CelestialTransformState";
import type { StarFieldRenderer, StarResourceEntry } from "../StarFieldRenderer";
import type { StarTrailLayerRenderer } from "./StarTrailLayerRenderer";
import { CELESTIAL_SCENE_RADIUS } from "../celestialScenePolicy";
import {
  buildTrailRibbonGeometryData,
  estimateTrailGpuBytes,
  exposureSecondsToSiderealRadians,
  legacyStereographicZoom,
  quantizeTrailLinearChannel,
  selectTrailStarIndices,
  TRAIL_ANTIALIAS_RADIUS_PHYSICAL_PX,
  TRAIL_MAX_SEGMENTS,
  TRAIL_LINE_WIDTH_CSS_PX,
  TRAIL_STABLE_ALPHA,
  trailSegmentCountForDuration,
} from "./starTrailMath";

export interface StarTrailsComponentPayload {
  readonly sessionId: string;
  readonly sessionVersion: number;
  readonly state: string;
  readonly playbackRate: number;
  readonly magnitudeLimit: number;
  readonly startUtcIso?: string;
  readonly accumulatedExposureSeconds?: number;
  readonly durationSeconds?: number;
}

export interface StarTrailRendererMetrics {
  readonly state: string;
  readonly starCount: number;
  readonly segmentCount: number;
  readonly vertexCount: number;
  readonly gpuBytes: number;
  readonly geometryBuildCount: number;
  readonly geometryDisposeCount: number;
  readonly cumulativeUploadBytes: number;
  readonly exposureAngleRad: number;
  readonly drawCalls: number;
}

type StarTrailCatalogSource = Pick<
  StarFieldRenderer,
  "getResources" | "setTrailSuppressed"
> & {getCameraPresentation?:()=>CameraPresentation|null};

interface StarTrailViewport {
  getDrawingBufferSize(target: THREE.Vector2): THREE.Vector2;
  getPixelRatio(): number;
}

const TRAIL_RADIUS = CELESTIAL_SCENE_RADIUS.distantSky;

const TRAIL_VERTEX_SHADER = /* glsl */ `
attribute vec3 equatorialPosition;
attribute vec3 trailColor;
attribute float trailMagnitude;
${CAMERA_GLSL}
${HORIZON_GLSL_UNIFORMS}
${HORIZON_GLSL_FUNCTIONS}
uniform mat3 u_equatorialToViewMatrix;
uniform vec3 u_equatorialViewAnchor;
uniform float u_photoExtinction,u_photoZenithLimit,u_photoTwilight;

uniform mat3 u_equatorialToENUMatrix;
uniform float u_exposureAngle;
uniform float u_radius;
uniform float u_stereoZoom;
uniform float u_aspect;
uniform float u_trailTimeScale;
uniform vec2 u_viewportSize;
uniform float u_lineWidthPx;
uniform float u_rasterWidthPx;

varying vec3 vColor;
varying float vLineDistancePx;
varying float vTrailValid;
varying float vPhotoSignal,vPhotoAlpha,vPhotoLength,vPhotoAlong;

void trailViewFrame(
    float trailT,
    out vec3 viewDirection,
    out vec3 viewTangent
) {
    // The current transform is authoritative. Increasing RA by the elapsed
    // sidereal angle reconstructs the same fixed star at the earlier LST.
    float angle = u_exposureAngle * (1.0 - trailT);
    float cosA = cos(angle);
    float sinA = sin(angle);
    vec3 rotatedEquatorial = vec3(
        equatorialPosition.x * cosA - equatorialPosition.y * sinA,
        equatorialPosition.x * sinA + equatorialPosition.y * cosA,
        equatorialPosition.z
    );
    vec3 worldDirection = u_equatorialToENUMatrix * rotatedEquatorial;
    vec3 worldTangent = u_equatorialToENUMatrix * vec3(
        rotatedEquatorial.y,
        -rotatedEquatorial.x,
        0.0
    );
    vec3 viewPosition = (modelViewMatrix * vec4(worldDirection * u_radius, 1.0)).xyz;
    vec3 rawViewTangent = mat3(modelViewMatrix) * worldTangent * u_radius;
    if(u_photographic){
      viewPosition=vec3(0.0,0.0,-1.0)+u_equatorialToViewMatrix*(rotatedEquatorial-u_equatorialViewAnchor);
      rawViewTangent=u_equatorialToViewMatrix*vec3(rotatedEquatorial.y,-rotatedEquatorial.x,0.0);
    }
    viewDirection = normalize(viewPosition);
    viewTangent = rawViewTangent
        - viewDirection * dot(viewDirection, rawViewTangent);
}

vec2 stereographicNdc(vec3 viewDirection) {
    if(u_photographic) return vec2(projectionMatrix[0][0]*viewDirection.x,projectionMatrix[1][1]*viewDirection.y)/max(1e-8,-viewDirection.z)-vec2(projectionMatrix[2][0],projectionMatrix[2][1]);
    float denominator = max(1e-6, 1.0 - viewDirection.z);
    vec2 projected = (2.0 * viewDirection.xy) / denominator;
    return vec2(
        projected.x * u_stereoZoom / max(1e-6, u_aspect),
        projected.y * u_stereoZoom
    );
}

vec2 stereographicNdcTangent(vec3 viewDirection, vec3 viewTangent) {
    if(u_photographic) return vec2(projectionMatrix[0][0],projectionMatrix[1][1])*
      (-viewTangent.xy*viewDirection.z+viewDirection.xy*viewTangent.z)/max(1e-12,viewDirection.z*viewDirection.z);
    float denominator = max(1e-6, 1.0 - viewDirection.z);
    float denominatorSquared = denominator * denominator;
    vec2 projectedTangent = 2.0 * vec2(
        viewTangent.x * denominator + viewDirection.x * viewTangent.z,
        viewTangent.y * denominator + viewDirection.y * viewTangent.z
    ) / denominatorSquared;
    return vec2(
        projectedTangent.x * u_stereoZoom / max(1e-6, u_aspect),
        projectedTangent.y * u_stereoZoom
    );
}

void main() {
    vColor = trailColor;

    float currentT = min(1.0, position.x * u_trailTimeScale);
    vec3 currentViewDirection;
    vec3 currentViewTangent;
    trailViewFrame(currentT, currentViewDirection, currentViewTangent);
    float currentDenominator = 1.0 - currentViewDirection.z;
    vec2 currentNdc = stereographicNdc(currentViewDirection);
    vec2 currentNdcTangent = stereographicNdcTangent(
        currentViewDirection,
        currentViewTangent
    );

    vec2 viewport = max(u_viewportSize, vec2(1.0));
    vec2 tangentPx = currentNdcTangent * viewport * 0.5;
    float tangentLengthPx = length(tangentPx);
    float photoLength=tangentLengthPx*u_exposureAngle/u_photoDpr;
    float sigma=u_photoSigmaCss;
    float support=3.0*sigma;
    vPhotoLength=photoLength;
    if(u_photographic){
      vec3 world=u_equatorialToENUMatrix*equatorialPosition;
      float altitude=degrees(asin(clamp(world.y,-1.0,1.0)));
      float h=max(0.0,altitude);
      float airmass=1.0/(sin(radians(h))+0.50572*pow(h+6.07995,-1.6364));
      float extinction=u_photoExtinction*max(0.0,airmass-1.0);
      vPhotoAlpha=altitude<horizonElevationAtDirection(world)?0.0:
        smoothstep(2.0,5.0,photoSnr(trailMagnitude,equatorialPosition.z,extinction));
      if(trailMagnitude+extinction>u_photoZenithLimit-u_photoTwilight+1.0) vPhotoAlpha=0.0;
      vPhotoSignal=u_photoSignalZero*pow(10.0,-0.4*(trailMagnitude+extinction));
      float peak=vPhotoSignal/(2.50662827*sigma*max(photoLength,2.50662827*sigma));
      if(photoGlareFraction(peak)>0.0)support=9.0*sigma;
      if(u_photoV3){
        support=9.0*sigma;
        float colorGain=max(vColor.r,max(vColor.g,vColor.b))/max(1e-6,dot(vColor,vec3(0.2126,0.7152,0.0722)));
        float v2=u_photoOuterScale*u_photoOuterScale;
        float outerPeak=peak*colorGain*1.5*u_photoOuterFraction/v2;
        float threshold=min(0.0003,max(1e-8,u_photoSaturationCss*0.0001));
        if(outerPeak>threshold)support=max(support,u_photoOuterScale*sigma*sqrt(2.0*(pow(outerPeak/threshold,0.4)-1.0)));
      }
      currentNdc+=tangentPx/max(1e-8,tangentLengthPx)*(currentT-0.5)*2.0*support*u_photoDpr*2.0/viewport;
    }
    vPhotoAlong=(currentT-0.5)*(photoLength+2.0*support);
    vec2 tangentDirection = tangentLengthPx>1e-6 ? tangentPx/tangentLengthPx : vec2(1.0,0.0);
    vec2 normalPx = vec2(-tangentDirection.y, tangentDirection.x);
    float rasterWidth=u_photographic?2.0*support*u_photoDpr:u_rasterWidthPx;
    vec2 ribbonOffsetNdc = normalPx
        * position.y
        * rasterWidth
        / viewport;
    vLineDistancePx = position.y * rasterWidth * 0.5;
    bool invalidPoint = currentDenominator <= 1e-6
        || tangentLengthPx <= 1e-6
        || max(abs(currentNdc.x), abs(currentNdc.y)) > 3.0;
    if(u_photographic) invalidPoint=currentViewDirection.z>=0.0 || vPhotoAlpha<0.02;
    vTrailValid = invalidPoint ? 0.0 : 1.0;

    gl_Position = invalidPoint
        ? vec4(2.0, 2.0, 2.0, 1.0)
        : vec4(currentNdc + ribbonOffsetNdc, 0.999999, 1.0);
}
`;

const TRAIL_FRAGMENT_SHADER = /* glsl */ `
${CAMERA_GLSL}
uniform float u_alpha;
uniform float u_lineWidthPx;
varying vec3 vColor;
varying float vLineDistancePx;
varying float vTrailValid;
varying float vPhotoSignal,vPhotoAlpha,vPhotoLength,vPhotoAlong;

float erfApprox(float x){float s=sign(x);float a=abs(x);float t=1.0/(1.0+0.3275911*a);
 return s*(1.0-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*exp(-a*a));}

float gaussianTrail(float sigma,float y,float alongPosition,float trailLength){
  float along=trailLength<0.05?exp(-0.5*alongPosition*alongPosition/(sigma*sigma))/(2.50662827*sigma):
    0.5*(erfApprox((alongPosition+trailLength*0.5)/(1.41421356*sigma))-
      erfApprox((alongPosition-trailLength*0.5)/(1.41421356*sigma)))/trailLength;
  return exp(-0.5*y*y/(sigma*sigma))/(2.50662827*sigma)*along;
}

void main() {
    if (vTrailValid < 0.999) discard;
    if(u_photographic){
      if(outsidePhoto(gl_FragCoord.xy/u_photoViewport*2.0-1.0))discard;
      float sigma=u_photoSigmaCss;
      float y=vLineDistancePx/u_photoDpr;
      float peak=vPhotoSignal/(2.50662827*sigma*max(vPhotoLength,2.50662827*sigma));
      float halo=photoGlareFraction(peak);
      float profile=(1.0-halo)*gaussianTrail(sigma,y,vPhotoAlong,vPhotoLength);
      if(halo>0.0)profile+=halo*gaussianTrail(3.0*sigma,y,vPhotoAlong,vPhotoLength);
      vec3 light=vColor*vPhotoSignal*profile;
      if(u_photoV3){
        // El temps és el de la subpresa. El retall no es relaxa amb N.
        // Projecció de la PSF lineal convolucionada amb el moviment sideral.
        float q=max(1e-8,u_photoSensorBlurRatio);
        float a=vPhotoLength/(2.82842712*sigma);
        float ratio=a<0.0001?q:erfApprox(a)/max(1e-8,erfApprox(a/q));
        float cap=u_photoSaturationCss/q*ratio;
        float h=u_photoHaloFraction;
        float f=u_photoOuterFraction;
        float optical=(1.0-h-f)*gaussianTrail(sigma,y,vPhotoAlong,vPhotoLength)+
          h*gaussianTrail(u_photoHaloScale*sigma,y,vPhotoAlong,vPhotoLength)+
          f*gaussianTrail(u_photoOuterScale*sigma,y,vPhotoAlong,vPhotoLength);
        vec3 chromaticity=vColor/max(1e-6,dot(vColor,vec3(0.2126,0.7152,0.0722)));
        light=min(chromaticity*vPhotoSignal*optical,vec3(cap));
      }
      gl_FragColor=vec4(min(light*vPhotoAlpha,vec3(60000.0)),1.0);
    }else{
    float halfLineWidthPx = u_lineWidthPx * 0.5;
    float coverage = clamp(
        halfLineWidthPx + ${TRAIL_ANTIALIAS_RADIUS_PHYSICAL_PX.toFixed(1)} - abs(vLineDistancePx),
        0.0,
        1.0
    );
    gl_FragColor = vec4(vColor, u_alpha * coverage);
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

export class StarTrailLayerRendererImpl implements StarTrailLayerRenderer {
  private readonly rootGroup = new THREE.Group();

  private activeSessionId: string | null = null;
  private state = "idle";
  private accumulatedExposureSeconds = 0.0;
  private durationSeconds = 86_400.0;
  private lastMagnitudeLimit = 6.0;
  private startUtcMs: number | null = null;
  private currentSimUtcMs: number | null = null;
  private explicitSessionActive = false;
  private cameraPreviewEnabled = false;
  private cameraPreviewExposureSeconds = 2.0;
  private cameraPreviewMagnitudeLimit = 8.0;

  private linesGeometry: THREE.InstancedBufferGeometry | null = null;
  private linesMaterial: THREE.ShaderMaterial | null = null;
  private linesMesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.ShaderMaterial
  > | null = null;
  private selectedStarsCount = 0;
  private allocatedSegmentsPerStar = TRAIL_MAX_SEGMENTS;
  private visibleSegmentsPerStar = 0;
  private sourceResourceKey: string | null = null;
  private transformState: CelestialTransformState | null = null;

  private geometryBuildCount = 0;
  private geometryDisposeCount = 0;
  private cumulativeUploadBytes = 0;
  private exposureAngleRad = 0.0;
  private readonly drawingBufferSize = new THREE.Vector2(1.0, 1.0);

  constructor(
    parent: THREE.Group,
    private readonly starCatalog: StarTrailCatalogSource,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly viewport: StarTrailViewport,
  ) {
    this.rootGroup.name = "starTrailsRoot";
    parent.add(this.rootGroup);
  }

  public applyDelta(_delta: SceneDelta): void {}

  public setTransformState(state: CelestialTransformState): void {
    this.transformState = state;
  }

  public getStarCount(): number {
    return this.selectedStarsCount;
  }

  public getSegmentCount(): number {
    return this.selectedStarsCount * this.visibleSegmentsPerStar;
  }

  public getGpuBytes(): number {
    return this.linesGeometry
      ? estimateTrailGpuBytes(this.selectedStarsCount, this.allocatedSegmentsPerStar)
      : 0;
  }

  public getMetrics(): StarTrailRendererMetrics {
    return {
      state: this.state,
      starCount: this.selectedStarsCount,
      segmentCount: this.getSegmentCount(),
      vertexCount: this.visibleSegmentsPerStar > 0
        ? this.selectedStarsCount * (this.visibleSegmentsPerStar + 1) * 2
        : 0,
      gpuBytes: this.getGpuBytes(),
      geometryBuildCount: this.geometryBuildCount,
      geometryDisposeCount: this.geometryDisposeCount,
      cumulativeUploadBytes: this.cumulativeUploadBytes,
      exposureAngleRad: this.exposureAngleRad,
      drawCalls: this.linesMesh ? 1 : 0,
    };
  }

  public applySnapshot(payload: StarTrailsComponentPayload): void {
    if (!payload.sessionId || payload.state === "idle") {
      this.explicitSessionActive = false;
      this.clearSession();
      this.restoreCameraPreview();
      return;
    }

    this.explicitSessionActive = true;

    const sessionChanged = this.activeSessionId !== payload.sessionId;
    const magnitudeChanged = this.lastMagnitudeLimit !== payload.magnitudeLimit;

    this.activeSessionId = payload.sessionId;
    this.state = payload.state;
    this.lastMagnitudeLimit = payload.magnitudeLimit;
    this.durationSeconds = finiteNonNegative(payload.durationSeconds, 86_400.0);
    this.accumulatedExposureSeconds = finiteNonNegative(
      payload.accumulatedExposureSeconds,
      this.accumulatedExposureSeconds,
    );
    if (payload.startUtcIso !== undefined) {
      this.startUtcMs = parseUtcMs(payload.startUtcIso);
    }

    if (sessionChanged) {
      this.sourceResourceKey = null;
      this.releaseGeometry();
      this.rebuildGeometry();
    } else if (magnitudeChanged) {
      this.rebuildGeometry();
    }

    this.updateUniforms();
    this.syncStarFieldSuppression();
  }

  public setCurrentSimulationTime(isoUtc: string): void {
    this.currentSimUtcMs = parseUtcMs(isoUtc);
  }

  /** Ownership formal: explicitSession > cameraPreview > none. */
  public setCameraPreview(enabled: boolean, exposureSeconds: number, magnitudeLimit: number): void {
    const normalizedExposure = finiteNonNegative(exposureSeconds, 2.0);
    const changed = this.cameraPreviewEnabled !== enabled
      || this.cameraPreviewExposureSeconds !== normalizedExposure
      || this.cameraPreviewMagnitudeLimit !== magnitudeLimit;
    this.cameraPreviewEnabled = enabled;
    this.cameraPreviewExposureSeconds = normalizedExposure;
    this.cameraPreviewMagnitudeLimit = magnitudeLimit;
    if (!changed) return;
    if (this.explicitSessionActive) return;
    this.clearSession();
    this.restoreCameraPreview();
  }

  public update(_timestampMs: number): void {
    if (this.state === "idle") return;

    const currentResourceKey = this.currentCatalogResourceKey();
    if (currentResourceKey !== this.sourceResourceKey) {
      this.rebuildGeometry();
    }

    if (
      this.state === "running"
      && this.startUtcMs !== null
      && this.currentSimUtcMs !== null
    ) {
      this.accumulatedExposureSeconds = Math.max(
        0.0,
        Math.min(
          (this.currentSimUtcMs - this.startUtcMs) / 1000.0,
          this.durationSeconds,
        ),
      );
    }

    this.updateUniforms();
    this.syncStarFieldSuppression();
  }

  public dispose(): void {
    this.cameraPreviewEnabled = false;
    this.explicitSessionActive = false;
    this.clearSession();
    this.rootGroup.removeFromParent();
  }

  private clearSession(): void {
    this.activeSessionId = null;
    this.state = "idle";
    this.accumulatedExposureSeconds = 0.0;
    this.startUtcMs = null;
    this.sourceResourceKey = null;
    this.releaseGeometry();
    this.starCatalog.setTrailSuppressed(false);
  }

  private restoreCameraPreview(): void {
    if (!this.cameraPreviewEnabled || this.explicitSessionActive) return;
    this.activeSessionId = "camera-preview";
    this.state = "camera_preview";
    this.durationSeconds = Math.max(0.001, this.cameraPreviewExposureSeconds);
    this.accumulatedExposureSeconds = this.durationSeconds;
    this.lastMagnitudeLimit = this.cameraPreviewMagnitudeLimit;
    this.rebuildGeometry();
    this.updateUniforms();
    this.syncStarFieldSuppression();
  }

  private rebuildGeometry(): void {
    const entries = this.currentCatalogResources();
    this.releaseGeometry();
    this.sourceResourceKey = this.currentCatalogResourceKey();
    if (entries.length === 0) return;
    this.allocatedSegmentsPerStar = trailSegmentCountForDuration(this.durationSeconds);

    const selections = entries.map(entry => ({entry,indices:selectTrailStarIndices(this.state==="camera_preview" ? entry.visualMagnitudesArray??entry.magnitudesArray : entry.magnitudesArray,
      this.lastMagnitudeLimit,this.state === "camera_preview" ? entry.starCount : undefined)}));
    this.selectedStarsCount = selections.reduce((sum,value)=>sum+value.indices.length,0);
    if (this.selectedStarsCount === 0) return;

    const positions = new Float32Array(this.selectedStarsCount * 3);
    const colors = new Float32Array(this.selectedStarsCount * 3);
    const magnitudes = new Float32Array(this.selectedStarsCount);
    let outputIndex = 0;
    for (const {entry:targetEntry,indices:selectedIndices} of selections) {
      const colorAttribute = targetEntry.geometry.getAttribute("color");
      const sourceColors = colorAttribute?.array;
      const colorScale = colorAttribute?.normalized && sourceColors instanceof Uint8Array ? 255 : 1;

      for (const catalogIndex of selectedIndices) {
        const sourceOffset = catalogIndex * 3;
        const outputOffset = outputIndex * 3;
        positions[outputOffset] = targetEntry.equatorialPositions[sourceOffset]!;
        positions[outputOffset + 1] = targetEntry.equatorialPositions[sourceOffset + 1]!;
        positions[outputOffset + 2] = targetEntry.equatorialPositions[sourceOffset + 2]!;
        const channel=(offset:number)=>this.state==="camera_preview" ? (sourceColors?.[offset]??colorScale)/colorScale : quantizeTrailLinearChannel((sourceColors?.[offset]??colorScale)/colorScale);
        colors[outputOffset] = channel(sourceOffset);
        colors[outputOffset + 1] = channel(sourceOffset+1);
        colors[outputOffset + 2] = channel(sourceOffset+2);
        magnitudes[outputIndex]=targetEntry.visualMagnitudesArray?.[catalogIndex]??targetEntry.magnitudesArray[catalogIndex]!;
        outputIndex++;
      }
    }

    const ribbon = buildTrailRibbonGeometryData(this.allocatedSegmentsPerStar);
    this.linesGeometry = new THREE.InstancedBufferGeometry();
    this.linesGeometry.setAttribute("position", new THREE.BufferAttribute(ribbon.parameters, 3));
    this.linesGeometry.setIndex(new THREE.BufferAttribute(ribbon.indices, 1));
    this.linesGeometry.setAttribute(
      "equatorialPosition",
      new THREE.InstancedBufferAttribute(positions, 3),
    );
    this.linesGeometry.setAttribute(
      "trailColor",
      new THREE.InstancedBufferAttribute(colors, 3),
    );
    this.linesGeometry.instanceCount = this.selectedStarsCount;
    this.linesGeometry.setAttribute("trailMagnitude",new THREE.InstancedBufferAttribute(magnitudes,1));

    const transform = new THREE.Matrix3();
    if (this.transformState?.isValid) {
      transform.copy(this.transformState.equatorialToThree);
    }

    this.linesMaterial = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERTEX_SHADER,
      fragmentShader: TRAIL_FRAGMENT_SHADER,
      uniforms: {
        ...cameraUniforms(),
        u_equatorialToViewMatrix:{value:new THREE.Matrix3()},u_equatorialViewAnchor:{value:new THREE.Vector3()},
        u_photoExtinction:{value:0},u_photoZenithLimit:{value:99},u_photoTwilight:{value:0},
        u_horizonTexture:{value:null},u_horizonSampleCount:{value:0},u_horizonTextureWidth:{value:1},u_horizonTextureHeight:{value:1},u_horizonEnabled:{value:0},u_geometricHorizonDeg:{value:0},
        u_equatorialToENUMatrix: { value: transform },
        u_exposureAngle: { value: 0.0 },
        u_radius: { value: TRAIL_RADIUS },
        u_stereoZoom: { value: 1.0 },
        u_aspect: { value: 1.0 },
        u_trailTimeScale: { value: 1.0 },
        u_viewportSize: { value: this.drawingBufferSize.clone() },
        u_lineWidthPx: { value: TRAIL_LINE_WIDTH_CSS_PX },
        u_rasterWidthPx: {
          value: TRAIL_LINE_WIDTH_CSS_PX
            + 2.0 * TRAIL_ANTIALIAS_RADIUS_PHYSICAL_PX,
        },
        u_alpha: { value: TRAIL_STABLE_ALPHA },
      },
      blending: THREE.NormalBlending,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      toneMapped: true,
      side: THREE.DoubleSide,
    });

    this.linesMesh = new THREE.Mesh(this.linesGeometry, this.linesMaterial);
    this.linesMesh.name = "starTrailLines";
    this.linesMesh.frustumCulled = false;
    this.linesMesh.renderOrder = 1;
    this.rootGroup.add(this.linesMesh);

    const uploadBytes = estimateTrailGpuBytes(
      this.selectedStarsCount,
      this.allocatedSegmentsPerStar,
    );
    this.geometryBuildCount++;
    this.cumulativeUploadBytes += uploadBytes;
    this.updateUniforms();
  }

  private releaseGeometry(): void {
    if (this.linesMesh === null) {
      this.selectedStarsCount = 0;
      return;
    }

    this.rootGroup.remove(this.linesMesh);
    this.linesGeometry?.dispose();
    this.linesMaterial?.dispose();
    this.linesMesh = null;
    this.linesGeometry = null;
    this.linesMaterial = null;
    this.selectedStarsCount = 0;
    this.visibleSegmentsPerStar = 0;
    this.geometryDisposeCount++;
  }

  private updateUniforms(): void {
    if (this.linesMaterial === null) return;

    this.exposureAngleRad = exposureSecondsToSiderealRadians(
      this.accumulatedExposureSeconds,
      this.durationSeconds,
    );
    const uniforms = this.linesMaterial.uniforms;
    const transform = uniform<THREE.Matrix3>(uniforms, "u_equatorialToENUMatrix").value;
    if (this.transformState?.isValid) {
      transform.copy(this.transformState.equatorialToThree);
    }
    uniform<number>(uniforms, "u_exposureAngle").value = this.exposureAngleRad;

    this.visibleSegmentsPerStar = this.accumulatedExposureSeconds > 1e-4
      ? Math.min(
        this.allocatedSegmentsPerStar,
        trailSegmentCountForDuration(this.accumulatedExposureSeconds),
      )
      : 0;
    this.linesGeometry?.setDrawRange(0, this.visibleSegmentsPerStar * 6);
    uniform<number>(uniforms, "u_trailTimeScale").value = this.visibleSegmentsPerStar > 0
      ? this.allocatedSegmentsPerStar / this.visibleSegmentsPerStar
      : 1.0;

    const aspect = Math.max(1e-6, this.camera.aspect || 1.0);
    const verticalFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontalFovDeg = THREE.MathUtils.radToDeg(
      2.0 * Math.atan(Math.tan(verticalFovRad * 0.5) * aspect),
    );
    uniform<number>(uniforms, "u_stereoZoom").value = legacyStereographicZoom(horizontalFovDeg);
    uniform<number>(uniforms, "u_aspect").value = aspect;
    this.viewport.getDrawingBufferSize(this.drawingBufferSize);
    uniform<THREE.Vector2>(uniforms, "u_viewportSize").value.copy(this.drawingBufferSize);
    const pixelRatio = Math.max(1e-6, this.viewport.getPixelRatio());
    const photo=this.state==="camera_preview"?this.starCatalog.getCameraPresentation?.()??null:null;
    this.linesMaterial.blending=photo?THREE.AdditiveBlending:THREE.NormalBlending;
    updateCameraUniforms(uniforms,photo,this.drawingBufferSize.x,this.drawingBufferSize.y);
    if(photo){
      const source=this.currentCatalogResource()?.material.uniforms;
      if(source){
        for(const key of ["u_equatorialToViewMatrix","u_equatorialViewAnchor","u_horizonTexture","u_horizonSampleCount","u_horizonTextureWidth","u_horizonTextureHeight","u_horizonEnabled","u_geometricHorizonDeg"]){
          uniforms[key]!.value=source[key]!.value;
        }
        uniforms.u_photoExtinction!.value=source.u_extinctionCoefficient!.value;
        uniforms.u_photoZenithLimit!.value=source.u_zenithMagnitudeLimit!.value;
        uniforms.u_photoTwilight!.value=source.u_twilightSuppression!.value;
      }
    }
    uniform<number>(uniforms, "u_lineWidthPx").value = TRAIL_LINE_WIDTH_CSS_PX * pixelRatio;
    uniform<number>(uniforms, "u_rasterWidthPx").value = TRAIL_LINE_WIDTH_CSS_PX
      * pixelRatio
      + 2.0 * TRAIL_ANTIALIAS_RADIUS_PHYSICAL_PX;
    if(photo) uniform<number>(uniforms,"u_rasterWidthPx").value=6*photo.sigmaCss*pixelRatio;
  }

  private syncStarFieldSuppression(): void {
    const trailOwnsStellarAppearance = this.state !== "idle"
      && this.accumulatedExposureSeconds > 1e-4
      && this.selectedStarsCount > 0;
    this.starCatalog.setTrailSuppressed(trailOwnsStellarAppearance);
  }

  private currentCatalogResource(): StarResourceEntry | undefined {
    const resources = this.starCatalog.getResources();
    return resources.get("stars:general")
      ?? resources.get("stars:fallback")
      ?? resources.values().next().value;
  }

  private currentCatalogResources(): StarResourceEntry[] {
    if (this.state === "camera_preview") return [...this.starCatalog.getResources().values()];
    const current = this.currentCatalogResource();
    return current ? [current] : [];
  }

  private currentCatalogResourceKey(): string | null {
    const resources = this.currentCatalogResources();
    return resources.length ? resources.map(resource=>`${resource.resourceId}@${resource.version}`).join("|") : null;
  }
}

function parseUtcMs(isoUtc: string): number | null {
  const parsed = Date.parse(isoUtc);
  return Number.isFinite(parsed) ? parsed : null;
}

function finiteNonNegative(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0.0, value) : fallback;
}

function uniform<T>(
  uniforms: Record<string, THREE.IUniform>,
  name: string,
): THREE.IUniform<T> {
  const value = uniforms[name];
  if (value === undefined) throw new Error(`Missing star-trail shader uniform: ${name}`);
  return value as THREE.IUniform<T>;
}
