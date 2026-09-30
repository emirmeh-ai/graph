/**
 * The one timeline clock. It holds the time in seconds and advances only when told the wall time,
 * so tests need no timers and the renderer drives it from a single requestAnimationFrame loop.
 * Pausing keeps the time; scrubbing sets it. Adding or removing flows never touches the clock.
 */
export class TimelineClock {
  private t = 0;
  private running = false;
  private last: number | null = null;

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
  }

  pause(): void {
    this.running = false;
    this.last = null;
  }

  /** Sets the time (clamped to >= 0), also while playing. */
  seek(seconds: number): void {
    this.t = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    this.last = null;
  }

  /** Feed the current wall time in ms (e.g. the rAF timestamp). Returns the time in seconds. */
  tick(nowMs: number): number {
    if (this.running) {
      if (this.last !== null) this.t += Math.max(0, nowMs - this.last) / 1000;
      this.last = nowMs;
    }
    return this.t;
  }
}
