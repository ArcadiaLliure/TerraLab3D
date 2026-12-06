import { REFERENCE_SKY_CDM2 } from "../../../domain/naturalNightDisplay";
import { SCOTOPIC_MAX_CDM2 } from "../../../domain/lunarSkyVisual";
import { LUNAR_SKY_GLSL } from "./lunarSkyShader";

export const skyVertexShader = `
uniform mat4 u_skyInverseProjection;
uniform mat4 u_skyCameraToWorld;
varying vec3 vViewRay;

void main() {
    // Triangle de pantalla: el raig ENU no depèn de cares ni costures d'un cub.
    vec4 cameraRay = u_skyInverseProjection * vec4(position.xy, 0.0, 1.0);
    vViewRay = mat3(u_skyCameraToWorld) * cameraRay.xyz;
    gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

export const SKY_RADIANCE_GLSL = `
uniform vec3 u_sunDirectionENU;
uniform bool u_solarGlowVisible;
uniform float u_sunAltitudeDeg;
uniform float u_solarDiscTransmission;
uniform float u_skyEclipseDimmingFactor;
uniform float u_twilightFactor;
uniform float u_turbidity;
uniform float u_artificialBrightness;
uniform bool u_atmosphereEnabled;
uniform bool u_lightPollutionEnabled;
uniform bool u_pureColors;
uniform bool u_eyeSky;
uniform float u_naturalNightExposure;
uniform float u_skyExtinction;
uniform int u_diagnosticMode;
uniform vec3 u_zenithColorLinear;
uniform vec3 u_horizonColorLinear;
uniform vec3 u_groundColorLinear;
uniform float u_geometricHorizonDeg;
${LUNAR_SKY_GLSL}

uniform sampler2D u_skyglowTexture;
uniform int u_skyglowAzimuths;
uniform int u_skyglowElevations;
uniform float u_skyglowElevationStart;
uniform float u_skyglowElevationStep;

const float SKY_PI = 3.14159265359;

// sRGB (0.55, 0.51, 0.43) decoded once to linear-sRGB.
const vec3 COLOR_LP_GLOW = vec3(0.2633, 0.2232, 0.1559);

// Direcció normalitzada Three/ENU i resultat en RGB lineal de la vista.
vec3 skyRadianceLinear(vec3 viewDir) {
    
    // Altitud de vista (ENU Y és amunt)
    float viewAlt = asin(clamp(viewDir.y, -1.0, 1.0));
    float viewAltDeg = viewAlt * 180.0 / SKY_PI;
    

    
    if (!u_atmosphereEnabled) {
        // Sense atmosfera: fons negre
        return vec3(0.0);
    }
    
    // 1. PALETA COMPARTIDA — resolta una vegada al snapshot del Pas 7.
    vec3 zenithColor = u_zenithColorLinear;
    vec3 horizonColor = u_horizonColorLinear;

    // 2. MIX HORITZÓ - ZENIT (per a la vista actual)
    // El gradient va ràpid a prop de l'horitzó i és estable amunt
    float zenithBlend = clamp(pow(max(0.0, viewDir.y), 0.5), 0.0, 1.0);
    vec3 skyColor = mix(horizonColor, zenithColor, zenithBlend);
    if (viewAltDeg < u_geometricHorizonDeg && u_diagnosticMode != 2) {
        // Referència angular del backend. Les malles DEM es dibuixen al davant.
        return max(vec3(0.004, 0.006, 0.009), mix(u_groundColorLinear, horizonColor, 0.18));
    }

    if (u_solarGlowVisible) {
        // 3. GLOW SOLAR (Scattering)
        float gamma = acos(clamp(dot(viewDir, u_sunDirectionENU), -1.0, 1.0));

        if (u_sunAltitudeDeg > -18.0) {
            // Intensitat base depèn de l'altitud solar
            float sunIntensity = smoothstep(-18.0, 10.0, u_sunAltitudeDeg);

            // El glow es concentra al voltant del sol: cos^4(gamma)
            float glowFactor = pow(max(0.0, cos(gamma)), 4.0);
            // Ampliat per terbolesa
            glowFactor *= min(1.0, u_turbidity * 0.5);

            // Constants are linear-sRGB equivalents of the established sRGB
            // scattering colours, so output encoding does not brighten them twice.
            vec3 glowColor = mix(
                vec3(1.0, 0.6038, 0.1329),
                vec3(1.0, 1.0, 0.7874),
                sunIntensity
            );
            skyColor += glowColor * glowFactor * sunIntensity * 0.5 * u_solarDiscTransmission;
        }

        // 3b. AURÈOLA SOLAR ATMOSFÈRICA (Mie, sense lens flare)
        // Dues escales angulars donen un nucli compacte i una dispersió exterior
        // suau. La terbolesa amplia l'aurèola; el Sol sota l'horitzó no la dibuixa.
        float sunAboveHorizon = smoothstep(-0.833, 1.5, u_sunAltitudeDeg);
        float haze = clamp((u_turbidity - 1.0) / 9.0, 0.0, 1.0);
        float innerWidthRad = mix(0.018, 0.040, haze);
        float outerWidthRad = mix(0.055, 0.120, haze);
        float innerAureole = exp(-gamma / innerWidthRad);
        float outerAureole = exp(-gamma / outerWidthRad);
        float lowSunWarmth = 1.0 - smoothstep(3.0, 25.0, u_sunAltitudeDeg);
        vec3 solarHaloColor = mix(
            vec3(1.0, 0.6383, 0.2957),
            vec3(1.0, 0.1195, 0.0072),
            lowSunWarmth
        );
        float solarHalo = sunAboveHorizon
            * (innerAureole * mix(0.72, 0.92, haze)
                + outerAureole * mix(0.10, 0.22, haze));
        skyColor += solarHaloColor * solarHalo * u_solarDiscTransmission;
    }

    // The backend palette already carries the eclipse dimming.  Keep only a
    // modest local contrast response here: applying the full factor twice made
    // totality look like an ordinary black night instead of deep twilight.
    skyColor *= mix(0.88, 1.0, u_skyEclipseDimmingFactor);
    
    // 4. CONTAMINACIÓ LUMÍNICA (Skyglow direccional o Bortle Glow fallback)
    bool hasDirectional = u_skyglowElevations > 0;
    
    if (u_diagnosticMode == 1) {
        // natural_only: no fem res, mantenim skyColor (no hi ha contaminació)
    } else if (u_diagnosticMode == 2) {
        // artificial_only: descartem fons natural i no respectem el commutador ordinari.
        if (hasDirectional) {
            float az = atan(viewDir.x, -viewDir.z);
            float u = fract(az / (2.0 * SKY_PI) + 1.0) + 0.5 / float(u_skyglowAzimuths);
            float elIndex = (viewAltDeg - u_skyglowElevationStart) / u_skyglowElevationStep;
            float v = clamp((elIndex + 0.5) / float(u_skyglowElevations), 0.0, 1.0);
            float lpRadiance = texture2D(u_skyglowTexture, vec2(u, v)).r;
            // Després de corregir el solver (inverse square law), el rang és ~[0.0, 1.5]
            // per a llocs raonables. Es pot pintar directament de manera lineal.
            float displayStrength = lpRadiance;
            float lpStrength = displayStrength * u_twilightFactor;
            skyColor = COLOR_LP_GLOW * lpStrength;
        } else {
            // Indiquem explícitament que el buffer està absent. No presentem negre pur
            // com si fos una dada vàlida de contaminació zero. Fons vermell d'avís.
            skyColor = vec3(0.5, 0.0, 0.0);
        }
    } else {
        // combined: comportament ordinari. Respecta el commutador "Contaminació lumínica" global.
        if (u_lightPollutionEnabled) {
            // Un cop corregida la física del solver, els valors ja són componibles
            // (rang 0.0 - 1.5). Podem re-activar la direccionalitat.
            if (hasDirectional) {
                float az = atan(viewDir.x, -viewDir.z);
                float u = fract(az / (2.0 * SKY_PI) + 1.0) + 0.5 / float(u_skyglowAzimuths);
                float elIndex = (viewAltDeg - u_skyglowElevationStart) / u_skyglowElevationStep;
                float v = clamp((elIndex + 0.5) / float(u_skyglowElevations), 0.0, 1.0);
                
                float lpRadiance = texture2D(u_skyglowTexture, vec2(u, v)).r;
                float lpStrength = lpRadiance * u_twilightFactor;
                skyColor += COLOR_LP_GLOW * lpStrength;
            } else if (!u_eyeSky && u_artificialBrightness > 0.0) {
                // Fons zenital uniforme i neutre en RGB lineal. El límit
                // fotomètric estel·lar es calcula separadament al backend.
                skyColor += vec3(0.024 * u_artificialBrightness * u_twilightFactor);
            }
        }
    }
    
    // 5. COLORS PURS vs REALISTES
    if (u_pureColors) {
        // En mode pur, quantitzem o exagerem saturació per debug visual
        skyColor = floor(skyColor * 8.0) / 8.0; 
    }
    
    // Clamp final i alpha 1.0
    if (u_eyeSky && u_diagnosticMode != 2) {
        // Fons artificial manual/SQM i natural en la mateixa referència V.
        // No convertim la capa VIIRS relativa en una mesura fotomètrica.
        float background = moonlessRelativeBrightness(viewDir.y, u_skyExtinction);
        vec3 moonlight = lunarRelativeRadianceRGB(viewDir);
        // Presentació mesòpica aproximada (interval de treball CIE 191).
        // El canal V no canvia; no transformem la radiància que usa el selector.
        float physicalV = (background + moonlight.g) * ${REFERENCE_SKY_CDM2};
        float coneWeight = clamp(log2(max(physicalV, ${SCOTOPIC_MAX_CDM2}) / ${SCOTOPIC_MAX_CDM2}) / log2(5.0 / ${SCOTOPIC_MAX_CDM2}), 0.0, 1.0);
        vec3 night = vec3(u_twilightFactor * background) + mix(vec3(moonlight.g), moonlight, coneWeight);
        skyColor += u_naturalNightExposure * night;
    }
    return clamp(skyColor, 0.0, 1.0);
}
`;

export const skyFragmentShader = `
${SKY_RADIANCE_GLSL}
uniform float u_photoSkyLevel;
varying vec3 vViewRay;

void main() {
    vec3 viewDir = normalize(vViewRay);
    float viewAltDeg = degrees(asin(clamp(viewDir.y, -1.0, 1.0)));
    bool belowHorizon = viewAltDeg < u_geometricHorizonDeg && u_diagnosticMode != 2;
    // Exposició única: fons mitjà del detector de referència, sense l'estirament visual.
    if (u_atmosphereEnabled && !belowHorizon && u_photoSkyLevel >= 0.0
        && u_sunAltitudeDeg < -18.0 && u_diagnosticMode == 0) {
        gl_FragColor = vec4(vec3(u_photoSkyLevel), 1.0);
        #include <colorspace_fragment>
        return;
    }
    gl_FragColor = vec4(skyRadianceLinear(viewDir), 1.0);
    if (!belowHorizon && u_atmosphereEnabled) {
        #include <tonemapping_fragment>
    }
    #include <colorspace_fragment>
}
`;

/** CPU mirror of the shader's scalar halo profile for deterministic QA. */
export function solarAtmosphericHaloStrength(
  angularSeparationDeg: number,
  sunAltitudeDeg: number,
  turbidity: number,
): number {
  if (![angularSeparationDeg, sunAltitudeDeg, turbidity].every(Number.isFinite)) return 0;
  const gamma = Math.max(0, angularSeparationDeg) * Math.PI / 180;
  const aboveHorizon = smoothstep(-0.833, 1.5, sunAltitudeDeg);
  const haze = clamp01((turbidity - 1) / 9);
  const innerWidth = lerp(0.018, 0.040, haze);
  const outerWidth = lerp(0.055, 0.120, haze);
  return aboveHorizon * (
    Math.exp(-gamma / innerWidth) * lerp(0.72, 0.92, haze)
    + Math.exp(-gamma / outerWidth) * lerp(0.10, 0.22, haze)
  );
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(start: number, end: number, fraction: number): number {
  return start + (end - start) * fraction;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
