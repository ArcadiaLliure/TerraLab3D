import type { BodyEphemerisCard } from "../components/EphemerisPanels";
import type { NavigationCameraPose, MotionState, NavigationMode } from "../../../contracts/navigation";
import type { SkyEnvironmentSnapshot } from "../../../contracts/sky_environment_contracts";
import { lightPollutionStatus } from "../lightPollutionStatus";
import type {
  AstronomicalEventSearchResult,
  AstronomicalEventSnapshot,
  AngularSeparationResult,
} from "../../../contracts/astronomical_event_contracts";
import type { AstronomicalSearchResultPayload } from "../../../contracts/bridge_messages";
import type { CelestialInspectionModel } from "../../../contracts/celestial_selection_contracts";
import { formatLocalAndUtcTime } from "../timeFormatting";

const DEG = Math.PI / 180;

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character] ?? character);
}

function solarAppearanceLabel(
  phase: AstronomicalEventSnapshot["totalityAppearance"]["phase"],
): string {
  return ({
    partial: "parcialitat",
    baily_ingress: "Perles de Baily (entrada)",
    diamond_ingress: "anell de diamant (entrada)",
    totality: "totalitat",
    diamond_egress: "anell de diamant (sortida)",
    baily_egress: "Perles de Baily (sortida)",
  })[phase];
}

/**
 * Compute the cardinal direction suffix for a given azimuth.
 * Returns "N", "NE", "E", "SE", "S", "SO", "O", "NO".
 */
function azimuthToCardinal(azDeg: number): string {
  const az = ((azDeg % 360) + 360) % 360;
  if (az >= 337.5 || az < 22.5) return "N";
  if (az >= 22.5 && az < 67.5) return "NE";
  if (az >= 67.5 && az < 112.5) return "E";
  if (az >= 112.5 && az < 157.5) return "SE";
  if (az >= 157.5 && az < 202.5) return "S";
  if (az >= 202.5 && az < 247.5) return "SO";
  if (az >= 247.5 && az < 292.5) return "O";
  return "NO";
}

/**
 * Compute the view azimuth from the camera pose.
 * Returns null when looking at zenith/nadir (degenerate).
 */
function computeViewAzimuth(azDeg: number, altDeg: number): number | null {
  // When looking nearly straight up or down, the horizontal projection
  // of the forward vector has near-zero length → azimuth is degenerate.
  const cosAlt = Math.cos(altDeg * DEG);
  if (Math.abs(cosAlt) < 0.01) return null;
  return ((azDeg % 360) + 360) % 360;
}

export interface LocationHUDCallbacks {
  onCenter?: () => void;
  onFollow?: () => void;
  onRelease?: () => void;
  onClear?: () => void;
}

export class LocationHUD {
  private element: HTMLDivElement;
  private observerSection: HTMLDivElement;
  private viewSection: HTMLDivElement;
  private cameraSection: HTMLDivElement;
  private skySection: HTMLDivElement;
  private eventSection: HTMLDivElement;
  private readonly starContainer: HTMLDivElement;
  private hudVisible = true;
  private observer = {
    lat: 0,
    lon: 0,
    cotaLocal: 0 as number | null,
    elevation: null as number | null,
    heightOffset: 0,
    effectiveHeight: null as number | null,
    source: "No disponible",
  };

  constructor(private readonly callbacks: LocationHUDCallbacks = {}) {
    this.element = document.createElement("div");
    this.element.id = "location-hud";
    this.element.style.cssText = `
      position: absolute;
      bottom: 15px;
      left: 15px;
      background: rgba(13, 17, 28, 0.6);
      border: 1px solid rgba(59, 69, 89, 0.4);
      border-radius: 6px;
      padding: 8px 12px;
      color: #f3f5fa;
      font-family: 'Inter', sans-serif;
      font-size: 11px;
      backdrop-filter: blur(4px);
      display: flex;
      flex-direction: column;
      gap: 6px;
      pointer-events: none;
      z-index: 10;
      min-width: 200px;
      max-height: calc(100vh - 30px);
      overflow-y: auto;
    `;

    // Observer section
    this.observerSection = document.createElement("div");
    this.element.appendChild(this.observerSection);

    // View orientation section (Phase 4)
    this.viewSection = document.createElement("div");
    this.element.appendChild(this.viewSection);

    // Camera local section
    this.cameraSection = document.createElement("div");
    this.element.appendChild(this.cameraSection);

    // Sky section
    this.skySection = document.createElement("div");
    this.skySection.style.cssText = `
      margin-top: 2px;
      padding-top: 4px;
      border-top: 1px solid rgba(255,255,255,0.1);
      display: none;
    `;
    this.element.appendChild(this.skySection);

    this.eventSection = document.createElement("div");
    this.eventSection.style.cssText = `
      margin-top: 2px;
      padding-top: 4px;
      border-top: 1px solid rgba(255,255,255,0.1);
      display: none;
    `;
    this.element.appendChild(this.eventSection);

    this.starContainer = document.createElement("div");
    this.starContainer.style.cssText = `
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid rgba(255,255,255,0.2);
      display: none;
      pointer-events: auto;
    `;
    this.element.appendChild(this.starContainer);

    this.updateHUD(0, 0, null, 0, null, "No disponible", 0);
    this.updateCameraHUD({
      positionEastM: 0,
      positionUpM: 0,
      positionNorthM: 0,
      azimuthDeg: 0,
      altitudeDeg: 0,
      rollDeg: 0,
      fovDeg: 60,
      navigationMode: "walk",
    }, {
      moving: false,
      sprinting: false,
      speedMps: 0,
      velocityEast: 0,
      velocityUp: 0,
      velocityNorth: 0,
    });
  }

  public updateHUD(
    lat: number,
    lon: number,
    elevation: number | null,
    heightOffset: number,
    effectiveHeight: number | null,
    source: string,
    cotaLocal?: number | null,
  ): void {
    this.observer = {
      lat,
      lon,
      elevation,
      heightOffset,
      effectiveHeight,
      source,
      cotaLocal: cotaLocal !== undefined ? cotaLocal : (this.observer.cotaLocal ?? 0),
    };
    this.renderObserverHUD();
  }

  /** Update live GPS position and local cota during navigation without waiting for server. */
  public updateNavigationCoordinates(
    lat: number, lon: number, cotaLocal?: number | null, eyeElevationM?: number,
  ): void {
    this.observer.lat = lat;
    this.observer.lon = lon;
    if (cotaLocal !== undefined) {
      this.observer.cotaLocal = cotaLocal;
    }
    if (eyeElevationM !== undefined) {
      this.observer.effectiveHeight = eyeElevationM;
    }
    this.renderObserverHUD();
  }

  private renderObserverHUD(): void {
    const { lat, lon, elevation, heightOffset, effectiveHeight, source, cotaLocal } = this.observer;
    // Six decimals make the live GPS movement visible (about decimetre
    // latitude precision) instead of appearing frozen until 11 m have passed.
    const latStr = lat.toFixed(6);
    const lonStr = lon.toFixed(6);
    const elevationStr = elevation === null ? "No disponible" : `${elevation.toFixed(1)} m`;
    const effStr = effectiveHeight === null ? "No disponible" : `${effectiveHeight.toFixed(1)} m`;
    const cotaStr = cotaLocal !== null && Number.isFinite(cotaLocal) ? `${cotaLocal.toFixed(1)} m` : "0.0 m";

    this.observerSection.innerHTML = `
    <div style="font-weight: 600; color: #d8b26a; margin-bottom: 2px;">
      OBSERVADOR
    </div>
    <div>Lat: ${latStr}° | Lon: ${lonStr}°</div>
    <div>Cota local: ${cotaStr}</div>
    <div>Elevació DEM: ${elevationStr}</div>
    <div>Offset ull: ${heightOffset.toFixed(1)} m</div>
    <div>Alçada efectiva: ${effStr}</div>
    <div style="color: #88bbff; font-size: 10px; margin-top: 2px;">
      Font elev: ${source}
    </div>
  `;
  }

  public updateCameraHUD(
    pose: NavigationCameraPose,
    motion: MotionState,
  ): void {
    // ─── View orientation section (Phase 4) ──────────────────────────
    const viewAz = computeViewAzimuth(pose.azimuthDeg, pose.altitudeDeg);
    const azText = viewAz !== null
      ? `${viewAz.toFixed(1)}° (${azimuthToCardinal(viewAz)})`
      : "—";
    const altText = `${pose.altitudeDeg.toFixed(1)}°`;
    const fovVal = pose.fovDeg;
    const fovText = fovVal >= 10
      ? `${fovVal.toFixed(1)}°`
      : fovVal >= 1
      ? `${fovVal.toFixed(2)}°`
      : fovVal >= 0.01
      ? `${fovVal.toFixed(3)}°`
      : `${fovVal.toFixed(4)}°`;

    let viewHtml = `
    <div style="font-weight: 600; color: #88ccff; margin-bottom: 2px;">
      VISTA
    </div>
    <div>Azimut vista: ${azText}</div>
    <div>Altitud vista: ${altText}</div>
    <div>FOV: ${fovText}</div>
  `;

    // Roll — show only in flight mode
    if (pose.navigationMode === "flight") {
      viewHtml += `<div>Roll: ${pose.rollDeg.toFixed(1)}°</div>`;
    }

    this.viewSection.innerHTML = viewHtml;

    // ─── Vehicle / Navigation section ────────────────────────────────
    const modeLabel = pose.navigationMode === "walk" ? "Caminant" : "Avió";
    const speedKmh = motion.speedMps * 3.6;

    let html = `
    <div style="font-weight: 600; color: #4fd8c4; margin-bottom: 2px;">
      CÀMERA LOCAL
    </div>
    <div>Mode: ${modeLabel}</div>
    <div>Velocitat: ${motion.speedMps.toFixed(1)} m/s (${speedKmh.toFixed(1)} km/h)</div>
  `;

    this.cameraSection.innerHTML = html;
  }

  public setVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.element.style.display = visible ? "flex" : "none";
  }


  private ephemerisCard?: BodyEphemerisCard;

  public attachEphemerisCard(card: BodyEphemerisCard): void {
    this.ephemerisCard = card;
  }

  public updateInspection(model: CelestialInspectionModel | null, isTracking = false): void {
    this.ephemerisCard?.setBody(model?.targetRef.kind === "solar_system" ? model.targetRef.bodyId : null);
    if (!model) {
      this.starContainer.style.display = "none";
      this.starContainer.innerHTML = "";
      return;
    }

    this.starContainer.style.display = "block";
    let html = "";
    
    if (model.availability === "unavailable") {
      html += `<div style="color: #ff5555; font-weight: bold; margin-bottom: 4px;">Recurs no disponible</div>`;
    }

    const trackingBadge = isTracking
      ? `<span style="background: #f1cd88; color: #0b111e; font-size: 9px; font-weight: 700; padding: 1px 5px; border-radius: 2px; margin-left: 6px; vertical-align: middle;">SEGUINT</span>`
      : "";

    if (model.kind === "star") {
      const bpRpText = model.fields.bpRp !== null && model.fields.bpRp !== undefined ? model.fields.bpRp.toFixed(2) : "N/A";
      const photo = model.fields.photometry;
      const fmt = (n: number | null | undefined) => n?.toFixed(2) ?? "—";
      const name = photo?.aliases.find((a: string) => a.startsWith("NAME "))?.slice(5) ?? photo?.name;
      html += `
        <div style="font-weight: 600; margin-bottom: 4px; color: #f1cd88;">${escapeHtml(name ?? "Estrella seleccionada")}${trackingBadge}</div>
        <div>${escapeHtml(model.fields.sourceId ?? "Pendent de resolució")}</div>
        <div>RA ${model.fields.raDeg?.toFixed(4) ?? "—"}° &nbsp; Dec ${model.fields.decDeg?.toFixed(4) ?? "—"}°</div>
        ${photo ? `<div>Johnson V ${fmt(photo.v)} · B ${fmt(photo.b)} · Gaia G ${fmt(photo.g)}</div>
        <div>B−V ${fmt(photo.b != null && photo.v != null ? photo.b-photo.v : null)} · BP−RP ${bpRpText}</div>
        <div>${escapeHtml(photo.source)} · ${escapeHtml(photo.visualOrigin)} ${fmt(photo.visual)}</div>
        <div>${escapeHtml([photo.quality,photo.reference].filter(Boolean).join(" · "))}</div>` : ""}
      `;
    } else if (model.kind === "deep_sky") {
      const mag = model.fields.magnitude !== null ? model.fields.magnitude.toFixed(2) : "N/A";
      const size = model.fields.majorAxisArcmin !== null ? `${model.fields.majorAxisArcmin.toFixed(1)}' x ${model.fields.minorAxisArcmin?.toFixed(1) ?? "?"}'` : "N/A";
      
      const labels: Record<number, string> = {
        0: "Galaxia",
        1: "Nebulosa Emissió",
        2: "Cúmul Obert",
        3: "Cúmul Globular",
        4: "Nebulosa Planetaria",
        5: "Romanent Supernova",
        6: "Nebulosa Obscura",
        7: "Nebulosa Reflexió",
        8: "Altres",
      };
      const familyName = labels[model.fields.familyCode as number] || "Objecte de Cel Profund";

      html += `
        <div style="font-weight: 600; margin-bottom: 4px; color: #f1cd88;">Cel Profund (NGC)${trackingBadge}</div>
        <div>${escapeHtml(model.displayName)}</div>
        <div>${familyName}</div>
        <div>Mag: ${mag} &nbsp; Grandària: ${size}</div>
        <div style="opacity: 0.7; font-size: 11px;">Catàleg: NGC/IC</div>
      `;
    } else if (model.kind === "solar_system") {
      const magnitude = model.fields.apparentMagnitude === null || model.fields.apparentMagnitude === undefined
        ? "no validada"
        : model.fields.apparentMagnitude.toFixed(2);
      
      html += `
        <div style="font-weight: 600; margin-bottom: 4px; color: #f1cd88;">Cos celeste seleccionat${trackingBadge}</div>
        <div>${escapeHtml(model.displayName)}</div>
        <div>Alt: ${model.fields.altitudeDeg?.toFixed(2) ?? "N/A"}° &nbsp; Az: ${model.fields.azimuthDeg?.toFixed(2) ?? "N/A"}°</div>
        <div>Distància: ${model.fields.distanceKm?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? "N/A"} km</div>
        <div>Mag: ${magnitude}</div>
      `;
    } else if (model.kind === "coordinate") {
      html += `
        <div style="font-weight: 600; margin-bottom: 4px; color: #f1cd88;">Coordenada${trackingBadge}</div>
        <div>RA: ${model.fields.raDeg?.toFixed(4) ?? "N/A"}°</div>
        <div>Dec: ${model.fields.decDeg?.toFixed(4) ?? "N/A"}°</div>
      `;
    }

    // Actions
    html += `
      <div style="margin-top: 8px; display: flex; gap: 4px; flex-wrap: wrap;">
        <button id="loc-hud-btn-center" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 2px 6px; cursor: pointer; border-radius: 2px;">Centrar</button>
        ${isTracking
          ? `<button id="loc-hud-btn-follow" style="background: #f1cd88; border: 1px solid #ffd899; color: #0b111e; font-weight: 700; padding: 2px 8px; cursor: pointer; border-radius: 3px;">Seguint ✓</button>`
          : `<button id="loc-hud-btn-follow" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 2px 6px; cursor: pointer; border-radius: 2px;">Seguir</button>`
        }
        <button id="loc-hud-btn-release" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 2px 6px; cursor: pointer; border-radius: 2px;">Alliberar</button>
        <button id="loc-hud-btn-clear" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 2px 6px; cursor: pointer; border-radius: 2px;">Netejar</button>
      </div>
    `;
    let inspection = this.starContainer.querySelector<HTMLDivElement>(".inspection-fields");
    if (!inspection) {
      inspection = document.createElement("div");
      inspection.className = "inspection-fields";
      this.starContainer.replaceChildren(inspection);
      if (this.ephemerisCard) this.starContainer.append(this.ephemerisCard.element);
    }
    inspection.innerHTML = html;

    const btnCenter = this.starContainer.querySelector("#loc-hud-btn-center");
    if (btnCenter && this.callbacks.onCenter) btnCenter.addEventListener("click", this.callbacks.onCenter);
    
    const btnFollow = this.starContainer.querySelector("#loc-hud-btn-follow");
    if (btnFollow) {
      btnFollow.addEventListener("click", () => {
        if (isTracking) {
          this.callbacks.onRelease?.();
        } else {
          this.callbacks.onFollow?.();
        }
      });
    }
    
    const btnRelease = this.starContainer.querySelector("#loc-hud-btn-release");
    if (btnRelease && this.callbacks.onRelease) btnRelease.addEventListener("click", this.callbacks.onRelease);
    
    const btnClear = this.starContainer.querySelector("#loc-hud-btn-clear");
    if (btnClear && this.callbacks.onClear) btnClear.addEventListener("click", this.callbacks.onClear);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.element);
  }

  public dispose(): void {
    this.ephemerisCard?.dispose();
    this.element.remove();
  }

  public updateSkyEnvironment(snapshot: SkyEnvironmentSnapshot): void {
    const sunAlt = snapshot.sunAltitudeDeg.toFixed(1);
    
    const lpInfo = lightPollutionStatus(snapshot);
    
    let atmoInfo = snapshot.atmosphereEnabled ? "Activa" : "Inactiva";
    let phase = snapshot.twilightPhase;
    // Traducció simple
    const phaseCa: any = {
      "day": "Dia",
      "civil": "C. Civil",
      "nautical": "C. Nàutic",
      "astronomical": "C. Astronòmic",
      "night": "Nit"
    };

    this.skySection.innerHTML = `
      <div style="display:flex; justify-content:space-between;">
        <span style="color:var(--color-text-muted);">Sol (alt):</span>
        <span style="color:var(--color-gold);">${sunAlt}° (${phaseCa[phase] || phase})</span>
      </div>
      <div style="display:flex; justify-content:space-between;">
        <span style="color:var(--color-text-muted);">Atmosfera:</span>
        <span style="color:var(--color-gold);">${atmoInfo}</span>
      </div>
      <div style="display:flex; justify-content:space-between; margin-top:2px;">
        <span style="color:var(--color-text-muted);">Cel fosc:</span>
        <span style="color:var(--color-text-bright);">${lpInfo}</span>
      </div>
    `;
  }

  public updateAstronomicalEvent(snapshot: AstronomicalEventSnapshot): void {
    const solar = snapshot.solar;
    const lunar = snapshot.lunar;
    const activeSolar = solar.classification !== "none";
    const activeLunar = lunar.classification !== "none";
    this.eventSection.style.display = activeSolar || activeLunar ? "block" : "none";
    if (!activeSolar && !activeLunar) return;
    this.eventSection.innerHTML = activeSolar ? `
      <div style="font-weight:600;color:#f1cd88">ECLIPSI SOLAR · ${solar.classification.toUpperCase()}</div>
      <div>Magnitud: ${solar.eclipseMagnitude.toFixed(4)}</div>
      <div>Obscuració: ${(solar.obscuration * 100).toFixed(3)}%</div>
      <div>Separació: ${solar.centerSeparation.toFixed(6)}°</div>
      <div>Fase: ${solarAppearanceLabel(snapshot.totalityAppearance.phase)}</div>
      <div style="opacity:.7">${snapshot.geometryQuality} · ${snapshot.limbQuality}</div>
    ` : `
      <div style="font-weight:600;color:#e2a2a2">ECLIPSI LUNAR · ${lunar.classification.toUpperCase()}</div>
      <div>Magnitud umbral: ${lunar.umbralMagnitude.toFixed(4)}</div>
      <div>Magnitud penumbral: ${lunar.penumbralMagnitude.toFixed(4)}</div>
      <div style="opacity:.7">${snapshot.geometryQuality}</div>
    `;
  }

  public updateEventSearchResult(result: AstronomicalEventSearchResult): void {
    const greatest = result.greatestUtc === null
      ? "—"
      : formatLocalAndUtcTime(result.greatestUtc);
    const contacts = result.contacts
      .map((contact) => `${escapeHtml(contact.name)} ${formatLocalAndUtcTime(contact.instantUtc)}`)
      .join(" · ");
    this.eventSection.style.display = "block";
    this.eventSection.insertAdjacentHTML("beforeend", `
      <div style="margin-top:3px">Màxim: ${greatest}</div>
      <div style="opacity:.8">${contacts || "Sense contactes locals"}</div>
    `);
  }

  public updateAngularSeparation(result: AngularSeparationResult): void {
    this.eventSection.style.display = "block";
    this.eventSection.innerHTML = `
      <div style="font-weight:600;color:#88ccff">SEPARACIÓ APARENT</div>
      <div>${escapeHtml(result.bodyA)} ↔ ${escapeHtml(result.bodyB)}</div>
      <div>Centres: ${result.separationDeg.toFixed(6)}°</div>
      <div>Limbe: ${result.limbSeparationDeg.toFixed(6)}°</div>
      <div style="opacity:.7">${result.occultation.classification} · ${result.quality}</div>
    `;
  }

  // ─── Private ──────────────────────────────────────────────────
  private createSep(): HTMLDivElement {
    const sep = document.createElement("div");
    sep.style.cssText = "height: 1px; background: rgba(59, 69, 89, 0.4); margin: 2px 0;";
    return sep;
  }
}
