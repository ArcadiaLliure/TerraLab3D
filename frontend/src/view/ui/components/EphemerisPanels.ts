import "../styles/SkyOverview.css";
import { eclipseAvatar, eclipseMetrics } from "./EclipseCardAppearance";
import type { WebSocketBridge } from "../../../bridge/WebSocketBridge";
import type {
  EphemerisChannel, EphemerisQuery, EphemerisQueryResult, EphemerisRow,
} from "../../../contracts/ephemeris_query_contracts";

export const eventActorNames: Record<string, string> = {
  sun: "Sol", moon: "Lluna", mercury: "Mercuri", venus: "Venus", mars: "Mart",
  jupiter: "Júpiter", saturn: "Saturn", uranus: "Urà", neptune: "Neptú", pluto: "Plutó",
};
const kinds: Record<string, string> = {
  minimum: "Mínim angular", conjunction: "Conjunció per proximitat", occultation: "Solapament aparent",
  "solar-transit": "Trànsit davant del Sol", "lunar-occultation": "Ocultació lunar",
  "eclipse-solar": "Eclipsi solar", "eclipse-lunar": "Eclipsi lunar",
  opposition: "Oposició", "elongation-east": "Màxima elongació est", "elongation-west": "Màxima elongació oest",
  "new-moon": "Lluna nova", "first-quarter": "Quart creixent", "full-moon": "Lluna plena",
  "last-quarter": "Quart minvant", perigee: "Perigeu", apogee: "Apogeu",
  total: "total", partial: "parcial", annular: "anular", hybrid: "híbrid", penumbral: "penombral",
};
let serial = 0;
export const uniqueId = (prefix: string) => `terralab-${prefix}-${++serial}`;
const MS_DAY = 86_400_000;

export function button(text: string, action: () => void): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = text;
  el.addEventListener("click", action);
  return el;
}

function dateLabel(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export class EphemerisRequest {
  private id: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly unlink: () => void;
  constructor(private bridge: WebSocketBridge, private channel: EphemerisChannel,
              private receive: (result: EphemerisQueryResult) => void) {
    this.unlink = bridge.addMessageListener({ onEphemerisResult: result => {
      if (result.requestId !== this.id) return;
      this.cleanup();
      receive(result);
    } });
  }
  load(query: EphemerisQuery): void {
    this.cancel();
    const id = this.id = uniqueId("consulta");
    this.bridge.queryEphemeris(id, this.channel, query);
    this.timer = setTimeout(() => {
      this.cancel();
      this.receive({
        type: "ephemeris_query_result", requestId: id, status: "unavailable",
        message: "No hi ha resposta del servidor. Torna-ho a provar.",
      });
    }, 60_000);
  }
  cancel(): void {
    if (this.id) this.bridge.cancelEphemeris(this.id, this.channel);
    this.cleanup();
  }
  dispose(): void { this.cancel(); this.unlink(); }
  private cleanup(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.id = null;
  }
}

/** Només visual: la geometria que s'hi dibuixa arriba del servidor. */
export class EventPreview {
  readonly element = document.createElement("div");
  private readonly image = document.createElement("img");
  private readonly status = document.createElement("div");
  private readonly request: EphemerisRequest;
  private timer: ReturnType<typeof setInterval> | null = null;
  private revision = 0;
  private readonly cache = new Map<string, string[]>();
  private readonly visibility = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.target === this.element && !entry.isIntersecting) && !this.element.hidden) this.close();
  });
  private key = "";
  constructor(bridge: WebSocketBridge) {
    this.element.hidden = true;
    this.image.alt = "Projecció geomètrica dels discos aparents";
    this.image.width = 240;
    this.image.height = 120;
    this.image.hidden = true;
    this.status.role = "status";
    this.element.append(this.status, this.image);
    this.visibility.observe(this.element);
    this.request = new EphemerisRequest(bridge, "preview", result => { void this.present(result); });
  }
  open(event: EphemerisRow, animated: boolean, version: string): void {
    this.close();
    this.element.hidden = false;
    this.key = JSON.stringify([event.utc, event.actors, animated, version, "discos-240-v1"]);
    const cached = this.cache.get(this.key);
    if (cached) { this.show(cached); return; }
    this.status.textContent = "Preparant la previsualització…";
    this.element.scrollIntoView({block: "nearest"});
    const center = Date.parse(event.utc);
    const delta = animated ? 30 * 60_000 : 1000;
    this.request.load({
      mode: "preview", actors: event.actors, animated,
      startUtc: new Date(center - delta).toISOString(), endUtc: new Date(center + delta).toISOString(),
    });
  }
  close(): void {
    ++this.revision;
    this.request.cancel();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.image.hidden = true;
    this.image.removeAttribute("src");
    this.element.hidden = true;
  }
  reset(): void { this.close(); this.cache.clear(); }
  dispose(): void { this.reset(); this.visibility.disconnect(); this.request.dispose(); }
  private async present(result: EphemerisQueryResult): Promise<void> {
    if (result.status !== "ok" || !result.frames?.length) {
      this.status.textContent = result.status === "ok" ? "Sense geometria de previsualització." : result.message;
      return;
    }
    const revision = this.revision;
    try {
      const { renderEphemerisFrames } = await import("../../three/EphemerisPreviewRenderer");
      if (revision !== this.revision) return;
      const images = renderEphemerisFrames(result.frames);
      if (images.reduce((bytes, image) => bytes + image.length * 2, 0) <= 256 * 1024) {
        this.cache.set(this.key, images);
        if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!);
      }
      this.show(images);
    } catch {
      if (revision === this.revision) this.status.textContent = "Previsualització no disponible per a aquest camp o context gràfic.";
    }
  }
  private show(images: string[]): void {
    if (!images[0]) return;
    this.image.src = images[0];
    this.image.hidden = false;
    this.element.scrollIntoView({block: "nearest"});
    this.status.textContent = images.length > 1 ? "Discos aparents · ±30 minuts" : "Discos aparents a l'instant de l'esdeveniment";
    if (images.length > 1) {
      let i = 0;
      // Una sola reproducció: no deixem animacions indefinides al panell.
      this.timer = setInterval(() => {
        if (++i < images.length) this.image.src = images[i]!;
        else if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
      }, 180);
    }
  }
}

export function eventCard(event: EphemerisRow, navigate: () => void, compact = false): HTMLElement {
  const item = document.createElement("article");
  item.className = "sky-event-card";
  item.dataset.eventKind = event.kind;
  const action = button("", navigate);
  action.className = "sky-card-action";
  action.dataset.eventAction = "";
  const icon = document.createElement("span");
  icon.className = "sky-card-avatar sky-event-avatar";
  icon.setAttribute("aria-hidden", "true");
  const appearance = event.eclipseAppearance ? eclipseAvatar(event, uniqueId("eclipsi")) : null;
  if (appearance) icon.append(appearance);
  else icon.innerHTML = event.kind.startsWith("eclipse-")
    ? '<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor"><circle cx="16" cy="16" r="10"/><path d="M22 8a9 9 0 0 0 0 16"/></svg>'
    : '<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor"><circle cx="11" cy="17" r="4"/><circle cx="21" cy="12" r="3"/><path d="M5 24c8 2 17-2 23-10"/></svg>';
  const content = document.createElement("span");
  content.className = "sky-card-body";
  const title = document.createElement("strong");
  const eclipse = event.kind.startsWith("eclipse-");
  const local = eclipse && event.navigationUtc !== undefined;
  const classification = event.localClassification ?? event.classification;
  title.textContent = (kinds[event.kind] ?? event.kind) + (classification ? ` · ${kinds[classification] ?? classification}` : "");
  const time = document.createElement("time");
  const terrainHidden = event.localVisibility === "terrain-occluded-total";
  time.dateTime = (terrainHidden ? event.localUtc : event.navigationUtc) ?? event.globalUtc ?? event.utc;
  time.textContent = dateLabel(time.dateTime) + (local ? " · instant visible"
    : terrainHidden ? " · màxim local" : event.globalUtc ? " · màxim mundial" : "");
  const lastSpan = event.visibleSpans?.at(-1);
  if (local && lastSpan) time.dataset.visibleUntil = lastSpan.endUtc;
  else if (terrainHidden && event.localEndsUtc) time.dataset.visibleUntil = event.localEndsUtc;
  const detail = document.createElement("span");
  const localStatus = event.localVisibility === "not-local" ? "No hi ha eclipsi des d’aquí"
    : terrainHidden ? "No visible des de la ubicació actual · ocult pel relleu"
    : event.totalityTerrainOccluded && event.visibleClassification
      ? `Totalitat no visible des de la ubicació actual · fase ${kinds[event.visibleClassification] ?? event.visibleClassification} visible`
    : local && event.visibleClassification && event.visibleClassification !== classification
      ? `Fase ${kinds[event.visibleClassification] ?? event.visibleClassification} visible`
    : event.localVisibility === "below-horizon" ? "Eclipsi sota l’horitzó local"
    : event.localVisibility === "outside-range" ? "Fora de l’interval local"
    : event.visible === undefined ? (eclipse ? "Visibilitat local no verificada" : null)
    : `${event.visible ? "Visible" : "No visible"} · ${event.visibilityBasis === "terrain-sampled" ? "horitzó del terreny (mostrejat)" : eclipse ? "horitzó geomètric" : "horitzó astronòmic almenys en una direcció"}`;
  detail.textContent = [
    (event.actorNames ?? event.actors.map(id => eventActorNames[id] ?? id)).join(" / "),
    event.daylight == null ? null : event.daylight ? "Diürn (visibilitat geomètrica)" : "Sol sota l’horitzó",
    event.solarContrast === "estimated" ? "Contrast solar estimat"
      : event.solarContrast === "geometry-only" && event.daylight !== true ? "Només geometria (contrast insuficient o no verificat)" : null,
    event.value != null && event.unit ? `${event.value.toLocaleString("ca", { maximumFractionDigits: 3 })} ${event.unit === "deg" ? "°" : "km"}` : null,
    localStatus,
  ].filter(Boolean).join(" · ");
  content.append(title, time, detail);
  const metrics = eclipseMetrics(event);
  if (metrics.length) {
    const summary = document.createElement("span");
    summary.dataset.eclipseMetrics = "";
    summary.textContent = metrics.join(" · ");
    content.append(summary);
  }
  if (!compact && event.globalUtc && (local || terrainHidden || classification !== event.classification)) {
    const global = document.createElement("small");
    global.textContent = `Màxim mundial: ${dateLabel(event.globalUtc)}${event.classification ? ` · ${kinds[event.classification] ?? event.classification}` : ""}`;
    content.append(global);
  }
  if (!compact && !terrainHidden && event.localUtc && event.localUtc !== event.navigationUtc && (local || classification === event.classification)) {
    const maximum = document.createElement("small");
    maximum.textContent = `Màxim geomètric local: ${dateLabel(event.localUtc)}${event.localClassification ? ` · ${kinds[event.localClassification] ?? event.localClassification}` : ""}`;
    content.append(maximum);
  }
  if (eclipse && !local) {
    const staticCard = document.createElement("div");
    staticCard.className = "sky-card-action";
    staticCard.append(icon, content);
    item.append(staticCard);
  } else {
    action.append(icon, content);
    item.append(action);
  }
  if (event.kind === "solar-transit" || (event.kind === "eclipse-solar" && local)) {
    const warning = document.createElement("small");
    warning.textContent = "No miris el Sol sense protecció solar homologada i adequada a l’instrument.";
    item.append(warning);
  }
  if (!compact && event.source) {
    const source = document.createElement("a");
    source.href = event.source;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.textContent = "Predicció NASA / GSFC";
    item.append(source);
  }
  if (!compact && event.contacts?.length) {
    const phases = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Contactes";
    const list = document.createElement("ul");
    for (const phase of event.contacts) {
      const li = document.createElement("li");
      const visibility = phase.visible === true ? " · visible" : phase.visible === false ? " · no visible" :
        phase.visible === null ? " · fora de l’interval" : "";
      li.textContent = `${phase.name} · ${dateLabel(phase.utc)}${visibility}`;
      list.append(li);
    }
    for (const span of event.visibleSpans ?? []) {
      const li = document.createElement("li");
      li.textContent = `Tram visible: ${dateLabel(span.startUtc)} → ${dateLabel(span.endUtc)}`;
      list.append(li);
    }
    phases.append(summary, list); item.append(phases);
  }
  return item;
}

export class BodyEphemerisCard {
  readonly element = document.createElement("details");
  private readonly results = document.createElement("div");
  private readonly status = document.createElement("div");
  private readonly request: EphemerisRequest;
  private readonly unlink: () => void;
  private body: string | null = null;
  private time = "";
  private loaded = false;
  constructor(private bridge: WebSocketBridge) {
    const summary = document.createElement("summary");
    summary.textContent = "Properes fites";
    this.status.role = "status";
    this.results.style.cssText = "display:grid;gap:4px;max-height:180px;overflow:auto";
    this.element.append(summary, this.status, this.results, button("Recalcular", () => this.load()));
    this.element.addEventListener("toggle", () => { if (this.element.open && !this.loaded) this.load(); });
    this.request = new EphemerisRequest(bridge, "inspection", result => {
      if (result.status !== "ok") { this.status.textContent = result.message; return; }
      this.status.textContent = result.rows.length ? "SPICE · geocèntric" : "Cap fita durant els propers 365 dies de simulació.";
      this.results.replaceChildren(...result.rows.map(event => eventCard(event, () => this.bridge.sendSetSimulationTime(event.localUtc ?? event.utc))));
    });
    this.unlink = bridge.addMessageListener({ onSimulationTimeSnapshot: iso => { this.time = iso; } });
    this.setBody(null);
  }
  setBody(id: string | null): void {
    const target = id && id !== "sun" && Object.hasOwn(eventActorNames, id) ? id : null;
    this.element.hidden = target === null;
    if (target === this.body) return;
    this.request.cancel();
    this.body = target;
    this.element.open = false;
    this.loaded = false;
    this.status.textContent = "";
    this.results.replaceChildren();
  }
  dispose(): void { this.unlink(); this.request.dispose(); }
  private load(): void {
    if (!this.body) return;
    const start = Date.parse(this.time);
    if (!Number.isFinite(start)) { this.status.textContent = "Encara no s'ha rebut el rellotge de simulació."; return; }
    this.loaded = true;
    this.results.replaceChildren();
    this.status.textContent = "Calculant…";
    this.request.load({ mode: "body", body: this.body, startUtc: new Date(start).toISOString(), endUtc: new Date(start + 365 * MS_DAY).toISOString() });
  }
}
