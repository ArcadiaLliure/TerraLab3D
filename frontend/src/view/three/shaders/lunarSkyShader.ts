import {
  LUNAR_AEROSOL_ALBEDO, LUNAR_AEROSOL_G, LUNAR_ISOTROPIC_PHASE, LUNAR_SKY_SAMPLES,
} from "../../../domain/lunarSkyTable";
import { AIRGLOW_EARTH_RADIUS_RATIO_SQUARED, CRUMEY_JOIN_SCALE, CRUMEY_POINT, SCOTOPIC_MAX_CDM2 } from "../../../domain/lunarSkyVisual";

import { REFERENCE_SKY_CDM2 } from "../../../domain/naturalNightDisplay";

const [crumeyA, crumeyB, crumeyC, crumeyD] = CRUMEY_POINT;

export const LUNAR_SKY_GLSL = /* glsl */ `
  uniform sampler2D u_lunarSkyLut;
  uniform vec3 u_lunarSkyDirection;
  uniform float u_lunarSkyScale;
  uniform float u_lunarSkyAirmass;
  uniform float u_lunarSkyBackgroundZenith;
  uniform vec3 u_lunarSkyMolecularDepth;
  uniform vec3 u_lunarSkyAerosolDepth;

  float lunarSightlineAirmass(float up) {
    float index = sqrt(clamp(up, 0.0, 1.0)) * ${LUNAR_SKY_SAMPLES - 1}.0;
    float start = floor(index);
    // Interpolació manual: la taula de precisió float no requereix filtratge lineal.
    return mix(
      texture2D(u_lunarSkyLut, vec2((start + 0.5) / ${LUNAR_SKY_SAMPLES}.0, 0.5)).r,
      texture2D(u_lunarSkyLut, vec2((start + 1.5) / ${LUNAR_SKY_SAMPLES}.0, 0.5)).r,
      fract(index));
  }

  vec3 lunarRelativeRadianceRGB(vec3 direction) {
    if (u_lunarSkyScale <= 0.0 || direction.y < 0.0) return vec3(0.0);
    float cosine = clamp(dot(direction, u_lunarSkyDirection), -1.0, 1.0);
    float g = ${LUNAR_AEROSOL_G};
    float rayleigh = 0.75 * (1.0 + cosine * cosine) * ${LUNAR_ISOTROPIC_PHASE};
    float mieBase = 1.0 + g * g - 2.0 * g * cosine;
    float mie = (1.0 - g * g) * ${LUNAR_ISOTROPIC_PHASE} / (mieBase * sqrt(mieBase));
    float sightline = lunarSightlineAirmass(direction.y);
    vec3 depth = u_lunarSkyMolecularDepth + u_lunarSkyAerosolDepth;
    vec3 delta = depth * abs(sightline - u_lunarSkyAirmass);
    vec3 mean = mix(vec3(1.0) - 0.5 * delta + delta * delta / 6.0,
      (vec3(1.0) - exp(-delta)) / max(delta, vec3(1e-3)), step(vec3(1e-3), delta));
    vec3 path = sightline * exp(-depth * min(sightline, u_lunarSkyAirmass)) * mean;
    return u_lunarSkyScale * path *
      (u_lunarSkyMolecularDepth * rayleigh + u_lunarSkyAerosolDepth * mie * ${LUNAR_AEROSOL_ALBEDO});
  }

  float moonlessRelativeBrightness(float up, float extinctionCoefficient) {
    float u = clamp(up, 0.0, 1.0);
    float projection = inversesqrt(1.0 - ${AIRGLOW_EARTH_RADIUS_RATIO_SQUARED.toFixed(12)} * (1.0 - u * u));
    float transmission = pow(10.0, -0.4 * extinctionCoefficient * (lunarSightlineAirmass(u) - 1.0));
    return max(1.0, projection * transmission) + max(0.0, u_lunarSkyBackgroundZenith - 1.0);
  }

  float crumeyThresholdRoot(float relativeBrightness) {
    float luminance = relativeBrightness * ${REFERENCE_SKY_CDM2};
    float x = sqrt(sqrt(max(1e-5, luminance)));
    return x * (luminance <= ${SCOTOPIC_MAX_CDM2} ? ${crumeyA} + x * ${crumeyB}
      : ${CRUMEY_JOIN_SCALE} * (${crumeyC} + x * ${crumeyD}));
  }

  float lunarContrastPenalty(vec3 direction, float extinctionCoefficient) {
    if (u_lunarSkyScale <= 0.0 || direction.y < 0.0) return 0.0;
    float background = moonlessRelativeBrightness(direction.y, extinctionCoefficient);
    float total = background + lunarRelativeRadianceRGB(direction).g;
    return 5.0 * log2(crumeyThresholdRoot(total) / crumeyThresholdRoot(background)) * 0.30102999566;
  }
`;
