import { LUNAR_SKY_SAMPLES } from "../../../domain/lunarSkyTable";
import { LUNAR_VISUAL_CONTRAST_COEFFICIENT } from "../../../domain/lunarSkyVisual";

export const LUNAR_SKY_GLSL = /* glsl */ `
  uniform sampler2D u_lunarSkyLut;
  uniform vec3 u_lunarSkyDirection;
  uniform float u_lunarSkyScale;

  vec2 lunarSkySample(float t) {
    float index = clamp(t, 0.0, 1.0) * ${LUNAR_SKY_SAMPLES - 1}.0;
    float start = floor(index);
    // Interpolació manual: RG32F no necessita l'extensió de filtratge bilateral.
    return mix(
      texture2D(u_lunarSkyLut, vec2((start + 0.5) / ${LUNAR_SKY_SAMPLES}.0, 0.5)).rg,
      texture2D(u_lunarSkyLut, vec2((start + 1.5) / ${LUNAR_SKY_SAMPLES}.0, 0.5)).rg,
      fract(index));
  }

  float lunarRelativeBrightness(vec3 direction) {
    if (u_lunarSkyScale <= 0.0 || direction.y < 0.0) return 0.0;
    float angular = acos(clamp(dot(direction, u_lunarSkyDirection), -1.0, 1.0));
    return u_lunarSkyScale * lunarSkySample(angular * 0.31830988618).r
      * lunarSkySample(direction.y).g;
  }

  float lunarContrastPenalty(vec3 direction) {
    return ${LUNAR_VISUAL_CONTRAST_COEFFICIENT} * log2(1.0 + lunarRelativeBrightness(direction))
      * 0.30102999566;
  }
`;
