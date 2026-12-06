/** Matriu fotomètrica reproduïble: backend de producció + selector estel·lar de producció. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const python = process.env.TERRALAB_PYTHON || "python3";
const source = String.raw`
import json
from itertools import product
from terralab3d.domain.atmosphere.lunar_extinction import lunar_optical_depth_rgb
from terralab3d.domain.sky_background.lunar_sky_brightness import estimate_lunar_sky
from terralab3d.domain.sky_background.solar_direction import sun_direction_enu as enu
from terralab3d.domain.light_pollution.calculations import bortle_to_zenith_magnitude_limit

items=[]
for h, bortle, angle, turbidity in product((2,5,10,20,45,80), (1,4,8), (0,90,150), (2.5,6.0)):
    # Krisciunas–Schaefer eq. 9, sense pic d'oposició ni canvi de distància.
    mag=-12.73+.026*angle+4e-9*angle**4
    k=.25
    items.append(dict(altitude=h, bortle=bortle, phaseAngle=angle, magnitude=mag, turbidity=turbidity,
                      depth=lunar_optical_depth_rgb(k,turbidity), zenith=bortle_to_zenith_magnitude_limit(bortle),
                      lunar=estimate_lunar_sky(enu(h,0),mag,k,1,turbidity).to_dict()))
print(json.dumps(items))
`;
const fixtures = JSON.parse(execFileSync(python, ["-c", source], {
  env: {...process.env, PYTHONPATH: root + "backend/src"}, maxBuffer: 2 * 1024 * 1024,
}));
const {outputFiles} = await build({bundle:true, write:false, platform:"node", format:"esm", stdin:{
  resolveDir:fileURLToPath(new URL(".", import.meta.url)),
  contents:`
    export * from '../domain/lunarSkyVisual';
    export * from '../domain/lunarDiscAtmosphere';
    export * from '../domain/lunarDiscPhotometry';
    export * from '../domain/naturalNightDisplay';
    export * from '../view/three/picking/StarVisibilityEvaluator';
  `,
}});
const model = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const rad = Math.PI / 180;
const rows = [];
for (const x of fixtures) {
  const zenith = model.lunarBackgroundZenithReference({lightPollutionEnabled:true,
    lightPollutionSource:"manual_bortle", sqmZenith:null, visibility:{zenithMagnitudeLimit:x.zenith}});
  const lunar = model.lunarSkyVisualState(x.lunar, 1, zenith);
  const transmission = model.lunarDiscTransmission(x.depth, x.altitude);
  assert(transmission[0] > transmission[1] && transmission[1] > transmission[2]);
  const k = model.eyeAtmosphericExtinction({atmosphereEnabled:true, lunarOpticalDepthRGB:x.depth, visibility:{extinctionCoefficient:.25}});
  const discV = model.lunarDiscMeanLuminance(x.magnitude, .25) * transmission[1];
  const directions = [[x.altitude,5], [x.altitude,90], [x.altitude,180], [90,0]];
  for (const enabled of [false,true]) {
    const penalties = [];
    for (const [h,az] of directions) {
      const up = Math.sin(h*rad), east = Math.cos(h*rad)*Math.sin(az*rad), north = Math.cos(h*rad)*Math.cos(az*rad);
      const separation = Math.acos(Math.min(1, Math.max(-1, up*x.lunar.directionENU[1]+north*x.lunar.directionENU[2])))/rad;
      const background = model.moonlessRelativeBrightness(up, k, zenith);
      const contribution = enabled ? model.lunarRelativeBrightness(lunar, east, up, north) : 0;
      const settings = {zenithMagnitudeLimit:x.zenith, extinctionCoefficient:k, twilightSuppression:0, fadeWidthMag:.75,
        lunarContrast:enabled ? lunar : null};
      const direction = {x:east,y:up,z:-north};
      const evaluation = model.StarVisibilityEvaluator.evaluate(-6,h,settings,true,direction);
      const penalty = enabled ? model.lunarContrastPenalty(lunar,east,up,north,k):0;
      assert(Number.isFinite(evaluation.effectiveLimit) && penalty >= 0);
      assert(Math.abs(evaluation.effectiveLimit - (x.zenith - k*(model.lunarDiscAirMass(h)-1) - penalty)) < 1e-10);
      penalties.push(penalty);
      rows.push([x.altitude,x.bortle,x.phaseAngle,x.turbidity,+enabled,h,az,separation, ...transmission,
        discV, background*model.REFERENCE_SKY_CDM2, contribution*model.REFERENCE_SKY_CDM2,evaluation.effectiveLimit,penalty]);
    }
    if (enabled) assert(penalties[0] > penalties[1] && penalties[0] > penalties[2], JSON.stringify({x,penalties}));
    else assert(penalties.every(v => v === 0));
  }
}
assert.equal(rows.length, 864);
const headers = ["altura_lluna_deg","bortle","fase_angle_deg","terbolesa","activar_claror","altura_vista_deg","azimut_vista_deg",
  "separacio_deg","T_r","T_V","T_b","disc_V_cd_m2","fons_sense_lluna_V_cd_m2","dispersio_lunar_V_cd_m2","magnitud_limit","perdua_mag"];
if (process.env.TERRALAB_LUNAR_MATRIX_CSV) await writeFile(process.env.TERRALAB_LUNAR_MATRIX_CSV,
  [headers.join(","), ...rows.map(row => row.map(n => Number(n.toPrecision(8))).join(","))].join("\n")+"\n");
if (process.env.TERRALAB_LUNAR_MATRIX_FIXTURES) await writeFile(process.env.TERRALAB_LUNAR_MATRIX_FIXTURES, JSON.stringify(fixtures));
console.log("216 configuracions × 4 direccions. Contrast local i extinció independent verificats.");
