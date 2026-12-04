import type { WebSocketBridge } from "../../../bridge/WebSocketBridge";
import type { TonightObjectKind, TonightRecommendation, TonightResult, TonightSector } from "../../../contracts/tonight_contracts";

const TYPES: Readonly<Record<TonightObjectKind, string>> = {
  galaxy: "Galàxia", nebula: "Nebulosa", open_cluster: "Cúmul obert",
  globular_cluster: "Cúmul globular", cluster_nebula: "Cúmul amb nebulosa",
  stellar_association: "Associació estel·lar", other: "Cel profund",
};

const SYMBOLS: Readonly<Record<TonightObjectKind, string>> = {
  galaxy: '<ellipse cx="16" cy="16" rx="13" ry="6" transform="rotate(-30 16 16)"/><path d="M6 22c3-10 15-15 20-12M10 19c4 1 11-2 12-6"/><circle cx="16" cy="16" r="2" fill="currentColor"/>',
  nebula: '<path d="M4 23c-3-7 5-9 5-12s4-7 8-5c3 2 5 5 8 6 6 2 4 9 0 11-5 3-13 6-21 0Z"/><path d="M8 19c5-5 8 4 15-2M16 10v6m-3-3h6" opacity=".8"/>',
  open_cluster: '<path d="M7 6v7m-3-3h6m13 7v8m-4-4h8M14 19v6m-3-3h6M23 6v5m-2.5-2.5h5"/><circle cx="14" cy="14" r="1" fill="currentColor"/>',
  globular_cluster: '<circle cx="16" cy="16" r="12" opacity=".5"/><g fill="currentColor" stroke="none"><circle cx="16" cy="16" r="3"/><circle cx="11" cy="12" r="1.5"/><circle cx="20" cy="11" r="1.2"/><circle cx="21" cy="19" r="1.4"/><circle cx="11" cy="20" r="1.4"/><circle cx="17" cy="24" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="24" cy="15" r="1"/></g>',
  cluster_nebula: '<path d="M4 20c0-5 4-5 5-8 2-7 10-7 13-3s8 3 6 9c-1 6-10 9-16 8-5 0-8-2-8-6Z"/><path d="M13 11v9m-4-4.5h8m5 3v5m-2.5-2.5h5"/>',
  stellar_association: '<path d="M5 22l6-12 8 9 8-12" opacity=".55"/><g fill="currentColor"><circle cx="5" cy="22" r="1.4"/><circle cx="11" cy="10" r="1.8"/><circle cx="19" cy="19" r="1.7"/><circle cx="27" cy="7" r="1.3"/></g>',
  other: '<path d="M16 4l3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"/><circle cx="16" cy="16" r="2" fill="currentColor"/>',
};

const PALETTE: Readonly<Record<TonightObjectKind, string>> = {
  galaxy: "#b9a5ff", nebula: "#f6a0cf", open_cluster: "#8edecf", globular_cluster: "#efcb8a",
  cluster_nebula: "#f5a78f", stellar_association: "#9adaff", other: "#b4c4ed",
};

const SECTORS: ReadonlyArray<readonly [TonightSector, string]> = [
  ["all", "Totes les direccions"], ["N", "Nord (337,5°–22,5°)"], ["NE", "Nord-est (22,5°–67,5°)"],
  ["E", "Est (67,5°–112,5°)"], ["SE", "Sud-est (112,5°–157,5°)"], ["S", "Sud (157,5°–202,5°)"],
  ["SO", "Sud-oest (202,5°–247,5°)"], ["O", "Oest (247,5°–292,5°)"], ["NO", "Nord-oest (292,5°–337,5°)"],
];

const clock = new Intl.DateTimeFormat("ca", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const date = new Intl.DateTimeFormat("ca", { day: "numeric", month: "short", timeZone: "UTC" });
const number = new Intl.NumberFormat("ca", { maximumFractionDigits: 1 });
const actionStyle = "padding:4px 8px;border:1px solid var(--color-border);border-radius:var(--border-radius-md);background:var(--color-surface-raised);color:var(--color-text-bright);cursor:pointer";

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, text = "", style = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.style.cssText = style;
  return node;
}

export function tonightAvatarMarkup(kind: TonightObjectKind): string {
  const symbol = Object.hasOwn(SYMBOLS, kind) ? kind : "other";
  return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" style="color:${PALETTE[symbol]}">${SYMBOLS[symbol]}</svg>`;
}

const directoryPageSize = 48;
const listStyle = "display:grid;gap:8px;list-style:none;padding:0;margin:6px 0";
const cardStyle = actionStyle + ";width:100%;display:grid;grid-template-columns:38px minmax(0,1fr);gap:8px;padding:8px;text-align:left;background:var(--color-surface-raised)";

function catalogLabel(id: string): string {
  return id.replace(/^(NGC|IC)(?=[0-9])/i, "$1 ");
}

function normalizeQuery(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("ca").trim();
}

function searchText(target: TonightRecommendation): string {
  return normalizeQuery([target.name, target.id, catalogLabel(target.id), ...(target.aliases ?? [])].join("\n"));
}

interface TonightPanelOptions {
  onCenter(result: TonightRecommendation): void;
  onMore?: () => void;
  onManageCatalog?: () => void;
  useTerrain(): boolean;
}

export class TonightPanel {
  readonly element = element("details", "", "padding:8px 10px;border:1px solid var(--color-border);border-radius:8px;background:var(--color-surface-raised)");
  readonly directoryElement = element("section", "", "min-width:0");
  private readonly status = element("p", "", "margin:8px 0;font-size:11px");
  private readonly directoryStatus = element("p", "", "margin:8px 0;font-size:11px");
  private readonly cards = element("ol", "", listStyle);
  private readonly directoryCards = element("ol", "", listStyle + ";grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))");
  private readonly direction = element("select", "", actionStyle);
  private readonly search = element("input", "", actionStyle + ";min-width:0;flex:1");
  private readonly loadMore = element("button", "Mostra’n més", actionStyle);
  private readonly matchCount = element("p", "", "font-size:11px");
  private readonly unsubscribe: () => void;
  private readonly unsubscribeState: () => void;
  private activeRequest: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private serial = 0;
  private directoryOpen = false;
  private indexed: readonly { target: TonightRecommendation; text: string }[] = [];
  private matches: readonly TonightRecommendation[] = [];
  private rendered = 0;

  constructor(private readonly bridge: WebSocketBridge, private readonly options: TonightPanelOptions) {
    this.element.dataset.panel = "tonight";
    this.directoryElement.dataset.tonightDirectory = "";
    for (const live of [this.status, this.directoryStatus, this.matchCount]) live.setAttribute("role", "status");

    const title = element("summary", "El millor d’aquesta nit", "cursor:pointer;font-weight:600;color:var(--color-text-bright)");
    const more = element("button", "Més…", actionStyle);
    more.type = "button";
    more.setAttribute("aria-label", "Més objectes d’aquesta nit");
    more.onclick = () => this.options.onMore?.();
    this.element.append(title, this.status, this.cards, more);

    const tools = element("div", "", "display:flex;flex-wrap:wrap;gap:8px;align-items:end");
    const directionLabel = element("label", "", "display:grid;gap:4px");
    directionLabel.append("Orientació", this.direction);
    for (const [value, name] of SECTORS) {
      const option = element("option", name);
      option.value = value;
      this.direction.append(option);
    }
    const searchLabel = element("label", "", "display:grid;gap:4px;flex:2;min-width:min(100%,12em)");
    this.search.type = "search";
    this.search.placeholder = "Ex.: NGC 3231, M57, Ring Nebula";
    this.search.autocomplete = "off";
    searchLabel.append("Cerca per nom o identificador", this.search);
    const refresh = element("button", "Actualitza", actionStyle);
    refresh.type = "button";
    refresh.onclick = () => this.request();
    tools.append(searchLabel, directionLabel, refresh);
    this.loadMore.type = "button";
    this.loadMore.hidden = true;
    this.loadMore.onclick = () => this.appendPage();
    this.directoryElement.append(tools, this.directoryStatus, this.matchCount, this.directoryCards, this.loadMore);
    this.search.oninput = () => this.filterDirectory();
    this.direction.onchange = () => this.request();
    this.element.addEventListener("toggle", () => {
      if (this.element.open) {
        if (!this.activeRequest && !this.directoryOpen) this.request();
      } else if (!this.directoryOpen) {
        this.cancel();
      }
    });
    this.unsubscribe = bridge.addMessageListener({ onTonightResult: result => this.receive(result) });
    this.unsubscribeState = bridge.addStateListener({ onBridgeStateChanged: state => {
      if (state !== "connected") {
        this.cancel();
        if (this.element.open || this.directoryOpen) this.setStatus("Connexió no disponible.");
      } else if (this.element.open || this.directoryOpen) {
        this.request();
      }
    } });
  }

  showDirectory(): void {
    this.directoryOpen = true;
    this.filterDirectory();
    if (!this.activeRequest && !this.indexed.length) this.request();
  }

  hideDirectory(): void {
    this.directoryOpen = false;
    this.directoryCards.replaceChildren();
    if (!this.element.open) this.cancel();
  }

  private setStatus(message: string): void {
    this.status.textContent = message;
    this.directoryStatus.textContent = message;
  }

  private cancel(notify = true): void {
    if (this.activeRequest && notify) this.bridge.cancelTonight();
    this.activeRequest = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private request(): void {
    if (!this.element.open && !this.directoryOpen) return;
    this.cancel();
    this.cards.replaceChildren();
    this.indexed = [];
    this.filterDirectory();
    if (this.bridge.state !== "connected") {
      this.setStatus("Connexió no disponible.");
      return;
    }
    const requestId = `nit-${Date.now()}-${++this.serial}`;
    this.activeRequest = requestId;
    this.setStatus("Calculant què es veu aquesta nit…");
    this.bridge.requestTonight(requestId, this.direction.value as TonightSector, this.options.useTerrain());
    this.timer = setTimeout(() => {
      if (this.activeRequest !== requestId) return;
      this.cancel();
      this.setStatus("El càlcul ha trigat massa. Pots tornar a actualitzar.");
    }, 60_000);
  }

  private receive(result: TonightResult): void {
    if (result.requestId !== this.activeRequest) return;
    this.cancel(false);
    this.cards.replaceChildren();
    if (result.status === "catalog_missing") {
      this.setStatus("Cal instal·lar el catàleg OpenNGC per veure les recomanacions.");
      if (this.options.onManageCatalog) {
        for (const status of [this.status, this.directoryStatus]) {
          const button = element("button", "Obre el catàleg", actionStyle);
          button.type = "button";
          button.onclick = this.options.onManageCatalog;
          status.append(" ", button);
        }
      }
      return;
    }
    if (result.status === "no_night") {
      this.setStatus("No hi ha nit astronòmica en l’interval consultat.");
      return;
    }
    if (result.status !== "ok") {
      this.setStatus("No s’han pogut obtenir les recomanacions.");
      return;
    }
    const site = result.observer;
    const siteLabel = site ? `${site.latitudeDeg.toFixed(2)}°, ${site.longitudeDeg.toFixed(2)}° · ${number.format(site.elevationM)} m` : "";
    const night = result.nightStartUtc ? date.format(new Date(result.nightStartUtc)) : "";
    if (!result.objects.length) {
      const notice = result.hasInsufficientData
        ? "No hi ha prou dades de visibilitat per confirmar objectes en aquest sector."
        : "Cap objecte té una franja visible de deu minuts en aquest sector.";
      this.setStatus([notice, siteLabel].filter(Boolean).join(" "));
      return;
    }
    this.setStatus([night, siteLabel, "horaris UTC", result.hasInsufficientData ? "dades parcials" : ""].filter(Boolean).join(" · "));
    this.indexed = result.objects.map(target => ({ target, text: searchText(target) }));
    this.cards.append(...result.objects.slice(0, 5).map(target => this.card(target)));
    this.filterDirectory();
  }

  private filterDirectory(): void {
    this.directoryCards.replaceChildren();
    this.rendered = 0;
    this.loadMore.hidden = true;
    this.matchCount.textContent = "";
    if (!this.directoryOpen || !this.indexed.length) return;
    const query = normalizeQuery(this.search.value);
    this.matches = this.indexed
      .filter(row => row.text.includes(query))
      .map(row => row.target);
    this.matchCount.textContent = this.matches.length === 0
      ? "No s’ha trobat cap objecte amb aquesta cerca."
      : `${number.format(this.matches.length)} ${this.matches.length === 1 ? "objecte visible" : "objectes visibles"} · ordenats per puntuació`;
    this.appendPage();
  }

  private appendPage(): void {
    const next = this.matches.slice(this.rendered, this.rendered + directoryPageSize);
    this.directoryCards.append(...next.map(target => this.card(target)));
    this.rendered += next.length;
    this.loadMore.hidden = this.rendered >= this.matches.length;
  }

  private card(target: TonightRecommendation): HTMLLIElement {
    const row = element("li");
    const action = element("button", "", cardStyle);
    action.type = "button";
    action.dataset.tonightCard = target.id;
    action.setAttribute("aria-label", `Centra la vista a ${target.name}`);
    action.onclick = () => this.options.onCenter(target);
    const type = Object.hasOwn(TYPES, target.kind) ? TYPES[target.kind] : TYPES.other;
    const avatar = element("span", "", "align-self:start;display:grid;place-items:center;min-height:36px;border-radius:6px;background:#11192b");
    avatar.dataset.tonightAvatar = target.kind;
    avatar.innerHTML = tonightAvatarMarkup(target.kind);
    const body = element("span", "", "display:grid;min-width:0;gap:4px");
    const display = target.name === target.id ? catalogLabel(target.id) : target.name;
    const name = element("strong", display, "color:var(--color-text-bright);overflow-wrap:anywhere");
    const magnitude = target.magnitudeV == null ? "" : ` · mag V ${number.format(target.magnitudeV)}`;
    const size = target.majorAxisArcmin == null ? "" : ` · ${number.format(target.majorAxisArcmin)}′`;
    const identifier = display === catalogLabel(target.id) ? "" : `${catalogLabel(target.id)} · `;
    const facts = element("span", `${identifier}${type}${magnitude}${size}`, "font-size:10px");
    const hours = element("span", `${clock.format(new Date(target.startUtc))}–${clock.format(new Date(target.endUtc))} UTC · millor a ${clock.format(new Date(target.peakUtc))} · ${number.format(target.peakAltitudeDeg)}°`, "font-size:11px");
    const horizon = element("span", target.horizon === "real" ? "Horitzó del terreny" : "Horitzó astronòmic", "font-size:10px");
    body.append(name, facts, hours, horizon);
    action.append(avatar, body);
    row.append(action);
    return row;
  }

  dispose(): void {
    this.cancel();
    this.unsubscribe();
    this.unsubscribeState();
    this.element.remove();
    this.directoryElement.remove();
  }
}
