import "../styles/SkyDiscovery.css";
import type { WebSocketBridge } from "../../../bridge/WebSocketBridge";
import type { EphemerisQuery, EphemerisQueryResult, EphemerisRow } from "../../../contracts/ephemeris_query_contracts";
import { EphemerisRequest, EventPreview, button, eventActorNames, eventCard, uniqueId } from "./EphemerisPanels";

export type SkyDirectoryTab = "tonight" | "discover" | "eclipse";
type EventMode = Exclude<SkyDirectoryTab, "tonight">;

const DAYS: Readonly<Record<EventMode, number>> = { discover: 730, eclipse: 1826 };
const LABELS: Readonly<Record<SkyDirectoryTab, string>> = {
  tonight: "El millor d’aquesta nit",
  discover: "Efemèrides",
  eclipse: "Eclipsis",
};
const DAY_MS = 86_400_000;
const PAGE_SIZE = 16;
const OVERVIEW_COUNT = 5;
const DISCOVERY_BUFFER = 8;
const FILTER_DELAY_MS = 300;
const VISIBILITY_DELAY_MS = 450;
const SOLAR_DAYS = 7305;

export function discoveryInterval(mode: EventMode, instant: number) {
  return {
    startUtc: new Date(instant).toISOString(),
    endUtc: new Date(instant + DAYS[mode] * DAY_MS).toISOString(),
  };
}

function statusLine(): HTMLParagraphElement {
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  return status;
}

function sectionNote(result: Extract<EphemerisQueryResult, { status: "ok" }>): string {
  return [
    result.catalogAvailable === false ? "OpenNGC no està instal·lat: només es mostren parelles de cossos mòbils." : "",
    result.terrainCoverage === "partial" ? "No es mostren fenòmens en direccions sense dades de relleu." : "",
    result.stellarCatalogAvailable === false ? "Sense el catàleg SIMBAD: no es calculen ocultacions d’estrelles." : "",
    result.unavailableActors?.length ? "Sense dades d’algun cos durant l’interval." : "",
  ].filter(Boolean).join(" ");
}

class EventOverview {
  readonly element = document.createElement("details");
  private readonly status = statusLine();
  private readonly rows = document.createElement("div");
  private readonly request: EphemerisRequest;
  private anchor: number | null = null;
  private loaded = false;
  private discoveryInstant = 0;
  private discoveryRows: readonly { event: EphemerisRow; endsAt: number }[] | null = null;
  private discoveryHasMore = false;
  private discoveryFailed = false;
  private discoveryNote = "";
  private discoveryLastRender = -Infinity;
  private discoveryNextExpiry = -Infinity;

  constructor(private readonly mode: EventMode, bridge: WebSocketBridge, more: () => void,
      private readonly navigate: (event: EphemerisRow) => void, refresh: () => void) {
    this.element.className = "sky-overview";
    this.element.dataset.panel = mode === "discover" ? "ephemerides" : "eclipses";
    const title = document.createElement("summary");
    title.textContent = mode === "discover" ? "Properes efemèrides" : "Propers eclipsis";
    const open = button("Més…", more);
    open.setAttribute("aria-label", `Més: ${LABELS[mode]}`);
    open.className = "sky-overview-more";
    this.rows.className = "sky-event-list";
    this.element.append(title, this.status, this.rows, open);
    if (mode === "eclipse") {
      this.element.addEventListener("toggle", () => {
        if (this.element.open) refresh();
        else this.pause();
      });
    }
    this.request = new EphemerisRequest(bridge, mode === "discover" ? "overview-events" : "overview-eclipses", r => this.present(r));
  }

  update(instant: number): void {
    if (this.mode === "discover") {
      this.updateDiscovery(instant);
      return;
    }
    if (!this.element.open) return;
    // Conserva una única consulta mentre el temps simulat avança amb normalitat.
    if (this.anchor !== null && Math.abs(instant - this.anchor) < 60 * 60_000) {
      // Si passa un esdeveniment mentre el rellotge avança, torna a omplir les cinc places.
      const first = this.rows.querySelector("time");
      if (!first || Date.parse(first.dataset.visibleUntil ?? first.dateTime) >= instant) return;
    }
    this.anchor = instant;
    this.loaded = false;
    this.rows.replaceChildren();
    this.status.textContent = "Calculant els propers esdeveniments…";
    const interval = { ...discoveryInterval(this.mode, instant), limit: OVERVIEW_COUNT };
    this.request.load({ ...interval, mode: "eclipse", kind: "all", visibleOnly: true, includeTerrainHiddenTotal: true });
  }

  private updateDiscovery(instant: number): void {
    this.discoveryInstant = instant;
    const day = Math.floor(instant / DAY_MS) * DAY_MS;
    if (this.anchor === null || instant < this.anchor
        || (this.discoveryFailed && day > Math.floor(this.anchor / DAY_MS) * DAY_MS)
        || instant >= this.anchor + DAYS.discover * DAY_MS) {
      this.loadDiscovery(day);
      return;
    }
    if (this.discoveryRows === null || (instant >= this.discoveryLastRender && instant <= this.discoveryNextExpiry)) return;
    const count = this.renderDiscovery(instant);
    if (count < OVERVIEW_COUNT && this.discoveryHasMore && instant > this.anchor) this.loadDiscovery(instant);
  }

  private loadDiscovery(start: number): void {
    this.anchor = start;
    this.discoveryRows = null;
    this.discoveryHasMore = false;
    this.discoveryFailed = false;
    this.discoveryLastRender = -Infinity;
    this.discoveryNextExpiry = -Infinity;
    this.status.textContent = "Calculant els propers esdeveniments…";
    const interval = { ...discoveryInterval("discover", start), limit: DISCOVERY_BUFFER };
    this.request.load({ ...interval, mode: "discover", kind: "all", notableOnly: true });
  }

  private renderDiscovery(instant: number): number {
    const rows = (this.discoveryRows ?? []).filter(row => row.endsAt >= instant).slice(0, OVERVIEW_COUNT);
    this.discoveryLastRender = instant;
    this.discoveryNextExpiry = rows.length ? Math.min(...rows.map(row => row.endsAt)) : Infinity;
    this.rows.replaceChildren(...rows.map(({ event }) => eventCard(event, () => this.navigate(event), true)));
    this.status.textContent = rows.length ? this.discoveryNote
      : ["Cap esdeveniment en aquest interval.", this.discoveryNote].filter(Boolean).join(" ");
    return rows.length;
  }

  pause(): void {
    this.request.cancel();
    if (!this.loaded) this.anchor = null;
  }
  invalidate(): void {
    this.pause(); this.anchor = null;
    if (this.mode === "discover") {
      this.discoveryRows = null;
      this.rows.replaceChildren();
    }
  }
  dispose(): void { this.request.dispose(); }

  private present(result: EphemerisQueryResult): void {
    if (result.status !== "ok") {
      this.status.textContent = result.message;
      this.discoveryFailed = this.mode === "discover";
      return;
    }
    this.loaded = true;
    const note = sectionNote(result);
    if (this.mode === "discover") {
      this.discoveryRows = result.rows.map(event => ({
        event, endsAt: Date.parse(event.visibleSpans?.at(-1)?.endUtc ?? event.utc),
      }));
      this.discoveryHasMore = result.nextOffset != null;
      this.discoveryNote = note;
      const count = this.renderDiscovery(this.discoveryInstant);
      if (count < OVERVIEW_COUNT && this.discoveryHasMore && this.anchor !== null && this.discoveryInstant > this.anchor) {
        this.loadDiscovery(this.discoveryInstant);
      }
      return;
    }
    this.status.textContent = result.rows.length ? note : ["Cap esdeveniment en aquest interval.", note].filter(Boolean).join(" ");
    this.rows.replaceChildren(...result.rows.slice(0, OVERVIEW_COUNT).map(event =>
      eventCard(event, () => this.navigate(event), true)));
  }
}

function select<T extends string>(choices: readonly (readonly [T, string])[]): HTMLSelectElement {
  const control = document.createElement("select");
  for (const [value, label] of choices) control.add(new Option(label, value));
  return control;
}

function field(title: string, input: HTMLElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.append(title, input);
  return label;
}

class EventDirectoryPage {
  readonly element = document.createElement("section");
  private readonly start = document.createElement("input");
  private readonly end = document.createElement("input");
  private readonly actor = document.createElement("input");
  private readonly visible = document.createElement("input");
  private readonly includeDaytimeLunar = document.createElement("input");
  private readonly classification = select([
    ["all", "Totes"], ["total", "Total"], ["partial", "Parcial"], ["annular", "Anular"],
    ["hybrid", "Híbrid"], ["penumbral", "Penombral"],
  ]);
  private readonly status = statusLine();
  private readonly rows = document.createElement("div");
  private readonly type: HTMLSelectElement;
  private readonly request: EphemerisRequest;
  private readonly preview: EventPreview;
  private query: EphemerisQuery | null = null;
  private next: number | null = null;
  private readonly more = button("Carrega més resultats", () => {
    if (!this.query || this.next === null) return;
    this.more.disabled = true;
    this.request.load({ ...this.query, offset: this.next });
  });
  private initialized = false;
  private customized = false;
  private filterTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly mode: EventMode, bridge: WebSocketBridge,
      private readonly navigate: (event: EphemerisRow) => void) {
    this.element.className = "sky-event-advanced";
    this.request = new EphemerisRequest(bridge, "search", r => this.present(r));
    this.preview = new EventPreview(bridge);
    this.start.type = this.end.type = "date";
    this.start.required = this.end.required = true;
    this.rows.className = "sky-event-list";
    this.more.hidden = true;
    this.type = mode === "discover"
      ? select([["all", "Tots"], ["conjunction", "Aproximacions destacades"], ["minimum", "Altres mínims"], ["occultation", "Solapaments aparents"], ["solar-transit", "Trànsits davant del Sol"], ["lunar-occultation", "Ocultacions lunars"]])
      : select([["all", "Solars i lunars"], ["solar", "Solars"], ["lunar", "Lunars"]]);

    const form = document.createElement("form");
    this.actor.type = "search";
    this.actor.maxLength = 100;
    this.actor.placeholder = "Lluna, Venus, M42…";
    this.visible.type = this.includeDaytimeLunar.type = "checkbox";
    this.visible.checked = mode === "eclipse";
    this.includeDaytimeLunar.name = "includeDaytimeLunarOccultations";
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "Cerca";
    form.append(field("Des de (UTC)", this.start), field("Fins a (inclòs, UTC)", this.end), field("Tipus", this.type));
    if (mode === "discover") form.append(
      field("Objecte o cos", this.actor), field("Inclou ocultacions lunars sense contrast verificat", this.includeDaytimeLunar),
    );
    else form.append(field("Classificació", this.classification), field("Vista local", this.visible));
    this.type.addEventListener("change", () => {
      if (this.mode !== "discover" || !this.start.value) return;
      const start = Date.parse(this.start.value);
      if (!Number.isFinite(start)) return;
      const range = this.type.value === "solar-transit" ? SOLAR_DAYS : DAYS.discover;
      if (this.type.value === "solar-transit" || Date.parse(this.end.value) - start >= DAYS.discover * DAY_MS) {
        this.end.value = new Date(start + (range - 1) * DAY_MS).toISOString().slice(0, 10);
      }
    });
    if (mode === "discover") {
      const changed = () => this.scheduleFilter();
      form.addEventListener("input", changed);
      form.addEventListener("change", changed);
    } else {
      form.append(submit);
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      this.clearFilterTimer();
      this.customized = true;
      this.load();
    });

    const hint = document.createElement("p");
    hint.textContent = mode === "discover"
      ? "Fins a dos anys (vint per a trànsits solars). Els resultats s’actualitzen en canviar els filtres. Només es mostren fenòmens visibles des d’aquí. Els trànsits solars s’hi inclouen de dia. Les aproximacions i les ocultacions lunars també es filtren pel contrast estimat amb la llum solar. Si es mostra relleu, només es recomanen fenòmens amb perfil verificat en aquella direcció."
      : "Fins a cinc anys de simulació. La vista local inclou els eclipsis visibles i les totalitats tapades pel relleu. Desmarca «Vista local» per consultar el catàleg mundial.";
    this.element.append(hint, form, this.status, this.rows, this.more);
  }

  show(instant: number): void {
    this.element.hidden = false;
    if (!this.initialized) {
      this.initialized = true;
      if (!this.customized) {
        const start = Date.parse(new Date(instant).toISOString().slice(0, 10));
        this.start.value = new Date(start).toISOString().slice(0, 10);
        this.end.value = new Date(start + (DAYS[this.mode] - 1) * DAY_MS).toISOString().slice(0, 10);
      }
      this.load(this.customized ? undefined : instant);
    }
  }

  suspend(): void {
    if (this.filterTimer !== null) this.initialized = false;
    this.clearFilterTimer();
    this.element.hidden = true;
    this.request.cancel();
    this.preview.close();
    if (this.status.textContent === "Cercant…") this.initialized = false;
    this.more.disabled = false;
  }

  invalidateForTime(): void {
    if (!this.customized) this.invalidate();
  }

  invalidate(): void {
    this.clearFilterTimer();
    this.request.cancel();
    this.preview.reset();
    this.initialized = false;
    this.rows.replaceChildren();
    this.more.hidden = true;
  }

  dispose(): void {
    this.clearFilterTimer();
    this.request.dispose();
    this.preview.dispose();
  }

  private clearFilterTimer(): void {
    if (this.filterTimer !== null) clearTimeout(this.filterTimer);
    this.filterTimer = null;
  }

  private scheduleFilter(): void {
    this.customized = true;
    this.clearFilterTimer();
    this.request.cancel();
    this.more.disabled = true;
    this.filterTimer = setTimeout(() => {
      this.filterTimer = null;
      if (!this.element.hidden) this.load();
    }, FILTER_DELAY_MS);
  }

  private load(defaultStart?: number): void {
    this.preview.close();
    this.rows.replaceChildren();
    this.more.hidden = true;
    this.query = null;
    this.next = null;
    this.request.cancel();
    const midnight = Date.parse(this.start.value);
    const start = defaultStart ?? midnight;
    const end = Date.parse(this.end.value) + DAY_MS;
    const days = this.mode === "discover" && this.type.value === "solar-transit" ? SOLAR_DAYS : DAYS[this.mode];
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - midnight > days * DAY_MS) {
      this.status.textContent = `Tria una finestra positiva de fins a ${days} dies.`;
      return;
    }
    const interval = {
      startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString(), limit: PAGE_SIZE,
    };
    this.query = this.mode === "discover"
      ? { ...interval, mode: "discover", kind: this.type.value, actor: this.actor.value.trim(),
          includeDaytimeLunarOccultations: this.includeDaytimeLunar.checked }
      : { ...interval, mode: "eclipse", kind: this.type.value, visibleOnly: this.visible.checked,
          includeTerrainHiddenTotal: this.visible.checked, classification: this.classification.value };
    this.status.textContent = "Cercant…";
    this.request.load(this.query);
  }

  private present(result: EphemerisQueryResult): void {
    this.more.disabled = false;
    if (result.status !== "ok") { this.status.textContent = result.message; return; }
    this.next = result.nextOffset ?? null;
    this.more.hidden = this.next === null;
    const catalogNote = sectionNote(result);
    this.status.textContent = result.rows.length ? catalogNote : ["Cap resultat en aquest interval.", catalogNote].filter(Boolean).join(" ");
    for (const event of result.rows) {
      const item = eventCard(event, () => this.navigate(event));
      if (!event.kind.startsWith("eclipse-") || event.navigationUtc) {
        if (!event.navigationBody && event.kind !== "eclipse-lunar" && event.actors.every(id => Object.hasOwn(eventActorNames, id))) {
          const actions = document.createElement("div");
          const inline = document.createElement("div");
          actions.className = "sky-event-actions";
          actions.append(
            button("Previsualitza", () => {
              inline.append(this.preview.element);
              this.preview.open(event, false, result.kernelGeneration);
            }),
            button("Reprodueix", () => {
              inline.append(this.preview.element);
              this.preview.open(event, true, result.kernelGeneration);
            }),
          );
          item.append(actions, inline);
        }
      }
      this.rows.append(item);
    }
  }
}

interface TonightDirectory {
  readonly element: HTMLElement;
  show?: () => void;
  hide?: () => void;
}

/** Una sola finestra nativa, amb focus modal i retorn al botó que l'ha oberta. */
export class SkyDiscovery {
  readonly overviews = document.createElement("div");
  readonly dialog = document.createElement("dialog");
  private readonly overview: Record<EventMode, EventOverview>;
  private readonly pages: Record<EventMode, EventDirectoryPage>;
  private readonly tabs: Record<SkyDirectoryTab, HTMLButtonElement>;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeState: () => void;
  private active = false;
  private timelineScrubbing = false;
  private selected: SkyDirectoryTab = "tonight";
  private opener: HTMLElement | null = null;
  private currentUtc: number | null = null;
  private observerKey = "";
  private horizonKey = "";
  private hasTerrainTiles = false;
  private visibilityTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly bridge: WebSocketBridge, private readonly tonight: TonightDirectory,
      goToEvent: (utc: string, bodyId: string | null, event?: EphemerisRow) => void) {
    this.overviews.className = "sky-discovery";
    this.dialog.className = "sky-directory";
    this.dialog.dataset.skyDirectory = "";
    const header = document.createElement("header");
    const heading = document.createElement("div");
    const eyebrow = document.createElement("small");
    eyebrow.textContent = "TERRALAB · CEL";
    const title = document.createElement("h2");
    title.id = uniqueId("descoberta");
    title.textContent = "Explora el cel";
    heading.append(eyebrow, title);
    const close = button("Tanca ✕", () => this.close());
    header.append(heading, close);
    this.dialog.setAttribute("aria-labelledby", title.id);
    const nav = document.createElement("nav");
    nav.role = "tablist";
    nav.setAttribute("aria-label", "Àmbits d’exploració");
    const navigate = (event: EphemerisRow) => {
      const body = event.kind === "eclipse-solar" ? "sun" : event.kind === "eclipse-lunar" ? "moon"
        : event.actors.find(id => Object.hasOwn(eventActorNames, id)) ?? null;
      if (event.kind.startsWith("eclipse-") && !event.navigationUtc) return;
      goToEvent(event.navigationUtc ?? event.localUtc ?? event.utc, event.navigationBody ?? body, event);
      this.close();
    };
    this.pages = {
      discover: new EventDirectoryPage("discover", bridge, navigate),
      eclipse: new EventDirectoryPage("eclipse", bridge, navigate),
    };
    this.overview = {
      discover: new EventOverview("discover", bridge, () => this.open("discover"), navigate, () => this.refresh()),
      eclipse: new EventOverview("eclipse", bridge, () => this.open("eclipse"), navigate, () => this.refresh()),
    };
    this.overviews.append(this.overview.discover.element, this.overview.eclipse.element);
    const panels = { tonight: tonight.element, discover: this.pages.discover.element, eclipse: this.pages.eclipse.element };
    const types: readonly SkyDirectoryTab[] = ["tonight", "discover", "eclipse"];
    const createTab = (name: SkyDirectoryTab) => {
      const tab = button(LABELS[name], () => this.activate(name, true));
      const panel = panels[name];
      tab.role = "tab";
      tab.id = uniqueId("àmbit");
      panel.role = "tabpanel";
      panel.id = uniqueId("panell");
      tab.setAttribute("aria-controls", panel.id);
      panel.setAttribute("aria-labelledby", tab.id);
      nav.append(tab);
      return tab;
    };
    this.tabs = { tonight: createTab("tonight"), discover: createTab("discover"), eclipse: createTab("eclipse") };
    nav.addEventListener("keydown", event => {
      const index = types.indexOf(this.selected);
      const next = { ArrowRight: (index + 1) % 3, ArrowLeft: (index + 2) % 3, Home: 0, End: 2 }[event.key];
      if (next !== undefined) { event.preventDefault(); this.activate(types[next]!, true); }
    });
    this.dialog.append(header, nav, ...Object.values(panels));
    // Chromium consumeix Esc per esborrar els camps de cerca. En aquesta
    // finestra l'acció és sempre tancar-la, també quan s'hi està escrivint.
    this.dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); this.close(); }
    }, { capture: true });
    this.dialog.addEventListener("close", () => {
      // L'esdeveniment arriba a la cua; no aturis una finestra reoberta mentrestant.
      if (this.dialog.open) return;
      this.tonight.hide?.();
      this.pages.discover.suspend();
      this.pages.eclipse.suspend();
      if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
      this.opener = null;
    });
    const invalidateEventVisibility = () => {
      // La ubicació, les tessel·les i el perfil poden arribar en missatges separats.
      // Espera que s'estabilitzin i no engeguis una consulta per cada missatge.
      if (this.visibilityTimer === null) this.overview.discover.invalidate();
      else clearTimeout(this.visibilityTimer);
      this.visibilityTimer = setTimeout(() => {
        this.visibilityTimer = null;
        this.overview.eclipse.invalidate();
        this.pages.discover.invalidate(); this.pages.eclipse.invalidate();
        this.refresh();
        if (this.dialog.open && this.selected !== "tonight") this.activate(this.selected);
      }, VISIBILITY_DELAY_MS);
    };
    const onObserver = (lat: number, lon: number, h?: number | null) => {
      const key = `${lat.toFixed(3)}/${lon.toFixed(3)}/${Math.round(h ?? 0)}`;
      if (this.observerKey === key) return;
      this.observerKey = key;
      invalidateEventVisibility();
    };
    this.unsubscribe = bridge.addMessageListener({
      onSimulationTimeSnapshot: utc => {
        if (this.timelineScrubbing) return;
        const next = Date.parse(utc);
        if (!Number.isFinite(next)) return;
        const prior = this.currentUtc;
        this.currentUtc = next;
        const dayChanged = prior !== null && Math.floor(next / DAY_MS) !== Math.floor(prior / DAY_MS);
        const eclipseJump = prior !== null && Math.abs(next - prior) > 60 * 60_000;
        if (dayChanged) this.pages.discover.invalidateForTime();
        if (eclipseJump) this.pages.eclipse.invalidate();
        if (this.dialog.open && this.selected !== "tonight"
            && (this.selected === "discover" ? dayChanged : eclipseJump)) this.activate(this.selected);
        this.refresh();
      },
      onObserverLocationChanged: (lat, lon, _, __, effectiveHeight) => onObserver(lat, lon, effectiveHeight),
      onNavigationCoordinatesChanged: onObserver,
      onBinaryResourceReady: metadata => {
        if (metadata.role !== "horizon_profile") return;
        const key = `${metadata.observerGeneration}/${metadata.version}/${metadata.quality}`;
        if (key === this.horizonKey) return;
        this.horizonKey = key;
        invalidateEventVisibility();
      },
      onTerrainTileLayout: layout => {
        const hasTiles = layout.keys.length > 0;
        if (hasTiles === this.hasTerrainTiles) return;
        this.hasTerrainTiles = hasTiles;
        invalidateEventVisibility();
      },
    });
    this.unsubscribeState = bridge.addStateListener({ onBridgeStateChanged: state => {
      this.overview.discover.invalidate();
      this.overview.eclipse.invalidate();
      if (state === "connected") this.refresh();
      else {
        if (this.visibilityTimer !== null) clearTimeout(this.visibilityTimer);
        this.visibilityTimer = null;
        this.currentUtc = null;
        this.observerKey = "";
        this.horizonKey = "";
        this.hasTerrainTiles = false;
      }
    } });
  }

  mount(host: HTMLElement): void { host.append(this.dialog); }

  open(tab: SkyDirectoryTab): void {
    if (!this.dialog.open) {
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.dialog.showModal();
    }
    this.activate(tab, true);
  }

  close(): void { if (this.dialog.open) this.dialog.close(); }

  setTimelineScrubbing(active: boolean): void {
    this.timelineScrubbing = active;
    if (active) {
      this.overview.eclipse.pause();
    }
    // En acabar, la propera hora rebuda reaprofita el resum si cobreix la posició final.
  }

  resume(): void { this.active = true; this.refresh(); }
  pause(): void {
    this.active = false;
    this.close();
    this.overview.eclipse.pause();
  }

  dispose(): void {
    this.pause();
    if (this.visibilityTimer !== null) clearTimeout(this.visibilityTimer);
    this.unsubscribe();
    this.unsubscribeState();
    this.overview.discover.dispose(); this.overview.eclipse.dispose();
    this.pages.discover.dispose(); this.pages.eclipse.dispose();
    this.dialog.remove();
  }

  private refresh(): void {
    if (this.timelineScrubbing || this.currentUtc === null || this.bridge.state !== "connected") return;
    if (this.observerKey && this.visibilityTimer === null) this.overview.discover.update(this.currentUtc);
    if (this.active) this.overview.eclipse.update(this.currentUtc);
  }

  private activate(tab: SkyDirectoryTab, focus = false): void {
    this.selected = tab;
    for (const [name, element] of Object.entries(this.tabs)) {
      element.setAttribute("aria-selected", String(tab === name));
      element.tabIndex = tab === name ? 0 : -1;
    }
    this.tonight.element.hidden = tab !== "tonight";
    if (tab === "tonight") this.tonight.show?.(); else this.tonight.hide?.();
    for (const name of ["discover", "eclipse"] as const) {
      if (tab === name) this.pages[name].show(this.currentUtc ?? Date.now());
      else this.pages[name].suspend();
    }
    if (focus) this.tabs[tab].focus({ preventScroll: true });
  }
}
