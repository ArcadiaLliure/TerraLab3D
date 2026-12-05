import {
  HORIZON_GLSL_FUNCTIONS,
  HORIZON_GLSL_UNIFORMS,
} from "./horizonOcclusionShader";
import { MAGNITUDE_FLUX_EXPONENT, MINIMUM_STAR_ALPHA } from "./starVisibilityConstants";
import { LUNAR_SKY_GLSL } from "./lunarSkyShader";
import { CAMERA_GLSL } from "../cameraPhotometry";

/** Photometric star shader with the shared terrain-horizon lookup. */
export const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float magnitude;
  attribute float visualMagnitude;
  attribute vec3 color;

  uniform mat3 u_equatorialToENUMatrix;
  uniform mat3 u_equatorialToViewMatrix;
  uniform vec3 u_equatorialViewAnchor;
  uniform float u_magnitudeLimit;
  uniform bool u_useVisualMagnitude;
  uniform bool u_nakedEyeResponse;
  uniform bool u_telescopeVisualMode;
  uniform bool u_linearHdrOutput;
  uniform float u_pointScale;
  uniform float u_devicePixelRatio;
  uniform float u_radius;
  uniform vec4 u_lunarOccluder;
  uniform float u_zenithMagnitudeLimit;
  uniform float u_extinctionCoefficient;
  uniform float u_twilightSuppression;
  uniform float u_fadeWidthMag;
  uniform float u_displayReferenceMagnitude;
  ${HORIZON_GLSL_UNIFORMS}

  varying vec3 vColor;
  varying float vMagnitude;
  varying float vAlpha;
  varying float vVisualFlux;
  varying float vVisualSigma;
  varying float vPhotoPeak;
  varying float vPhotoDiameter;
  varying vec3 vPhotoCut;
  ${CAMERA_GLSL}
  ${HORIZON_GLSL_FUNCTIONS}
  ${LUNAR_SKY_GLSL}

  void main() {
    vColor = color / max(1e-6, dot(color, vec3(0.2126, 0.7152, 0.0722)));
    vMagnitude = u_useVisualMagnitude ? visualMagnitude : magnitude;
    vec3 posWorld = u_equatorialToENUMatrix * position;
    vec3 directionWorld = normalize(posWorld);
    float altitudeDeg = degrees(asin(clamp(directionWorld.y, -1.0, 1.0)));

    // Bloqueja el raig de l'estrella abans d'aplicar-ne la PSF, a qualsevol FOV.
    // La corda conserva la precisió al limbe fins i tot en angles petits.
    vec3 lunarChord = directionWorld - u_lunarOccluder.xyz;
    bool behindMoon = u_lunarOccluder.w >= 0.0 && dot(lunarChord, lunarChord) <= u_lunarOccluder.w;
    if (behindMoon || altitudeDeg < horizonElevationAtDirection(posWorld)) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      return;
    }

    // Atmospheric extinction remains independent of terrain occlusion.
    float hAtmosphere = max(0.0, altitudeDeg);
    float denominator = sin(radians(hAtmosphere))
      + 0.50572 * pow(hAtmosphere + 6.07995, -1.6364);
    float airmass = hAtmosphere >= 90.0 ? 1.0 : 1.0 / denominator;
    float extinction = u_extinctionCoefficient * (airmass - 1.0);
    float effectiveLimit = u_zenithMagnitudeLimit
      - extinction
      - u_twilightSuppression
      - ((!u_photographic && !u_telescopeVisualMode) ? lunarContrastPenalty(directionWorld, u_extinctionCoefficient) : 0.0);
    float contrastMagnitude = vMagnitude;
    vAlpha = 1.0 - smoothstep(
      effectiveLimit - u_fadeWidthMag,
      effectiveLimit,
      contrastMagnitude
    );
    vVisualFlux = 0.45 * pow(10.0, clamp(-${MAGNITUDE_FLUX_EXPONENT} *
      (vMagnitude + extinction - u_displayReferenceMagnitude), -12.0, 12.0));
    vVisualSigma = (u_telescopeVisualMode ? 0.48 : 0.52) * u_pointScale;
    vPhotoPeak=u_photoSignalZero*pow(10.0,-0.4*(vMagnitude+extinction))/(6.2831853*u_photoSigmaCss*u_photoSigmaCss);
    vPhotoCut=u_photoV3?photoClipRadius(vColor*vPhotoPeak,u_photoSaturationCss):vec3(0.0);
    if(u_photographic) vAlpha=contrastMagnitude>effectiveLimit+1.0?0.0:
      smoothstep(2.0,5.0,photoSnr(vMagnitude,position.z,extinction));

    if (vMagnitude > u_magnitudeLimit || vAlpha < ${MINIMUM_STAR_ALPHA}) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    // Camera-relative angular floating origin. At telescope FOVs, multiplying
    // the absolute direction by two independent float32 matrices makes the
    // least-significant bits visible as pixel-scale wobble. The view-centre
    // anchor makes those operations act on small angular deltas instead.
    vec3 viewDirection = vec3(0.0, 0.0, -1.0)
      + u_equatorialToViewMatrix * (position - u_equatorialViewAnchor);
    vec4 mvPosition = vec4(viewDirection * u_radius, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float colorGain = max(vColor.r, max(vColor.g, vColor.b));
    if(u_photographic){
      float rasterPeak=vPhotoPeak*colorGain;
      float threshold=0.0003;
      float radius=u_photoSigmaCss*sqrt(max(9.0,2.0*log(max(rasterPeak,1.0)/threshold)));
      float wingScale=u_photoV3?u_photoHaloScale:3.0;
      float haloPeak=rasterPeak*(u_photoV3?u_photoHaloFraction:photoGlareFraction(vPhotoPeak))/(wingScale*wingScale);
      if(haloPeak>threshold)radius=max(radius,wingScale*u_photoSigmaCss*sqrt(2.0*log(haloPeak/threshold)));
      if(u_photoV3){
        float v2=u_photoOuterScale*u_photoOuterScale;
        float q2=u_photoSensorBlurRatio*u_photoSensorBlurRatio;
        float vEff2=q2*v2+(1.0-q2);
        float outerPeak=rasterPeak*0.8*u_photoOuterFraction/vEff2;
        float outerThr=min(threshold,max(1e-8,u_photoSaturationCss*0.0001));
        if(outerPeak>outerThr)radius=max(radius,u_photoSigmaCss*sqrt(2.0*vEff2*(pow(outerPeak/outerThr,0.5555556)-1.0)));
        if(u_photoSpikeCount>0 && u_photoSpikeFraction>0.0){
          float pairs=float(max(1,u_photoSpikeCount/2));
          float ws=max(0.35,0.45*u_photoSigmaCss);
          float Ls=9.0*u_photoSigmaCss;
          float spikePeak=rasterPeak*1.25331414*u_photoSigmaCss*u_photoSigmaCss*u_photoSpikeFraction/(pairs*ws*Ls);
          if(spikePeak>outerThr)radius=max(radius,Ls*(sqrt(spikePeak/outerThr)-1.0));
        }
      }
      gl_PointSize=clamp(2.0*radius*u_devicePixelRatio,2.0*u_devicePixelRatio,u_photoMaxPointSize);
      if(u_photoV3 && u_photoSigmaCss*u_photoDpr<0.75)
        gl_PointSize=min(gl_PointSize+2.0,u_photoMaxPointSize);
    }else{
      float peakDensity = vVisualFlux * vAlpha * colorGain / (6.2831853 * vVisualSigma * vVisualSigma);
      float thr = 0.0002;
      float radius = vVisualSigma * sqrt(max(9.0, 2.0 * log(max(peakDensity, 1.0) / thr)));
      float h = u_telescopeVisualMode ? 0.025 : 0.035;
      float v = u_telescopeVisualMode ? 3.5 : 3.8;
      float v2 = v * v;
      float outerPeak = peakDensity * 1.5 * h / v2;
      if (outerPeak > thr) radius = max(radius, vVisualSigma * sqrt(2.0 * v2 * (pow(outerPeak / thr, 0.4) - 1.0)));
      if (u_telescopeVisualMode) {
        float ws = max(0.35, 0.48 * vVisualSigma);
        float Ls = 6.5 * vVisualSigma;
        float spikePeak = peakDensity * 1.25331414 * vVisualSigma * vVisualSigma * 0.0015 / (2.0 * ws * Ls);
        if (spikePeak > thr) radius = max(radius, Ls * (sqrt(spikePeak / thr) - 1.0));
      }
      gl_PointSize = clamp(2.0 * radius * u_devicePixelRatio, 2.0 * u_devicePixelRatio, u_photoMaxPointSize);
      if (vVisualSigma * u_devicePixelRatio < 0.75) {
        gl_PointSize = min(gl_PointSize + 2.0, u_photoMaxPointSize);
      }
    }
    vPhotoDiameter=gl_PointSize/u_devicePixelRatio;
  }
`;

export const STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform bool u_nakedEyeResponse;
  uniform bool u_telescopeVisualMode;
  uniform bool u_linearHdrOutput;
  uniform float u_devicePixelRatio;
  varying vec3 vColor;
  varying float vMagnitude;
  varying float vAlpha;
  varying float vVisualFlux;
  varying float vVisualSigma;
  varying float vPhotoPeak;
  varying float vPhotoDiameter;
  varying vec3 vPhotoCut;
  ${CAMERA_GLSL}

  float visualPsf(vec2 delta, float sigma, float edgeRadius) {
    float h = u_telescopeVisualMode ? 0.025 : 0.035;
    float s = u_telescopeVisualMode ? 0.0015 : 0.0;
    float v = u_telescopeVisualMode ? 3.5 : 3.8;
    float v2 = v * v;
    float t = 0.5 * dot(delta, delta) / (sigma * sigma);
    float norm = 1.0 / (6.2831853 * sigma * sigma);
    float psf = norm * ((1.0 - h - s) * exp(-t) + (1.5 * h / v2) * pow(1.0 + t / v2, -2.5));
    if (u_telescopeVisualMode) {
      float ws = max(0.35, 0.48 * sigma);
      float Ls = 6.5 * sigma;
      float amp = 1.25331414 * s / (2.0 * 6.2831853 * ws * Ls);
      float r = length(delta);
      float edgeFade = edgeRadius > 0.0 ? 1.0 - smoothstep(0.70 * edgeRadius, 0.98 * edgeRadius, r) : 1.0;
      // 4 espícules a 45° i 135° coherents amb l'aranya d'un reflector.
      float d1 = abs(delta.x + delta.y) * 0.70710678;
      float a1 = abs(delta.x - delta.y) * 0.70710678;
      float d2 = a1;
      float a2 = d1;
      float spike1 = exp(-0.5 * (d1 * d1) / (ws * ws)) / ((1.0 + a1 / Ls) * (1.0 + a1 / Ls));
      float spike2 = exp(-0.5 * (d2 * d2) / (ws * ws)) / ((1.0 + a2 / Ls) * (1.0 + a2 / Ls));
      psf += amp * edgeFade * (spike1 + spike2);
    }
    return psf;
  }

  float visualPointPixel(vec2 delta, float sigma, float edgeRadius) {
    if (sigma * u_devicePixelRatio >= 0.75) {
      return visualPsf(delta, sigma, edgeRadius);
    }
    float offset = 0.3872983346 / max(1.0, u_devicePixelRatio);
    float result = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 p = delta + vec2(float(x), float(y)) * offset;
        float weight = (x == 0 ? 0.4444444444 : 0.2777777778) * (y == 0 ? 0.4444444444 : 0.2777777778);
        result += weight * visualPsf(p, sigma, edgeRadius);
      }
    }
    return result;
  }

  void main() {
    if(u_photographic){
      if(outsidePhoto(gl_FragCoord.xy/u_photoViewport*2.0-1.0)) discard;
      vec2 delta=(gl_PointCoord-vec2(0.5))*vPhotoDiameter;
      gl_FragColor=vec4(min(photoPointPixel(vColor*vPhotoPeak,delta,u_photoSigmaCss,vPhotoCut,0.5*vPhotoDiameter)*vAlpha,vec3(60000.0)),1.0);
    }else{
      vec2 delta = (gl_PointCoord - vec2(0.5)) * vPhotoDiameter;
      float psf = visualPointPixel(delta, vVisualSigma, 0.5 * vPhotoDiameter);
      vec3 light = vColor * vVisualFlux * psf * vAlpha;
      if (u_linearHdrOutput) {
        gl_FragColor = vec4(min(light, vec3(60000.0)), 1.0);
      } else {
        float knee = 0.85;
        vec3 excess = max(light - knee, vec3(0.0));
        vec3 tone = min(light, vec3(knee)) + (1.0 - knee) * excess / ((1.0 - knee) + excess);
        gl_FragColor = vec4(tone, 1.0);
      }
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
