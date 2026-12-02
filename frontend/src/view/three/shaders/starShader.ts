import {
  HORIZON_GLSL_FUNCTIONS,
  HORIZON_GLSL_UNIFORMS,
} from "./horizonOcclusionShader";
import { MAGNITUDE_FLUX_EXPONENT, MINIMUM_STAR_ALPHA } from "./starVisibilityConstants";
import { STAR_VISUAL_PARAMS } from "./starVisualParams";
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
  uniform float u_pointScale;
  uniform float u_devicePixelRatio;
  uniform float u_radius;
  uniform float u_zenithMagnitudeLimit;
  uniform float u_extinctionCoefficient;
  uniform float u_twilightSuppression;
  uniform float u_fadeWidthMag;
  uniform float u_displayReferenceMagnitude;
  ${HORIZON_GLSL_UNIFORMS}

  varying vec3 vColor;
  varying float vMagnitude;
  varying float vAlpha;
  varying float vDisplayIntensity;
  varying float vPhotoPeak;
  varying float vPhotoDiameter;
  varying vec3 vPhotoCut;
  ${CAMERA_GLSL}
  ${HORIZON_GLSL_FUNCTIONS}

  void main() {
    vColor = color;
    vMagnitude = u_useVisualMagnitude ? visualMagnitude : magnitude;
    vec3 posWorld = u_equatorialToENUMatrix * position;
    float altitudeDeg = degrees(asin(clamp(posWorld.y / length(posWorld), -1.0, 1.0)));

    if (altitudeDeg < horizonElevationAtDirection(posWorld)) {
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
      - u_twilightSuppression;
    float contrastMagnitude = vMagnitude;
    vAlpha = 1.0 - smoothstep(
      effectiveLimit - u_fadeWidthMag,
      effectiveLimit,
      contrastMagnitude
    );
    float relativeFlux = pow(10.0, clamp(-${MAGNITUDE_FLUX_EXPONENT} *
      (vMagnitude + extinction - u_displayReferenceMagnitude), -30.0, 30.0));
    vDisplayIntensity = relativeFlux / (1.0 + relativeFlux);
    vPhotoPeak=u_photoSignalZero*pow(10.0,-0.4*(vMagnitude+extinction))/(6.2831853*u_photoSigmaCss*u_photoSigmaCss);
    // El color codifica cromaticitat. A igual V, igual luminància lineal
    // abans del sensor; normalitzar només el canal màxim enfosquia les blaves.
    if(u_photoV3)vColor/=max(1e-6,dot(vColor,vec3(0.2126,0.7152,0.0722)));
    vPhotoCut=u_photoV3?photoClipRadius(vColor*vPhotoPeak,u_photoSaturationCss):vec3(0.0);
    if(u_photographic) vAlpha=contrastMagnitude>effectiveLimit?0.0:
      smoothstep(3.0,5.0,photoSnr(vMagnitude,position.z,extinction));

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
    float baseSize = max(1.8, (7.0 - vMagnitude) * 1.8);
    if (vMagnitude < 1.0) baseSize += (1.0 - vMagnitude) * 4.0;
    // Un punt subpíxel pot perdre tots els fragments del disc circular.
    gl_PointSize = clamp(baseSize * u_pointScale * u_devicePixelRatio, ${STAR_VISUAL_PARAMS.minPointSize.toFixed(1)} * u_devicePixelRatio, 64.0);
    if(u_photographic){
      float rasterPeak=vPhotoPeak*max(vColor.r,max(vColor.g,vColor.b));
      float radius=u_photoSigmaCss*sqrt(max(9.0,2.0*log(max(rasterPeak,1.0)/0.0003)));
      float wingScale=u_photoV3?u_photoHaloScale:3.0;
      float haloPeak=rasterPeak*(u_photoV3?u_photoHaloFraction:photoGlareFraction(vPhotoPeak))/(wingScale*wingScale);
      if(haloPeak>0.0003)radius=max(radius,wingScale*u_photoSigmaCss*sqrt(2.0*log(haloPeak/0.0003)));
      if(u_photoV3){
        float outerPeak=rasterPeak*u_photoOuterFraction/(u_photoOuterScale*u_photoOuterScale);
        float threshold=min(0.0003,max(1e-8,u_photoSaturationCss*0.0001));
        if(outerPeak>threshold)radius=max(radius,u_photoOuterScale*u_photoSigmaCss*sqrt(2.0*log(outerPeak/threshold)));
      }
      gl_PointSize=clamp(2.0*radius*u_devicePixelRatio,2.0*u_devicePixelRatio,u_photoMaxPointSize);
    }
    vPhotoDiameter=gl_PointSize/u_devicePixelRatio;
  }
`;

export const STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform bool u_nakedEyeResponse;
  varying vec3 vColor;
  varying float vMagnitude;
  varying float vAlpha;
  varying float vDisplayIntensity;
  varying float vPhotoPeak;
  varying float vPhotoDiameter;
  varying vec3 vPhotoCut;
  ${CAMERA_GLSL}

  void main() {
    if(u_photographic){
      if(outsidePhoto(gl_FragCoord.xy/u_photoViewport*2.0-1.0)) discard;
      vec2 delta=(gl_PointCoord-vec2(0.5))*vPhotoDiameter;
      gl_FragColor=vec4(min(photoPointLight(vColor*vPhotoPeak,dot(delta,delta),u_photoSigmaCss,vPhotoCut)*vAlpha,vec3(60000.0)),1.0);
    }else{
    vec2 coord = gl_PointCoord - vec2(0.5);
    float distSq = dot(coord, coord);
    if (distSq > 0.25) discard;
    float dist = sqrt(distSq) * 2.0;
    float coreAlpha = (1.0 - smoothstep(0.15, 1.0, dist));
    float spikeAlpha = 0.0;
    if (!u_nakedEyeResponse && vMagnitude < 1.5) {
      float spikeWidth = 0.04;
      float dx = abs(coord.x);
      float dy = abs(coord.y);
      float spikeIntensity = (1.5 - vMagnitude) * 0.7;
      float spikeX = (1.0 - smoothstep(0.0, spikeWidth, dy)) * (1.0 - smoothstep(0.0, 0.48, dx));
      float spikeY = (1.0 - smoothstep(0.0, spikeWidth, dx)) * (1.0 - smoothstep(0.0, 0.48, dy));
      spikeAlpha = (spikeX + spikeY) * spikeIntensity;
    }
    float finalAlpha = clamp(coreAlpha + spikeAlpha, 0.0, 1.0);
    vec3 finalColor = vColor;
    if (dist < 0.3) {
      finalColor = mix(vColor, vec3(1.0), (0.3 - dist) / 0.3 * 0.6);
    }
    // Composició de llum lineal ABANS de codificar sRGB. Aplicar aquesta
    // intensitat com a alfa després de la gamma enfosquia de nou les febles.
    gl_FragColor = u_nakedEyeResponse
      ? vec4(finalColor * finalAlpha * vAlpha * vDisplayIntensity, 1.0)
      : vec4(finalColor, finalAlpha * vAlpha);
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
