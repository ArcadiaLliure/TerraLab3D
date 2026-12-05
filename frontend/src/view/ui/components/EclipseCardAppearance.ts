import type { EphemerisRow } from "../../../contracts/ephemeris_query_contracts";

const SVG_NS = "http://www.w3.org/2000/svg";
const CENTER = 24;
const DISC = 12;
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K, attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function coronaTint(altitudeDeg: number): string {
  // Paleta il·lustrativa: taronja a l'horitzó, daurada a 10° i blanca a 30°.
  const [a, b, weight] = altitudeDeg < 10
    ? [[255, 155, 72], [255, 218, 150], clamp(altitudeDeg / 10, 0, 1)]
    : [[255, 218, 150], [255, 255, 255], clamp((altitudeDeg - 10) / 20, 0, 1)];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * weight)).join(", ")})`;
}

function totalSolar(svg: SVGSVGElement, id: string, radius: number, altitude: number): void {
  const tint = coronaTint(altitude);
  const limb = clamp(DISC * radius, DISC, 14);
  const glowId = `${id}-corona`;
  const glow = svgElement("radialGradient", { id: glowId, gradientUnits: "userSpaceOnUse",
    cx: CENTER, cy: CENTER, r: 23 });
  for (const [offset, opacity] of [[limb / 23, 0.96], [0.71, 0.35], [0.86, 0.12], [1, 0]] as const) {
    glow.append(svgElement("stop", { offset, "stop-color": tint, "stop-opacity": opacity }));
  }
  const defs = svgElement("defs", {});
  defs.append(glow);
  svg.append(defs);
  const corona = svgElement("g", { "data-eclipse-corona": "", "data-corona-tint": tint });
  corona.append(svgElement("circle", { cx: CENTER, cy: CENTER, r: 23, fill: `url(#${glowId})` }));
  for (let i = 0; i < 36; i++) {
    const angle = 2 * Math.PI * i / 36;
    const length = 17 + 5.5 * (0.5 + 0.5 * Math.cos(2 * angle - 0.7)) * (0.65 + 0.35 * Math.sin(i * 2.4));
    const x = (r: number) => CENTER + r * Math.cos(angle);
    const y = (r: number) => CENTER + r * Math.sin(angle);
    corona.append(svgElement("path", {
      d: `M${x(limb)} ${y(limb)} Q${x(17)} ${y(17) + 1} ${x(length)} ${y(length)}`,
      fill: "none", stroke: tint, "stroke-width": 0.4,
      "stroke-opacity": 0.13 + (i % 5) * 0.037,
    }));
  }
  svg.append(corona, svgElement("circle", { cx: CENTER, cy: CENTER, r: limb, fill: "#010206" }));
}

/** Representació del màxim geomètric, no una fotografia ni la previsió de visibilitat. */
export function eclipseAvatar(event: EphemerisRow, id: string): SVGSVGElement | null {
  const data = event.eclipseAppearance;
  if (!data || ![data.occluderRadiusRatio, data.centerOffsetRatio, data.positionAngleDeg].every(Number.isFinite)
      || data.occluderRadiusRatio <= 0) return null;
  const type = event.localClassification;
  const solar = event.kind === "eclipse-solar";
  const svg = svgElement("svg", { viewBox: "0 0 48 48", width: 38, height: 38, "data-eclipse-avatar": type ?? "" });
  if (solar && type === "total" && data.sunAltitudeDeg !== undefined && Number.isFinite(data.sunAltitudeDeg)) {
    totalSolar(svg, id, data.occluderRadiusRatio, data.sunAltitudeDeg);
    return svg;
  }
  // Nord celeste amunt, est a l'esquerra. Escala: un radi del disc de fons.
  const angle = data.positionAngleDeg * Math.PI / 180;
  const separation = DISC * data.centerOffsetRatio;
  const shadow = {
    cx: CENTER - separation * Math.sin(angle), cy: CENTER - separation * Math.cos(angle),
    r: DISC * data.occluderRadiusRatio,
  };
  const disc = { cx: CENTER, cy: CENTER, r: DISC };
  const defs = svgElement("defs", {});
  svg.append(defs);
  if (solar) {
    const mask = svgElement("mask", { id: `${id}-limbe`, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: 48, height: 48 });
    mask.append(svgElement("circle", { ...disc, fill: "white" }), svgElement("circle", { ...shadow, fill: "black" }));
    defs.append(mask);
    svg.append(svgElement("circle", { ...disc, fill: "#0a101d" }),
      svgElement("circle", { ...disc, fill: "#fff2bc", mask: `url(#${id}-limbe)` }));
  } else {
    const clip = svgElement("clipPath", { id: `${id}-limbe` });
    clip.append(svgElement("circle", disc));
    defs.append(clip);
    svg.append(svgElement("circle", { ...disc, fill: "#dde2ed" }), svgElement("circle", {
      ...shadow, fill: type === "penumbral" ? "#564850" : "#7c3028",
      "fill-opacity": type === "penumbral" ? 0.55 : 1, "clip-path": `url(#${id}-limbe)`,
    }));
  }
  return svg;
}

function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : "", s || (!h && !m) ? `${s} s` : ""].filter(Boolean).join(" ");
}

export function eclipseMetrics(event: EphemerisRow): string[] {
  const metrics = [];
  if (event.eclipseDurationSeconds !== undefined) metrics.push(`Durada: ${duration(event.eclipseDurationSeconds)}`);
  if (event.eclipseTotalitySeconds !== undefined) metrics.push(`Totalitat: ${duration(event.eclipseTotalitySeconds)}`);
  if (event.eclipseObscuration !== undefined) {
    const total = event.localClassification === "total";
    const value = 100 * event.eclipseObscuration;
    const percent = total ? "100" : value >= 99.995 ? ">99,99" : value > 0 && value < 0.005 ? "<0,01"
      : value.toLocaleString("ca", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const label = event.kind === "eclipse-solar" ? "Disc cobert" :
      event.localClassification === "penumbral" ? "Disc en penombra" : "Disc en ombra";
    metrics.push(`${label}: ${percent} %`);
  }
  return metrics;
}
