import type { StarCatalogMode, StarCatalogStatusMessage } from "../../../contracts/bridge_messages";
import type { ResourceManager } from "../../../application/ResourceManager";

const options: readonly { mode: StarCatalogMode; label: string; resource?: string; variant?: string }[] = [
  { mode: "simbad", label: "SIMBAD", resource: "sky.stars.simbad", variant: "johnson-v65" },
  { mode: "gaia", label: "Gaia", resource: "sky.stars.full", variant: "dr3" },
  { mode: "combined", label: "Combinat" },
];
let instance = 0;

/** Combo amb una graella desplegable: cada fila separa la selecció i Baixar. */
export class StarCatalogCombo {
  readonly element = document.createElement("div");
  private readonly trigger = document.createElement("button");
  private readonly popup = document.createElement("div");
  private readonly message = document.createElement("div");
  private readonly rows: { row: HTMLElement; select: HTMLButtonElement; download: HTMLButtonElement | null }[] = [];
  private status: StarCatalogStatusMessage | null = null;
  private readonly unsubscribe: (() => void)[];

  constructor(private readonly manager: ResourceManager, private readonly selectMode: (mode: StarCatalogMode) => void,
              private readonly manageResource?: (resourceId: string) => void) {
    this.element.style.cssText = "position:relative;min-width:0;font-size:10px;";
    const id = `star-catalog-popup-${++instance}`;
    this.trigger.type = "button";
    this.trigger.setAttribute("role", "combobox");
    this.trigger.setAttribute("aria-label", "Catàleg estel·lar");
    this.trigger.setAttribute("aria-haspopup", "grid");
    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.setAttribute("aria-controls", id);
    this.trigger.style.cssText = "width:100%;padding:5px 8px;text-align:left;background:var(--color-surface);border:1px solid var(--color-border);border-radius:3px;color:var(--color-text-bright);font:inherit;cursor:pointer;";
    this.trigger.textContent = "Carregant catàlegs… ▾";
    this.trigger.onclick = () => this.setOpen(this.popup.hidden);
    this.trigger.onkeydown = event => {
      if (event.key === "Escape" && !this.popup.hidden) {
        event.preventDefault(); event.stopPropagation(); this.setOpen(false); return;
      }
      if (["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault(); this.setOpen(true);
        const index = options.findIndex(option => option.mode === this.status?.catalogMode);
        this.rows[Math.max(0,index)]?.select.focus();
      }
    };
    this.popup.id = id;
    this.popup.hidden = true;
    this.popup.setAttribute("role", "grid");
    this.popup.setAttribute("aria-label", "Catàlegs i descàrregues");
    this.popup.style.cssText = "position:absolute;left:0;right:0;top:100%;z-index:100;padding:4px;background:var(--color-surface-raised);border:1px solid var(--color-border);border-radius:4px;box-shadow:0 6px 16px #0008;";
    for (const [index, option] of options.entries()) {
      const row = document.createElement("div");
      row.setAttribute("role", "row"); row.dataset.catalog = option.mode;
      row.style.cssText = "display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;padding:3px;";
      const choiceCell = document.createElement("div"); choiceCell.setAttribute("role", "gridcell");
      const select = document.createElement("button"); select.type = "button";
      select.textContent = option.label;
      select.style.cssText = "width:100%;padding:4px;text-align:left;background:transparent;color:var(--color-text-bright);border:0;font:inherit;cursor:pointer;";
      select.onclick = () => {
        if (select.getAttribute("aria-disabled") === "true") return;
        this.selectMode(option.mode); this.setOpen(false); this.trigger.focus();
      };
      choiceCell.appendChild(select); row.appendChild(choiceCell);
      let download: HTMLButtonElement | null = null;
      if (option.resource) {
        const actionCell = document.createElement("div"); actionCell.setAttribute("role", "gridcell");
        download = document.createElement("button"); download.type = "button";
        download.textContent = "Baixar";
        download.setAttribute("aria-label", `Baixar ${option.label}`);
        download.style.cssText = "padding:2px 6px;font-size:9px;border-radius:3px;border:1px solid var(--color-border);background:var(--color-surface);color:var(--color-gold);cursor:pointer;";
        download.onclick = event => {
          event.stopPropagation();
          this.setOpen(false);
          if (this.manageResource) this.manageResource(option.resource!);
          else this.manager.startDownload(option.resource!, option.variant!);
        };
        actionCell.appendChild(download); row.appendChild(actionCell);
      }
      row.onkeydown = event => {
        const directions = ["ArrowDown","ArrowUp","ArrowLeft","ArrowRight","Home","End"];
        if (event.key === "Escape") {
          event.preventDefault(); event.stopPropagation(); this.setOpen(false); this.trigger.focus(); return;
        }
        if (!directions.includes(event.key)) return;
        event.preventDefault();
        if (event.key === "ArrowRight") download?.focus();
        else if (event.key === "ArrowLeft") select.focus();
        else this.rows[event.key === "Home" ? 0 : event.key === "End" ? 2 : (index+(event.key === "ArrowDown" ? 1 : 2))%3]?.select.focus();
      };
      this.rows.push({row,select,download}); this.popup.appendChild(row);
    }
    this.message.setAttribute("role","status");
    this.message.style.cssText = "font-size:9px;color:var(--color-gold);";
    this.element.append(this.trigger,this.popup,this.message);
    this.unsubscribe = [manager.subscribeCatalog(() => this.render()),manager.subscribeJobs(() => this.render())];
    document.addEventListener("pointerdown", this.onOutside);
    this.element.addEventListener("focusout", this.onFocusOut);
    this.render();
  }

  update(status: StarCatalogStatusMessage): void { this.status = status; this.render(); }

  private render(): void {
    const available = this.status?.availableCatalogs ?? {simbad:false,gaia:false};
    const selected = options.find(option => option.mode === this.status?.catalogMode);
    this.trigger.textContent = `${selected?.label ?? "Sense catàleg"} ▾`;
    this.message.textContent = this.status?.selectionError ?? "";
    for (const [index, option] of options.entries()) {
      const controls = this.rows[index]!;
      const ready = option.mode === "combined" ? available.simbad && available.gaia : available[option.mode];
      controls.select.setAttribute("aria-disabled", String(!ready));
      controls.select.style.opacity = ready ? "1" : "0.5";
      controls.select.title = ready ? `Selecciona ${option.label}` : "Baixeu el catàleg per seleccionar-lo";
      controls.row.setAttribute("aria-selected",String(option.mode === this.status?.catalogMode));
      controls.row.style.background = option.mode === this.status?.catalogMode ? "var(--color-surface)" : "transparent";
      if (controls.download && option.resource) {
        const state = this.manager.getEffectiveInstallState(option.resource);
        const working = ["QUEUED","DOWNLOADING","VERIFYING","PROCESSING"].includes(state.status);
        controls.download.disabled = working;
        controls.download.textContent = "Baixar";
        controls.download.title = ready ? "Gestiona o amplia la biblioteca local" : working ? "Descàrrega en curs" : state.status === "PAUSED" ? "Reprèn la descàrrega" : `Baixa ${option.label}`;
        controls.download.style.opacity = working ? "0.5" : "1";
      }
    }
  }

  private setOpen(open: boolean): void {
    this.popup.hidden = !open; this.trigger.setAttribute("aria-expanded",String(open));
  }
  private readonly onOutside = (event: PointerEvent): void => { if (!this.element.contains(event.target as Node)) this.setOpen(false); };
  private readonly onFocusOut = (event: FocusEvent): void => { if (!this.element.contains(event.relatedTarget as Node | null)) this.setOpen(false); };
  dispose(): void {
    this.unsubscribe.forEach(unsubscribe => unsubscribe());
    document.removeEventListener("pointerdown",this.onOutside);
    this.element.removeEventListener("focusout",this.onFocusOut);
    this.element.remove();
  }
}
