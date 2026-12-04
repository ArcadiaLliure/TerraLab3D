import type { WebSocketBridge } from "../../../bridge/WebSocketBridge";
import type {
  EphemerisChannel, EphemerisFixedActor, EphemerisQuery, EphemerisQueryResult, EphemerisRow,
} from "../../../contracts/ephemeris_query_contracts";

const names: Record<string, string> = {
  sun: "Sol", moon: "Lluna", mercury: "Mercuri", venus: "Venus", mars: "Mart",
  jupiter: "Júpiter", saturn: "Saturn", uranus: "Urà", neptune: "Neptú", pluto: "Plutó",
};
const kinds: Record<string, string> = {
  minimum: "Mínim angular", conjunction: "Conjunció per proximitat", occultation: "Solapament aparent",
  "eclipse-solar": "Eclipsi solar", "eclipse-lunar": "Eclipsi lunar",
  opposition: "Oposició", "elongation-east": "Màxima elongació est", "elongation-west": "Màxima elongació oest",
  "new-moon": "Lluna nova", "first-quarter": "Quart creixent", "full-moon": "Lluna plena",
  "last-quarter": "Quart minvant", perigee: "Perigeu", apogee: "Apogeu",
  total: "total", partial: "parcial", annular: "anular", penumbral: "penombral",
};
let serial = 0;
const uniqueId = (prefix: string) => `terralab-${prefix}-${++serial}`;
const MS_DAY = 86_400_000;

function button(text: string, action: () => void): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = text;
  el.addEventListener("click", action);
  return el;
}

function select(choices: Readonly<Record<string, string>>, value: string): HTMLSelectElement {
  const result = document.createElement("select");
  for (const [id, label] of Object.entries(choices)) result.add(new Option(label, id));
  result.value = value;
  return result;
}

function field(title: string, input: HTMLElement): HTMLLabelElement {
  const el = document.createElement("label");
  el.style.display = "flex";
  el.style.justifyContent = "space-between";
  el.style.gap = "6px";
  el.append(title, input);
  return el;
}

function dateLabel(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

class EphemerisRequest {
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
class Preview {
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

function eventCard(event: EphemerisRow, navigate: (utc: string) => void): HTMLElement {
  const item = document.createElement("article");
  item.style.cssText = "display:grid;gap:4px;padding:6px;border:1px solid var(--color-border);border-radius:4px";
  const title = document.createElement("strong");
  title.textContent = (kinds[event.kind] ?? event.kind) + (event.classification ? ` · ${kinds[event.classification] ?? event.classification}` : "");
  const time = document.createElement("time");
  time.dateTime = event.utc;
  time.textContent = dateLabel(event.utc);
  const detail = document.createElement("span");
  detail.textContent = [
    event.actors.map(id => names[id] ?? id).join(" / "),
    event.value != null && event.unit ? `${event.value.toLocaleString("ca", { maximumFractionDigits: 3 })} ${event.unit === "deg" ? "°" : "km"}` : null,
    event.visible === undefined ? null : `${event.visible ? "Visible" : "No visible"} · ${event.visibilityBasis === "terrain-sampled" ? "horitzó del terreny (mostrejat)" : "horitzó geomètric"}`,
  ].filter(Boolean).join(" · ");
  item.append(title, time, detail, button("Anar a la data", () => navigate(event.utc)));
  if (event.contacts?.length) {
    const phases = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Contactes";
    const list = document.createElement("ul");
    for (const phase of event.contacts) {
      const li = document.createElement("li"); li.textContent = `${phase.name} · ${dateLabel(phase.utc)}`; list.append(li);
    }
    phases.append(summary, list); item.append(phases);
  }
  return item;
}

class EventSearchPanel {
  readonly element = document.createElement("div");
  private readonly start = document.createElement("input");
  private readonly end = document.createElement("input");
  private readonly status = document.createElement("div");
  private readonly results = document.createElement("div");
  private readonly preview: Preview;
  private readonly request: EphemerisRequest;
  private readonly type: HTMLSelectElement;
  private readonly bodyA = select(names, "moon");
  private readonly bodyB = select({ ...names, fixed: "Objecte fix seleccionat" }, "venus");
  private readonly visible = document.createElement("input");
  private readonly more = button("Més resultats", () => {
    if (this.query && this.next != null) {
      this.status.textContent = "Cercant…";
      this.more.disabled = true;
      this.request.load({ ...this.query, offset: this.next });
    }
  });
  private query: EphemerisQuery | null = null;
  private next: number | null = null;
  private selectedFixed: EphemerisFixedActor | undefined;
  private readonly fixedLabel = document.createElement("div");
  private lastObserver = "";

  constructor(private readonly mode: "pair" | "eclipse", private bridge: WebSocketBridge,
              private centerActor: (body: string) => void) {
    this.request = new EphemerisRequest(bridge, "search", result => this.present(result));
    this.preview = new Preview(bridge);
    this.start.type = this.end.type = "date";
    this.start.required = this.end.required = true;
    this.status.role = "status";
    this.results.style.cssText = "display:grid;gap:4px;max-height:300px;overflow:auto";
    this.more.hidden = true;
    this.type = mode === "pair" ? select({
      all: "Tots", minimum: "Mínims angulars", conjunction: "Conjuncions", occultation: "Solapaments",
    }, "all") : select({ all: "Solars i lunars", solar: "Solars", lunar: "Lunars" }, "all");
    const form = document.createElement("form");
    form.style.cssText = "display:grid;gap:5px";
    const presets = document.createElement("div");
    for (const days of mode === "pair" ? [7, 30, 90] : [30, 90, 365]) {
      presets.append(button(`${days} dies`, () => {
        this.preset(this.start.value ? Date.parse(this.start.value) : Date.now(), days);
        this.invalidate();
      }));
    }
    form.append(presets, field("Des de (UTC)", this.start), field("Fins a (inclòs, UTC)", this.end), field("Tipus", this.type));
    if (mode === "pair") {
      form.append(field("Primer cos", this.bodyA), field("Segon actor", this.bodyB), this.fixedLabel);
    } else {
      this.visible.type = "checkbox"; this.visible.checked = true;
      const notice = document.createElement("small");
      notice.textContent = "Solars: només els que tenen geometria d'eclipsi en aquest lloc, no un catàleg mundial.";
      form.append(field("Només visibles des d'aquí", this.visible), notice);
    }
    const submit = document.createElement("button");
    submit.type = "submit"; submit.textContent = "Cercar";
    form.append(submit);
    form.addEventListener("submit", event => { event.preventDefault(); this.load(); });
    form.addEventListener("change", () => this.invalidate());
    this.element.append(form, this.status, this.results, this.more, this.preview.element);
  }

  show(iso: string): void {
    this.element.hidden = false;
    if (!this.start.value) {
      const date = Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : Date.now();
      this.preset(Date.parse(new Date(date).toISOString().slice(0, 10)), 30);
    }
  }
  hide(): void {
    this.element.hidden = true;
    this.pause();
  }
  pause(): void {
    this.preview.close();
    this.request.cancel();
    this.more.disabled = false;
    if (this.status.textContent === "Cercant…") this.status.textContent = "Cerca aturada.";
  }
  dispose(): void { this.preview.dispose(); this.request.dispose(); }
  observerChanged(key: string): void {
    if (key === this.lastObserver) return;
    if (this.query) this.invalidate("Lloc d'observació canviat. Torna a cercar.");
    this.lastObserver = key;
    this.preview.reset();
  }
  setFixed(fixed: EphemerisFixedActor): void {
    this.selectedFixed = fixed;
    this.fixedLabel.textContent = `Objecte fix: ${fixed.id}`;
    if (this.bodyB.value === "fixed") this.invalidate();
  }

  private preset(date: number, days: number): void {
    this.start.value = new Date(date).toISOString().slice(0, 10);
    this.end.value = new Date(date + (days - 1) * MS_DAY).toISOString().slice(0, 10);
  }
  private invalidate(message = ""): void {
    this.request.cancel();
    this.preview.close();
    this.query = null;
    this.next = null;
    this.results.replaceChildren();
    this.more.hidden = true;
    this.status.textContent = message;
  }
  private load(): void {
    this.invalidate();
    const start = Date.parse(this.start.value), end = Date.parse(this.end.value) + MS_DAY;
    const max = this.mode === "pair" ? 93 : 366;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > max * MS_DAY) {
      this.status.textContent = `Tria entre 1 i ${max} dies.`;
      return;
    }
    const interval = { startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString() };
    let query: EphemerisQuery;
    if (this.mode === "pair") {
      const fixed = this.bodyB.value === "fixed" ? this.selectedFixed : undefined;
      if (this.bodyA.value === this.bodyB.value || (this.bodyB.value === "fixed" && !this.selectedFixed)) {
        this.status.textContent = "Tria dos actors diferents. Per usar un objecte fix, selecciona'l primer a Objectes.";
        return;
      }
      query = {
        ...interval, mode: "pair", kind: this.type.value, bodyA: this.bodyA.value,
        ...(fixed ? { fixed } : { bodyB: this.bodyB.value }),
      };
    } else {
      query = { ...interval, mode: "eclipse", kind: this.type.value, visibleOnly: this.visible.checked };
    }
    this.status.textContent = "Cercant…";
    this.query = query;
    this.request.load(query);
  }
  private present(result: EphemerisQueryResult): void {
    this.more.disabled = false;
    if (result.status !== "ok") { this.status.textContent = result.message; return; }
    this.next = result.nextOffset ?? null;
    this.more.hidden = this.next === null;
    this.status.textContent = result.rows.length ? `Font: SPICE · ${result.kernelGeneration}` : "Cap esdeveniment en aquest interval.";
    for (const event of result.rows) {
      const item = eventCard(event, utc => this.bridge.sendSetSimulationTime(utc));
      if (event.actors[0] && Object.hasOwn(names, event.actors[0])) {
        const actor = event.actors[0];
        item.append(button("Centrar el primer cos", () => this.centerActor(actor)));
      }
      if (event.kind !== "eclipse-lunar" && event.actors.every(id => Object.hasOwn(names, id))) {
        const inline = document.createElement("div");
        item.append(
          button("Previsualitzar", () => { inline.append(this.preview.element); this.preview.open(event, false, result.kernelGeneration); }),
          button("Reproduir", () => { inline.append(this.preview.element); this.preview.open(event, true, result.kernelGeneration); }),
          inline,
        );
      }
      this.results.append(item);
    }
  }
}

export class AstronomicalSearchTabs {
  readonly element = document.createElement("div");
  private readonly ephemerides: EventSearchPanel;
  private readonly eclipses: EventSearchPanel;
  private readonly unlink: () => void;
  private time = "";
  constructor(bridge: WebSocketBridge, objects: HTMLElement, centerActor: (body: string) => void) {
    this.ephemerides = new EventSearchPanel("pair", bridge, centerActor);
    this.eclipses = new EventSearchPanel("eclipse", bridge, centerActor);
    const nav = document.createElement("div");
    nav.role = "tablist";
    nav.setAttribute("aria-label", "Cercador astronòmic");
    nav.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px";
    const panels = [objects, this.ephemerides.element, this.eclipses.element];
    const tabs = ["Objectes", "Efemèrides", "Eclipsis"].map((label, index) => {
      const tab = button(label, () => activate(index));
      const panel = panels[index]!;
      tab.id = uniqueId("pestanya"); panel.id = uniqueId("panell");
      tab.role = "tab"; panel.role = "tabpanel";
      tab.setAttribute("aria-controls", panel.id); panel.setAttribute("aria-labelledby", tab.id);
      nav.append(tab);
      return tab;
    });
    let selected = 0;
    const activate = (index: number) => {
      selected = index;
      for (const [i, tab] of tabs.entries()) {
        tab.setAttribute("aria-selected", String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      }
      objects.hidden = index !== 0;
      objects.inert = index !== 0;
      this.ephemerides.element.inert = index !== 1;
      this.eclipses.element.inert = index !== 2;
      if (index === 1) this.ephemerides.show(this.time); else this.ephemerides.hide();
      if (index === 2) this.eclipses.show(this.time); else this.eclipses.hide();
    };
    nav.addEventListener("keydown", event => {
      const i = { ArrowRight: (selected + 1) % 3, ArrowLeft: (selected + 2) % 3, Home: 0, End: 2 }[event.key];
      if (i !== undefined) { event.preventDefault(); activate(i); tabs[i]!.focus(); }
    });
    this.element.append(nav, ...panels);
    activate(0);
    const updateObserver = (lat: number, lon: number, elevation?: number | null) => {
      const key = [lat, lon, elevation].join(":");
      this.ephemerides.observerChanged(key);
      this.eclipses.observerChanged(key);
    };
    this.unlink = bridge.addMessageListener({
      onSimulationTimeSnapshot: iso => { this.time = iso; },
      onObserverLocationChanged: (lat, lon, _, __, effectiveHeight) => updateObserver(lat, lon, effectiveHeight),
      onNavigationCoordinatesChanged: updateObserver,
    });
  }
  setFixed(fixed: EphemerisFixedActor): void { this.ephemerides.setFixed(fixed); }
  pause(): void { this.ephemerides.pause(); this.eclipses.pause(); }
  dispose(): void { this.unlink(); this.ephemerides.dispose(); this.eclipses.dispose(); }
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
      this.results.replaceChildren(...result.rows.map(event => eventCard(event, utc => this.bridge.sendSetSimulationTime(utc))));
    });
    this.unlink = bridge.addMessageListener({ onSimulationTimeSnapshot: iso => { this.time = iso; } });
    this.setBody(null);
  }
  setBody(id: string | null): void {
    const target = id && id !== "sun" && Object.hasOwn(names, id) ? id : null;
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
