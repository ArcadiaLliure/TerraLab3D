import { DEFAULT_LUNAR_SKY_ENABLED } from "../../../domain/lunarSkyVisual";
import { SkyDiscovery } from "../components/SkyDiscovery";
import { TonightPanel } from "../components/TonightPanel";
import type { SkyEnvironmentSnapshot } from "../../../contracts/sky_environment_contracts";
import { lightPollutionStatus } from "../lightPollutionStatus";
import type {
  MoonSurfaceResourceDescriptor,
  SatelliteCatalogManifest,
  SolarSystemSnapshot,
  SolarSystemLayer,
} from "../../../contracts/solar_system_contracts";
import type {
  AstronomicalSearchResultPayload,
  StarTrailsSnapshotMessage,
  StarCatalogStatusMessage,
} from "../../../contracts/bridge_messages";
import type { EphemerisRow } from "../../../contracts/ephemeris_query_contracts";
import type { WebSocketBridge } from "../../../bridge/WebSocketBridge";

export interface SkyPageOptions {
  useTerrainForTonight?: () => boolean;
  onManageResource?: (resourceId: string) => void;
  onStarLayerToggled?: (visible: boolean) => void;
  onLunarSkyToggled?: (enabled: boolean) => void;
  onAtmosphereToggled?: (enabled: boolean) => void;
  onLightPollutionToggled?: (enabled: boolean) => void;
  onLightPollutionModeChanged?: (mode: "bortle" | "magnitude" | "automatic") => void;
  onDiagnosticModeChanged?: (mode: number) => void;
  onRequestInstrumentation?: () => void;
  onBortleClassChanged?: (bClass: number) => void;
  onMagnitudeLimitChanged?: (mag: number) => void;
  onPureColorsToggled?: (pure: boolean) => void;
  onSolarSystemVisibilityChanged?: (
    part: SolarSystemLayer,
    visible: boolean,
  ) => void;
  onMoonSurfaceToggled?: (enabled: boolean) => void;
  onSatelliteSystemsChanged?: (systems: readonly string[]) => void;
  onSatelliteLodChanged?: (mode: "auto" | "faithful" | "diagnostic") => void;
  onSatelliteLabelsToggled?: (enabled: boolean) => void;
  onShadowQualityChanged?: (quality: "off" | "low" | "medium" | "high") => void;
  onMilkyWayToggled?: (visible: boolean) => void | Promise<void>;
  onPlanckDustToggled?: (visible: boolean) => void | Promise<void>;
  onNgcToggled?: (visible: boolean) => void;
  onGoToEphemeris?: (utc: string, bodyId: string | null, event?: EphemerisRow) => void;
  onSearchSelected?: (result: AstronomicalSearchResultPayload) => void;
  onTrajectoryConfigurationChanged?: (configuration: TrajectoryConfiguration) => void;
  onTrajectoryPresentationChanged?: (
    showTerrainOccluded: boolean,
    showBelowHorizon: boolean,
  ) => void;
}

import { ResourceBackedLayerRow } from "../components/ResourceBackedLayerRow";
import { StarCatalogCombo } from "../components/StarCatalogCombo";
import { SearchWidget } from "../components/SearchWidget";
import { StarTrailsPanel } from "../components/StarTrailsPanel";
import {
  TrajectoryVisibilityPanel,
  type TrajectoryConfiguration,
} from "../components/TrajectoryVisibilityPanel";
import type { ApparentTrajectoryMetadata } from "../../../contracts/astronomical_event_contracts";
import type { TrajectoryCoverage } from "../../three/ApparentTrajectoryRenderer";
import type { ResourceManager } from "../../../application/ResourceManager";

export class SkyPage {
  private element: HTMLDivElement;
  private options: SkyPageOptions;
  private trajectoryPanel!: TrajectoryVisibilityPanel;
  
  // Elements UI que s'actualitzen dinàmicament
  private starSourceLabel!: HTMLSpanElement;
  private starCatalogCombo!: StarCatalogCombo;
  private starCountLabel!: HTMLSpanElement;
  private starsToggleBtn!: HTMLButtonElement;
  private starsVisible = true;
  private readonly photographicHint = document.createElement('p');
  
  private atmoToggleBtn!: HTMLButtonElement;
  private pureColorsToggleBtn!: HTMLButtonElement;
  
  private lpToggleBtn!: HTMLButtonElement;
  private lpModeSelect!: HTMLSelectElement;
  private lpBortleInput!: HTMLInputElement;
  private lpMagInput!: HTMLInputElement;
  private lpBortleValue!: HTMLSpanElement;
  private lpMagValue!: HTMLSpanElement;
  private lpSourceLabel!: HTMLDivElement;
  private bortleContainer!: HTMLDivElement;
  private magContainer!: HTMLDivElement;
  private solarStatusLabel!: HTMLDivElement;
  private moonSurfaceStatusLabel!: HTMLDivElement;
  private satelliteCatalogStatusLabel!: HTMLDivElement;
  private readonly enabledSatelliteSystems = new Set<string>(["mars", "jupiter", "saturn", "uranus", "neptune", "pluto"]);

  private milkyWayRow!: ResourceBackedLayerRow;
  private planckDustRow!: ResourceBackedLayerRow;
  private ngcRow!: ResourceBackedLayerRow;
  private searchWidget!: SearchWidget;
  private readonly discovery: SkyDiscovery;
  private readonly tonightPanel: TonightPanel;
  private starTrailsPanel!: StarTrailsPanel;

  constructor(private bridge: WebSocketBridge, private resourceManager: ResourceManager, options: SkyPageOptions = {}) {
    this.options = options;

    this.element = document.createElement("div");
    this.element.style.cssText = `
      display: flex;
      flex-direction: column;
      gap: 12px;
      color: var(--color-text-dim);
      font-size: var(--font-size-base);
    `;

    const desc = document.createElement("p");
    desc.textContent = "Paràmetres de visualització de la volta celeste, atmosfera i contaminació lumínica.";
    this.element.appendChild(desc);

    this.searchWidget = new SearchWidget(this.bridge, {
      onSelect: (res) => {
        if (this.options.onSearchSelected) {
          this.options.onSearchSelected(res);
        }
      }
    });
    this.element.append(this.searchWidget.getElement());
    this.tonightPanel = new TonightPanel(this.bridge, {
      useTerrain: () => this.options.useTerrainForTonight?.() ?? true,
      onManageCatalog: () => this.options.onManageResource?.("sky.ngc"),
      onMore: () => this.discovery.open("tonight"),
      onCenter: target => {
        this.discovery.close();
        this.options.onSearchSelected?.({
          targetRef: target.id, kind: "deep_sky", displayName: target.name,
          score: target.score, availability: "available",
          coordinateSnapshot: { raDeg: target.raDeg, decDeg: target.decDeg },
        });
      },
    });
    this.discovery = new SkyDiscovery(this.bridge, {
      element: this.tonightPanel.directoryElement,
      show: () => this.tonightPanel.showDirectory(),
      hide: () => this.tonightPanel.hideDirectory(),
    }, (utc, bodyId, event) => this.options.onGoToEphemeris?.(utc, bodyId, event));
    this.element.append(this.tonightPanel.element, this.discovery.overviews);

    this.buildSolarSystemGroup();
    this.buildAtmoGroup();
    this.buildLightPollutionGroup();
    this.buildStarGroup();
  }

  private buildSolarSystemGroup(): void {
    const [group, titleRow] = this.createGroup("Sistema solar");
    const systemToggle = this.createToggleButton("Visible", "Ocult", true, (visible) => {
      this.options.onSolarSystemVisibilityChanged?.("system", visible);
    });
    systemToggle.setAttribute("aria-label", "Sistema solar");
    titleRow.appendChild(systemToggle);
    const labels: ReadonlyArray<["sun" | "moon" | "planets", string]> = [
      ["sun", "Sol"],
      ["moon", "Lluna"],
      ["planets", "Planetes"],
    ];
    for (const [part, label] of labels) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
      const text = document.createElement("span");
      text.textContent = label;
      const visibilityToggle = this.createToggleButton("Visible", "Ocult", true, (visible) => {
        this.options.onSolarSystemVisibilityChanged?.(part, visible);
      });
      visibilityToggle.setAttribute("aria-label", label);
      row.append(text, visibilityToggle);
      group.appendChild(row);
    }
    const surfaceRow = document.createElement("div");
    surfaceRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;padding-left:12px;";
    const surfaceText = document.createElement("span");
    surfaceText.textContent = "Superfície LRO/LOLA";
    surfaceRow.append(surfaceText, this.createToggleButton("Activa", "Inactiva", true, (enabled) => {
      this.options.onMoonSurfaceToggled?.(enabled);
    }));
    group.appendChild(surfaceRow);
    this.moonSurfaceStatusLabel = document.createElement("div");
    this.moonSurfaceStatusLabel.style.cssText = "font-size:9px;color:var(--color-text-muted);padding-left:12px;";
    this.moonSurfaceStatusLabel.textContent = "surface unavailable";
    group.appendChild(this.moonSurfaceStatusLabel);

    const extendedLabels: ReadonlyArray<["rings" | "uranusRings" | "satellites" | "orbits" | "trajectories", string, boolean]> = [
      ["rings", "Anells de Saturn", true],
      ["uranusRings", "Anells d’Urà", true],
      ["satellites", "Satèl·lits naturals", true],
      ["orbits", "Òrbites SPK", false],
      ["trajectories", "Trajectòries aparents", false],
    ];
    for (const [part, label, initial] of extendedLabels) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
      const text = document.createElement("span");
      text.textContent = label;
      const toggle = this.createToggleButton(part === "uranusRings" ? "Permès" : "Visible", "Ocult", initial, (visible) => {
        this.options.onSolarSystemVisibilityChanged?.(part, visible);
      });
      toggle.setAttribute("aria-label", label);
      if (part === "uranusRings") {
        toggle.title = "Mode foto. Només s’aplica si hi ha un perfil calibrat per a la geometria actual.";
      }
      row.append(text, toggle);
      group.appendChild(row);
    }

    const systemsTitle = document.createElement("div");
    systemsTitle.textContent = "Sistemes de satèl·lits";
    systemsTitle.style.cssText = "font-size:10px;color:var(--color-text-bright);margin-top:2px;";
    group.appendChild(systemsTitle);
    const systems = ["mars", "jupiter", "saturn", "uranus", "neptune", "pluto"] as const;
    const systemLabels: Readonly<Record<typeof systems[number], string>> = {
      mars: "Mart", jupiter: "Júpiter", saturn: "Saturn",
      uranus: "Urà", neptune: "Neptú", pluto: "Plutó",
    };
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:9px;";
    for (const system of systems) {
      const label = document.createElement("label");
      label.style.cssText = "display:flex;align-items:center;gap:4px;cursor:pointer;";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = this.enabledSatelliteSystems.has(system);
      input.onchange = () => {
        if (input.checked) this.enabledSatelliteSystems.add(system);
        else this.enabledSatelliteSystems.delete(system);
        this.options.onSatelliteSystemsChanged?.([...this.enabledSatelliteSystems]);
      };
      label.append(input, document.createTextNode(systemLabels[system]));
      grid.appendChild(label);
    }
    group.appendChild(grid);

    const lodRow = document.createElement("div");
    lodRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
    const lodText = document.createElement("span");
    lodText.textContent = "LOD satèl·lits";
    const lodSelect = document.createElement("select");
    lodSelect.style.cssText = "background:var(--color-surface);color:var(--color-text-bright);border:1px solid var(--color-border);border-radius:4px;padding:2px 4px;font-size:10px;";
    for (const [value, label] of [["auto", "Automàtic"], ["faithful", "Fidel"], ["diagnostic", "Diagnòstic"]] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      lodSelect.appendChild(option);
    }
    lodSelect.onchange = () => this.options.onSatelliteLodChanged?.(
      lodSelect.value as "auto" | "faithful" | "diagnostic",
    );
    lodRow.append(lodText, lodSelect);
    group.appendChild(lodRow);

    const labelRow = document.createElement("div");
    labelRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
    const labelText = document.createElement("span");
    labelText.textContent = "Etiquetes de satèl·lits";
    labelRow.append(labelText, this.createToggleButton("Actives", "Inactives", true, (enabled) => {
      this.options.onSatelliteLabelsToggled?.(enabled);
    }));
    group.appendChild(labelRow);

    this.satelliteCatalogStatusLabel = document.createElement("div");
    this.satelliteCatalogStatusLabel.style.cssText = "font-size:9px;color:var(--color-text-muted);line-height:1.4;";
    this.satelliteCatalogStatusLabel.textContent = "Catàleg de satèl·lits: carregant…";
    group.appendChild(this.satelliteCatalogStatusLabel);
    this.solarStatusLabel = document.createElement("div");
    this.solarStatusLabel.style.cssText = "font-size:9px;color:var(--color-text-muted);line-height:1.4;";
    this.solarStatusLabel.textContent = "Efemèride: carregant…";
    group.appendChild(this.solarStatusLabel);
    this.element.appendChild(group);

    setTimeout(() => {
      this.options.onSatelliteSystemsChanged?.([...this.enabledSatelliteSystems]);
    }, 0);
  }

  private createGroup(titleText: string): [HTMLDivElement, HTMLDivElement] {
    const group = document.createElement("div");
    group.style.cssText = `
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: var(--border-radius-md);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    `;

    const titleRow = document.createElement("div");
    titleRow.style.cssText = "display: flex; justify-content: space-between; align-items: center;";
    
    const title = document.createElement("div");
    title.style.cssText = "font-weight: 600; color: var(--color-gold); font-size: 11px;";
    title.textContent = titleText;
    
    titleRow.appendChild(title);
    group.appendChild(titleRow);
    
    return [group, titleRow];
  }

  private createToggleButton(textOn: string, textOff: string, initialState: boolean, onClick: (state: boolean) => void): HTMLButtonElement {
    const btn = document.createElement("button");
    let state = initialState;
    const updateBtn = () => {
      btn.textContent = state ? textOn : textOff;
      btn.style.color = state ? "var(--color-gold)" : "var(--color-text-muted)";
    };
    btn.style.cssText = `
      padding: 2px 8px;
      font-size: 10px;
      border-radius: 4px;
      border: 1px solid var(--color-border);
      background: var(--color-surface);
      cursor: pointer;
    `;
    updateBtn();
    btn.onclick = () => {
      state = !state;
      updateBtn();
      onClick(state);
    };
    return btn;
  }

  private buildAtmoGroup() {
    const [group, titleRow] = this.createGroup("Atmosfera Visual");
    
    this.atmoToggleBtn = this.createToggleButton("Activada", "Desactivada", true, (state) => {
      this.options.onAtmosphereToggled?.(state);
    });
    titleRow.appendChild(this.atmoToggleBtn);

    const pureRow = document.createElement("div");
    pureRow.style.cssText = "display: flex; justify-content: space-between; align-items: center; font-size: 10px;";
    pureRow.innerHTML = "<span>Colors Purs (debug)</span>";
    
    this.pureColorsToggleBtn = this.createToggleButton("On", "Off", false, (state) => {
      this.options.onPureColorsToggled?.(state);
    });
    pureRow.appendChild(this.pureColorsToggleBtn);
    
    group.appendChild(pureRow);

    const moonRow = document.createElement("div");
    moonRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
    const moonText = document.createElement("span");
    moonText.textContent = "Llum lunar del cel";
    moonRow.title = "Prototip de claror atmosfèrica, només a ull nu. Independent del disc lunar.";
    const moonToggle = this.createToggleButton("Activada", "Desactivada", DEFAULT_LUNAR_SKY_ENABLED, (enabled) => {
      this.options.onLunarSkyToggled?.(enabled);
    });
    moonToggle.setAttribute("aria-label", "Llum lunar del cel");
    moonToggle.setAttribute("aria-pressed", String(DEFAULT_LUNAR_SKY_ENABLED));
    moonToggle.addEventListener("click", () => {
      moonToggle.setAttribute("aria-pressed", String(moonToggle.getAttribute("aria-pressed") !== "true"));
    });
    moonRow.append(moonText, moonToggle);
    group.appendChild(moonRow);

    const shadowRow = document.createElement("div");
    shadowRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:10px;";
    const shadowText = document.createElement("span");
    shadowText.textContent = "Ombres locals";
    const shadowSelect = document.createElement("select");
    shadowSelect.style.cssText = "background:var(--color-surface);color:var(--color-text-bright);border:1px solid var(--color-border);border-radius:4px;padding:2px 4px;font-size:10px;";
    for (const [value, label] of [
      ["off", "Off"], ["low", "Baixa"], ["medium", "Mitjana"], ["high", "Alta"],
    ] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      shadowSelect.appendChild(option);
    }
    shadowSelect.value = "medium";
    shadowSelect.onchange = () => this.options.onShadowQualityChanged?.(
      shadowSelect.value as "off" | "low" | "medium" | "high",
    );
    shadowRow.append(shadowText, shadowSelect);
    group.appendChild(shadowRow);
    this.element.appendChild(group);
  }

  private buildLightPollutionGroup() {
    const [group, titleRow] = this.createGroup("Contaminació Lumínica");
    
    this.lpToggleBtn = this.createToggleButton("Activada", "Desactivada", true, (state) => {
      this.options.onLightPollutionToggled?.(state);
    });
    titleRow.appendChild(this.lpToggleBtn);

    // Mode Selector
    const modeRow = document.createElement("div");
    modeRow.style.cssText = "display: flex; justify-content: space-between; align-items: center; font-size: 10px;";
    modeRow.innerHTML = "<span>Mode:</span>";
    
    this.lpModeSelect = document.createElement("select");
    this.lpModeSelect.style.cssText = "background: var(--color-surface); color: var(--color-text-bright); border: 1px solid var(--color-border); border-radius: 4px; padding: 2px 4px; font-size: 10px;";
    
    const modes = [
      { value: "automatic", label: "Automàtic (estimat)" },
      { value: "bortle", label: "Classe Bortle" },
      { value: "magnitude", label: "Magnitud Límit" }
    ];
    modes.forEach(m => {
      const opt = document.createElement("option");
      opt.value = m.value;
      opt.textContent = m.label;
      this.lpModeSelect.appendChild(opt);
    });
    this.lpModeSelect.value = "bortle";
    this.lpModeSelect.onchange = () => {
      this.options.onLightPollutionModeChanged?.(this.lpModeSelect.value as any);
      this.updateConditionalVisibility();
    };
    modeRow.appendChild(this.lpModeSelect);
    group.appendChild(modeRow);

    // Diagnostic Mode Selector
    const diagModeRow = document.createElement("div");
    diagModeRow.style.cssText = "display: flex; justify-content: space-between; align-items: center; font-size: 10px;";
    diagModeRow.innerHTML = "<span>Mode diagnòstic:</span>";
    
    const diagSelect = document.createElement("select");
    diagSelect.style.cssText = "background: var(--color-surface); color: var(--color-text-bright); border: 1px solid var(--color-border); border-radius: 4px; padding: 2px 4px; font-size: 10px;";
    const diagModes = [
      { value: "0", label: "Combinat (Ordinari)" },
      { value: "1", label: "Només Natural" },
      { value: "2", label: "Només Artificial (Skyglow)" }
    ];
    diagModes.forEach(m => {
      const opt = document.createElement("option");
      opt.value = m.value;
      opt.textContent = m.label;
      diagSelect.appendChild(opt);
    });
    diagSelect.value = "0";
    diagSelect.onchange = () => {
      this.options.onDiagnosticModeChanged?.(parseInt(diagSelect.value, 10));
    };
    diagModeRow.appendChild(diagSelect);
    group.appendChild(diagModeRow);

    // Instrumentation Button
    const instrRow = document.createElement("div");
    instrRow.style.cssText = "display: flex; justify-content: center; align-items: center; font-size: 10px; margin-top: 6px;";
    const instrBtn = document.createElement("button");
    instrBtn.textContent = "Registrar Instrumentació Skyglow";
    instrBtn.style.cssText = "background: var(--color-surface); color: var(--color-text-bright); border: 1px solid var(--color-border); border-radius: 4px; padding: 4px 8px; cursor: pointer; font-size: 10px;";
    instrBtn.onmouseenter = () => instrBtn.style.background = "var(--color-primary)";
    instrBtn.onmouseleave = () => instrBtn.style.background = "var(--color-surface)";
    instrBtn.onclick = () => this.options.onRequestInstrumentation?.();
    instrRow.appendChild(instrBtn);
    group.appendChild(instrRow);

    // Bortle Slider
    this.bortleContainer = document.createElement("div");
    this.bortleContainer.style.cssText = "display: flex; flex-direction: column; gap: 4px; font-size: 10px;";
    
    const bortleLabelRow = document.createElement("div");
    bortleLabelRow.style.cssText = "display: flex; justify-content: space-between;";
    bortleLabelRow.innerHTML = "<span>Bortle:</span>";
    this.lpBortleValue = document.createElement("span");
    this.lpBortleValue.style.color = "var(--color-text-bright)";
    this.lpBortleValue.textContent = "4.0";
    bortleLabelRow.appendChild(this.lpBortleValue);
    
    this.lpBortleInput = document.createElement("input");
    this.lpBortleInput.type = "range";
    this.lpBortleInput.min = "1";
    this.lpBortleInput.max = "9";
    this.lpBortleInput.step = "0.1";
    this.lpBortleInput.value = "4.0";
    this.lpBortleInput.oninput = () => {
      const val = Number(this.lpBortleInput.value);
      this.lpBortleValue.textContent = val.toFixed(1);
      this.options.onBortleClassChanged?.(val);
    };
    
    this.bortleContainer.appendChild(bortleLabelRow);
    this.bortleContainer.appendChild(this.lpBortleInput);
    group.appendChild(this.bortleContainer);

    // Magnitude Slider
    this.magContainer = document.createElement("div");
    this.magContainer.style.cssText = "display: flex; flex-direction: column; gap: 4px; font-size: 10px; display: none;";
    
    const magLabelRow = document.createElement("div");
    magLabelRow.style.cssText = "display: flex; justify-content: space-between;";
    magLabelRow.innerHTML = "<span>Mag límit:</span>";
    this.lpMagValue = document.createElement("span");
    this.lpMagValue.style.color = "var(--color-text-bright)";
    this.lpMagValue.textContent = "6.0";
    magLabelRow.appendChild(this.lpMagValue);
    
    this.lpMagInput = document.createElement("input");
    this.lpMagInput.type = "range";
    this.lpMagInput.min = "3.0";
    this.lpMagInput.max = "100";
    this.lpMagInput.step = "0.1";
    this.lpMagInput.value = "6.0";
    this.lpMagInput.oninput = () => {
      const val = Number(this.lpMagInput.value);
      this.lpMagValue.textContent = val.toFixed(1);
      this.options.onMagnitudeLimitChanged?.(val);
    };
    
    this.magContainer.appendChild(magLabelRow);
    this.magContainer.appendChild(this.lpMagInput);
    group.appendChild(this.magContainer);
    
    // Status info for Automatic mode or equivalents
    this.lpSourceLabel = document.createElement("div");
    this.lpSourceLabel.style.cssText = "font-size: 11px; line-height: 1.4; color: var(--color-text-bright); margin-top: 6px;";
    group.appendChild(this.lpSourceLabel);

    this.element.appendChild(group);
  }

  private buildStarGroup() {
    const [group, titleRow] = this.createGroup("Camp estel·lar");

    this.starsToggleBtn = this.createToggleButton("Visible", "Ocult", true, (state) => {
      this.starsVisible = state;
      this.options.onStarLayerToggled?.(state);
    });
    titleRow.appendChild(this.starsToggleBtn);

    const sourceRow = document.createElement("div");
    sourceRow.style.cssText = "font-size:10px;display:flex;flex-direction:column;gap:4px;";
    sourceRow.innerHTML = "<span>Catàleg actiu:</span>";
    this.starCatalogCombo = new StarCatalogCombo(this.resourceManager, mode => this.bridge.setStarCatalogMode(mode), this.options.onManageResource);
    sourceRow.appendChild(this.starCatalogCombo.element);
    this.starSourceLabel = document.createElement("span");
    this.starSourceLabel.style.cssText = "font-weight: 600; color: var(--color-text-bright);";
    this.starSourceLabel.textContent = "Carregant...";
    sourceRow.appendChild(this.starSourceLabel);
    group.appendChild(sourceRow);

    const countRow = document.createElement("div");
    countRow.style.cssText = "font-size: 10px; display: flex; justify-content: space-between;";
    countRow.innerHTML = "<span>Fonts residents:</span>";
    this.starCountLabel = document.createElement("span");
    this.starCountLabel.style.cssText = "font-weight: 600; color: var(--color-text-bright);";
    this.starCountLabel.textContent = "0";
    countRow.appendChild(this.starCountLabel);
    group.appendChild(countRow);

    this.element.appendChild(group);

    // Milky Way Row
    this.milkyWayRow = new ResourceBackedLayerRow(this.resourceManager, {
      label: "Via Làctia",
      resourceId: "sky.milky_way",
      alternativeResourceIds: ['sky.milky_way.diffuse'],
      initialVisible: true,
      onVisibilityChanged: (visible) => this.options.onMilkyWayToggled?.(visible),
    });
    group.appendChild(this.milkyWayRow.getElement());

    this.planckDustRow = new ResourceBackedLayerRow(this.resourceManager, {
      label: "Pols Planck",
      resourceId: "sky.planck_dust",
      initialVisible: false,
      onVisibilityChanged: (visible) => this.options.onPlanckDustToggled?.(visible),
    });
    group.appendChild(this.planckDustRow.getElement());
    this.photographicHint.className='photographic-background-hint';
    this.photographicHint.textContent='En fotografia només s’utilitza el derivat difús ESO, si està instal·lat. Escala relativa, estructura mínima d’1,4°; el panorama NASA i Planck es reserven a la vista visual.';
    this.photographicHint.hidden=true;
    group.appendChild(this.photographicHint);

    this.ngcRow = new ResourceBackedLayerRow(this.resourceManager, {
      label: "Catàleg NGC/IC",
      resourceId: "sky.ngc",
      initialVisible: true,
      onVisibilityChanged: (visible) => this.options.onNgcToggled?.(visible),
    });
    group.appendChild(this.ngcRow.getElement());

    this.trajectoryPanel = new TrajectoryVisibilityPanel({
      onConfigurationChanged: (cfg) => this.options.onTrajectoryConfigurationChanged?.(cfg),
      onPresentationChanged: (occluded, below) => this.options.onTrajectoryPresentationChanged?.(occluded, below),
    });
    this.element.appendChild(this.trajectoryPanel.getElement());

    this.starTrailsPanel = new StarTrailsPanel(this.bridge);
    this.element.appendChild(this.starTrailsPanel.getElement());
  }

  public updateTrajectoryCalculating(displayName: string): void {
    this.trajectoryPanel.updateCalculating(displayName);
  }

  public updateTrajectoryResult(metadata: ApparentTrajectoryMetadata): void {
    this.trajectoryPanel.updateResult(metadata);
  }

  public updateTrajectoryCoverage(coverage: TrajectoryCoverage): void {
    this.trajectoryPanel.updateCoverage(coverage);
  }

  public updateTrajectoryUnavailable(reason: string): void {
    this.trajectoryPanel.updateUnavailable(reason);
  }

  public updateStarTrailsSnapshot(snapshot: StarTrailsSnapshotMessage): void {
    this.starTrailsPanel.updateSnapshot(snapshot);
  }

  private updateConditionalVisibility() {
    const mode = this.lpModeSelect.value;
    this.bortleContainer.style.display = (mode === "bortle") ? "flex" : "none";
    this.magContainer.style.display = (mode === "magnitude") ? "flex" : "none";
  }

  public updateSkyEnvironment(snapshot: SkyEnvironmentSnapshot): void {
    // Si l'usuari no ha interactuat, actualitzem els controls
    if (this.lpModeSelect.value !== snapshot.lightPollutionMode) {
      this.lpModeSelect.value = snapshot.lightPollutionMode;
      this.updateConditionalVisibility();
    }
    
    this.lpSourceLabel.textContent = lightPollutionStatus(snapshot, true);
  }

  public presentObservationMode(mode:string):void {
    this.photographicHint.hidden=mode!=='camera';
  }

  public updateSolarSystem(snapshot: SolarSystemSnapshot): void {
    const moon = snapshot.moon;
    const source = snapshot.source;
    const moonState = moon === null
      ? "Lluna unavailable"
      : `Lluna ${(moon.illuminationFraction * 100).toFixed(0)}% · ${
        moon.orientation?.quality === "precise"
          ? moon.orientation.frame
          : `orientació ${moon.orientation?.quality ?? "unavailable"}`
      }`;
    this.solarStatusLabel.textContent = [
      `Efemèride: ${source}`,
      `Sol ${snapshot.sun.altitudeDeg.toFixed(1)}°`,
      moonState,
      `${snapshot.planets.length} planetes`,
      `${snapshot.satelliteEphemerisCount ?? 0}/${snapshot.catalogCount ?? 0} satèl·lits amb efemèride`,
      `kernels ${snapshot.kernelStatus ?? "legacy"}`,
    ].join(" · ");
  }

  public updateSatelliteCatalog(manifest: SatelliteCatalogManifest): void {
    this.satelliteCatalogStatusLabel.textContent = [
      `Catàleg ${manifest.catalogDate}: ${manifest.counts.total}`,
      `SPK ${manifest.coverage.withSpk}`,
      `orientació ${manifest.coverage.withOrientation}`,
      `radi ${manifest.coverage.withRadius}`,
      manifest.coverage.withoutSpk.length > 0
        ? `sense SPK: ${manifest.coverage.withoutSpk.join(", ")}`
        : "cobertura SPK completa",
    ].join(" · ");
    this.satelliteCatalogStatusLabel.style.color = manifest.status === "ready"
      ? "#4ade80"
      : manifest.status === "partial" ? "#facc15" : "#ff8a80";
  }

  public updateMoonSurfaceResource(
    resource: MoonSurfaceResourceDescriptor,
    selectedLabel = resource.label,
  ): void {
    this.moonSurfaceStatusLabel.textContent = selectedLabel;
    this.moonSurfaceStatusLabel.style.color = resource.status === "ready"
      ? "#4ade80"
      : resource.status === "invalid" ? "#ff8a80" : "var(--color-text-muted)";
    this.moonSurfaceStatusLabel.title = resource.detail ?? resource.credits.join(" · ");
  }

  public updateStarCatalogStatus(status: StarCatalogStatusMessage): void {
    this.lpMagInput.max = String(Math.max(Number(this.lpMagInput.value),status.catalogMagnitudeLimit ?? 100));
    this.starCatalogCombo.update(status);
    const sources: Record<string, string> = {
      "simbad+gaia": "SIMBAD + Gaia · Johnson V / Gaia G", simbad: "SIMBAD local",
      gaia: "Gaia · banda G", none: "Sense catàleg local disponible",
    };
    this.starSourceLabel.textContent = sources[status.effectiveSource] ?? "Preparant el camp estel·lar";
    if (status.effectiveSource === "simbad") {
      const limit = status.simbadMagnitudeLimit ?? 6.5;
      this.starSourceLabel.textContent = `SIMBAD local (V ≤ ${limit.toLocaleString("ca")})`;
    }
    if (status.effectiveSource.includes("gaia") && status.gaiaLibrary?.magnitudeLimit !== undefined) {
      this.starSourceLabel.textContent += ` · biblioteca G ≤ ${status.gaiaLibrary.magnitudeLimit}`;
    }
    this.starSourceLabel.title = status.effectiveSource === "gaia"
      ? "Fotometria Gaia G; V estimada quan la relació de color és aplicable."
      : `Biblioteca SIMBAD fins a V ≤ ${status.simbadMagnitudeLimit ?? 6.5}. La selecció amb V publicada té cobertura desigual.`;
    this.starSourceLabel.style.color = status.effectiveSource.includes("simbad") ? "#4ade80" : "#facc15";
    this.starCountLabel.textContent = (status.generalStarCount + status.fallbackStarCount + status.deepResidentCount).toLocaleString();
    this.starCountLabel.title = status.gaiaLibrary?.starCount
      ? `Biblioteca Gaia: ${Number(status.gaiaLibrary.starCount).toLocaleString("ca")} registres declarats, fins a G=${status.gaiaLibrary.magnitudeLimit}. El recompte visible és el de recursos residents, no el total de la biblioteca.`
      : "Fonts carregades als recursos residents; el catàleg complet es consulta per camp.";
  }

  public setTimelineScrubbing(active: boolean): void {
    this.discovery.setTimelineScrubbing(active);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.element);
    this.discovery.mount(document.body);
  }

  public resumeDiscovery(): void { this.discovery.resume(); }

  public pauseEphemerides(): void { this.discovery.pause(); }

  public dispose(): void {
    this.discovery.dispose();
    this.tonightPanel.dispose();
    this.starCatalogCombo.dispose();
    this.milkyWayRow.destroy();
    this.planckDustRow.destroy();
    this.ngcRow.destroy();
    this.element.remove();
  }
}
