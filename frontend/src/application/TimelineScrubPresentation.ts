const MAX_INTERPOLATED_SIMULATION_STEP_MS = 5 * 60_000;
const PREVIEW_TRANSITION_MS = 40;

/** Decideix una sola transició visual per a tot el cel, no una per capa. */
export class TimelineScrubPresentation {
  private previous: { timeMs: number; nowMs: number; observer: number; direction: number } | null = null;
  private active = false;
  private awaitingFinal = false;

  begin(): void {
    this.reset();
    this.active = true;
  }

  finish(): void {
    this.active = false;
    this.awaitingFinal = true;
    this.previous = null;
  }

  reset(): void {
    this.active = false;
    this.awaitingFinal = false;
    this.previous = null;
  }

  accepts(authority: "preview" | "authoritative"): boolean {
    if (authority === "preview") return !this.awaitingFinal;
    return !this.active;
  }

  authoritativeAccepted(): void {
    this.awaitingFinal = false;
    this.previous = null;
  }

  transitionMs(timeMs: number, nowMs: number, observer: number): number {
    const previous = this.previous;
    const sameObserver = previous?.observer === observer;
    const delta = sameObserver ? timeMs - previous.timeMs : 0;
    const direction = Math.sign(delta);
    this.previous = { timeMs, nowMs, observer, direction: direction || (sameObserver ? previous.direction : 0) };
    // No tracem una drecera a través d'un salt, ni reprenem una interpolació
    // encara en curs quan dues mostres arriben juntes després d'un retard.
    return sameObserver
      && direction !== 0
      && (previous.direction === 0 || direction === previous.direction)
      && Math.abs(delta) <= MAX_INTERPOLATED_SIMULATION_STEP_MS
      && nowMs - previous.nowMs >= PREVIEW_TRANSITION_MS
      ? PREVIEW_TRANSITION_MS
      : 0;
  }
}
