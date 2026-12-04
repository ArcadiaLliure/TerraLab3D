import { WebSocketBridge } from "../../../bridge/WebSocketBridge";
import { formatLocalAndUtcTime } from "../timeFormatting";

export function resizeCanvasBackingStore(
  canvas: Pick<HTMLCanvasElement, "width" | "height">,
  width: number,
  height: number,
): boolean {
  let resized = false;
  if (canvas.width !== width) {
    canvas.width = width;
    resized = true;
  }
  if (canvas.height !== height) {
    canvas.height = height;
    resized = true;
  }
  return resized;
}

export function acceptsTimelineSnapshot(
  incomingTimeMs: number,
  pendingFinalTimeMs: number | null,
  nowMs = 0,
  releasedAtMs = 0,
  guardWindowMs = 5000,
  isSnapshotRealtime = false,
  currentModeIsRealtime = false,
): boolean {
  // If the client is currently in simulated mode, NEVER accept an incoming snapshot marked as realtime.
  if (!currentModeIsRealtime && isSnapshotRealtime) {
    return false;
  }
  if (pendingFinalTimeMs === null) return true;
  if (Math.abs(incomingTimeMs - pendingFinalTimeMs) <= 150) return true;
  if (incomingTimeMs > pendingFinalTimeMs && incomingTimeMs - pendingFinalTimeMs <= 5000) return true;
  return false;
}


export function timelineTimeAtFraction(dayStartUtcMs: number, fraction: number): number {
  const msPerDay = 86_400_000;
  return dayStartUtcMs + Math.min(msPerDay - 1, Math.max(0, Math.round(fraction * msPerDay)));
}

export class TimeBar {
  private container: HTMLDivElement;
  private playPauseBtn: HTMLButtonElement;
  private element: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private timeLabel: HTMLDivElement;

  private currentTime = new Date();
  private sunAltitudes: number[] = [];
  private isRealtime = true;
  private isTimePlaying = true;

  private isDragging = false;
  private dragDayStartMs = 0;
  private pendingFinalTimeMs: number | null = null;
  private pendingFinalReleaseAtMs = 0;
  private bridge: WebSocketBridge;


  constructor(bridge: WebSocketBridge, private readonly onDragChange?: (active: boolean) => void) {
    this.bridge = bridge;

    this.container = document.createElement("div");
    this.container.style.cssText = `
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: row;
      align-items: stretch;
    `;

    this.playPauseBtn = document.createElement("button");
    this.playPauseBtn.style.cssText = `
      flex: 0 0 40px;
      background: var(--color-surface);
      border: none;
      border-right: 1px solid var(--color-border);
      color: var(--color-text);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
    `;
    this.playPauseBtn.innerHTML = "⏸";
    this.playPauseBtn.addEventListener("click", () => this.setTimePlaying(!this.isTimePlaying));

    this.element = document.createElement("div");
    this.element.style.cssText = `
      flex: 1 1 auto;
      position: relative;
      height: 100%;
      background: var(--color-chrome);
      user-select: none;
      cursor: ew-resize;
    `;

    this.canvas = document.createElement("canvas");
    this.canvas.dataset.timelineScrubber = "";
    this.canvas.style.cssText = `
      position: absolute;
      top: 0; left: 0;
      width: 100%; height: 100%;
    `;

    this.ctx = this.canvas.getContext("2d")!;

    this.timeLabel = document.createElement("div");
    this.timeLabel.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      color: var(--color-text);
      font-weight: 600;
      font-size: 14px;
      pointer-events: none;
      text-shadow: 0 1px 3px rgba(0,0,0,0.8);
    `;

    this.element.appendChild(this.canvas);
    this.element.appendChild(this.timeLabel);

    this.container.appendChild(this.playPauseBtn);
    this.container.appendChild(this.element);

    // Bind events
    this.element.addEventListener("mousedown", this.onMouseDown.bind(this));
    window.addEventListener("mousemove", this.onMouseMove.bind(this));
    window.addEventListener("mouseup", this.onMouseUp.bind(this));

    // Resize observer
    const ro = new ResizeObserver(() => this.draw());
    ro.observe(this.element);
  }
  private updatePlayPauseIcon() {
    this.playPauseBtn.innerHTML = this.isTimePlaying ? "⏸" : "▶";
    this.playPauseBtn.title = this.isTimePlaying ? "Pausar temps (quan simulat)" : "Avançar temps (quan simulat)";
  }


  public updateState(isoStr: string, sunAltitudes: number[], isRealtime: boolean): boolean {
    if (this.isDragging) return false; // Prevent jitter from backend updates while dragging
    const incomingTime = new Date(isoStr);
    const nowMs = performance.now();
    if (!acceptsTimelineSnapshot(
      incomingTime.getTime(),
      this.pendingFinalTimeMs,
      nowMs,
      this.pendingFinalReleaseAtMs,
      5000,
      isRealtime,
      this.isRealtime,
    )) {
      return false;
    }
    this.pendingFinalTimeMs = null;
    this.pendingFinalReleaseAtMs = 0;
    this.currentTime = incomingTime;
    this.sunAltitudes = sunAltitudes;
    if (this.isRealtime !== isRealtime) {
      this.isRealtime = isRealtime;
      if (isRealtime) {
        this.isTimePlaying = true;
        this.updatePlayPauseIcon();
      }
    }
    this.draw();
    return true;
  }

  public showJumpTime(iso: string): void {
    const next = new Date(iso);
    if (!Number.isFinite(next.getTime())) return;
    this.pendingFinalTimeMs = null;
    this.pendingFinalReleaseAtMs = 0;
    this.currentTime = next;
    this.isRealtime = false;
    this.draw();
  }

  public setTimePlaying(enabled: boolean): void {
    this.isTimePlaying = enabled;
    this.bridge.sendSetTimePlaying(enabled);
    this.updatePlayPauseIcon();
  }

  public setRealtimeMode(realtime: boolean): void {
    this.isRealtime = realtime;
    this.pendingFinalTimeMs = null;
    this.pendingFinalReleaseAtMs = 0;
    if (realtime) {
      this.isTimePlaying = true;
      this.updatePlayPauseIcon();
    }
    this.draw();
  }

  private onMouseDown(e: MouseEvent) {
    if (e.button !== 0) return;
    this.onDragChange?.(true);
    this.isDragging = true;
    const day = new Date(this.currentTime);
    day.setUTCHours(0, 0, 0, 0);
    this.dragDayStartMs = day.getTime();
    this.pendingFinalTimeMs = null;
    this.pendingFinalReleaseAtMs = 0;
    this.bridge.sendTimelineDragStarted();
    this.updateTimeFromMouse(e);
  }

  private onMouseMove(e: MouseEvent) {
    if (!this.isDragging) return;
    this.updateTimeFromMouse(e);
  }

  private onMouseUp(e: MouseEvent) {
    if (!this.isDragging) return;
    this.isDragging = false;
    // The finished event carries the authoritative final value. Avoid sending
    // the same expensive ephemeris request once as set_time and again as finish.
    this.updateTimeFromMouse(e, false);
    this.pendingFinalTimeMs = this.currentTime.getTime();
    this.pendingFinalReleaseAtMs = performance.now();
    this.bridge.sendTimelineDragFinished(this.currentTime.toISOString());
    this.onDragChange?.(false);
  }

  private lastSentTimeMs = 0;

  private updateTimeFromMouse(e: MouseEvent, publish = true) {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const fraction = x / rect.width;

    // Un gest sempre pertany al dia UTC en què ha començat.
    this.currentTime = new Date(timelineTimeAtFraction(this.dragDayStartMs, fraction));
    this.isRealtime = false;

    this.draw();

    // Throttle WebSocket updates during drag to max 20Hz (50ms)
    const nowMs = performance.now();
    if (publish && (!this.isDragging || nowMs - this.lastSentTimeMs > 50)) {
      this.lastSentTimeMs = nowMs;
      this.bridge.sendSetSimulationTime(this.currentTime.toISOString());
    }
  }

  private draw() {
    const w = this.element.clientWidth;
    const h = this.element.clientHeight;
    if (w === 0 || h === 0) return;

    resizeCanvasBackingStore(this.canvas, w, h);

    this.ctx.clearRect(0, 0, w, h);

    // Draw background gradient based on sunAltitudes
    if (this.sunAltitudes.length > 0) {
      const grad = this.ctx.createLinearGradient(0, 0, w, 0);
      const step = 1 / (this.sunAltitudes.length - 1);
      
      for (let i = 0; i < this.sunAltitudes.length; i++) {
        const alt = this.sunAltitudes[i] ?? 0;
        grad.addColorStop(i * step, this.getAltitudeColor(alt));
      }
      
      this.ctx.fillStyle = grad;
      this.ctx.fillRect(0, 0, w, h);
    }

    // Draw hours marks
    this.ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
    for (let h_mark = 0; h_mark <= 24; h_mark++) {
      const x = (h_mark / 24) * w;
      if (h_mark % 6 === 0) {
        this.ctx.fillRect(x, 0, 1, h); // Major tick
      } else {
        this.ctx.fillRect(x, h - 8, 1, 8); // Minor tick
      }
    }

    // Draw golden marker
    const msSinceMidnight = this.currentTime.getTime() - new Date(this.currentTime).setUTCHours(0, 0, 0, 0);
    const fraction = msSinceMidnight / (24 * 3600 * 1000);
    const markerX = fraction * w;

    this.ctx.fillStyle = "#d8b26a"; // --color-gold
    this.ctx.fillRect(markerX - 1, 0, 3, h);

    this.timeLabel.textContent = `${formatLocalAndUtcTime(this.currentTime)} ${this.isRealtime ? '(Real)' : '(Simulat)'}`;
  }

  private getAltitudeColor(alt: number): string {
    if (alt < -18) return "#050811"; // Deep night
    if (alt < -12) return "#0a1020"; // Astronomical twilight
    if (alt < -6) return "#151b30";  // Nautical twilight
    if (alt < -2) return "#252845";  // Civil twilight
    if (alt < 0) return "#5b3749";   // Pre-sunrise / Post-sunset
    if (alt < 2) return "#b85c49";   // Sunrise / Sunset (Orange/Red)
    if (alt < 6) return "#cca16e";   // Golden hour
    if (alt < 15) return "#6692b3";  // Morning/Evening sky
    return "#3b729e";                // Day sky
  }

  public mount(container: HTMLElement) {
    container.appendChild(this.container);
    this.draw();
  }
}
