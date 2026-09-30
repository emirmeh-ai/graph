/**
 * The one timeline clock. It holds the time in seconds and advances only when told the wall time,
 * so tests need no timers and the renderer drives it from a single requestAnimationFrame loop.
 * Pausing keeps the time; scrubbing sets it. Adding or removing flows never touches the clock.
 */
/** Longest wall-time step one tick may advance the clock by. */
const MAX_STEP_MS = 100;

export class TimelineClock {
  private t = 0;
  private running = false;
  private last: number | null = null;
  private readonly listeners = new Set<() => void>();

  /** Called after play, pause and seek, so a renderer can start or refresh its frame loop. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Current time in seconds. */
  get time(): number {
    return this.t;
  }

  get playing(): boolean {
    return this.running;
  }

  play(): void {
    this.running = true;
    this.last = null;
    this.notify();
  }

  pause(): void {
    this.running = false;
    this.last = null;
    this.notify();
  }

  /** Sets the time (clamped to >= 0), also while playing. */
  seek(seconds: number): void {
    this.t = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    this.last = null;
    this.notify();
  }

  /** Feed the current wall time in ms (e.g. the rAF timestamp). Returns the time in seconds. */
  tick(nowMs: number): number {
    if (this.running) {
      // A hidden tab stops requestAnimationFrame; the cap keeps the timeline from leaping when it returns.
      if (this.last !== null) this.t += Math.min(MAX_STEP_MS, Math.max(0, nowMs - this.last)) / 1000;
      this.last = nowMs;
    }
    return this.t;
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }
}
