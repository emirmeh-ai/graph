import type { Point } from '../engine/DiagramEngine';
import type { Flow } from './flows';

/** Distance between neighbouring particles of one flow, in view px. */
export const PARTICLE_GAP = 48;
/** Spacing of the sample table along a path, in view px, and the most samples one table may hold (paths come from files, so length is untrusted). */
const STEP = 4;
const MAX_SAMPLES = 4096;
/** Most particles one flow draws in one direction; a longer path widens the gap instead. */
export const MAX_PARTICLES = 200;

/** The two SVG path calls the sampler needs, so tests can supply a fake and the browser an SVGPathElement. */
export interface PathMeasure {
  getTotalLength(): number;
  getPointAtLength(distance: number): Point;
}

/** A route sampled once into a table; lookups interpolate, so per-frame cost has no DOM calls. */
export class PathTable {
  readonly length: number;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly n: number;

  constructor(measure: PathMeasure) {
    const total = measure.getTotalLength();
    this.length = Number.isFinite(total) && total > 0 ? total : 0;
    this.n = Math.min(MAX_SAMPLES, Math.max(2, Math.ceil(this.length / STEP) + 1));
    this.xs = new Float32Array(this.n);
    this.ys = new Float32Array(this.n);
    if (this.length === 0) return;
    for (let i = 0; i < this.n; i++) {
      const p = measure.getPointAtLength(this.length * (i / (this.n - 1)));
      this.xs[i] = p.x;
      this.ys[i] = p.y;
    }
  }

  /** Point at a distance along the path, clamped to its ends. */
  at(distance: number, out: Point = { x: 0, y: 0 }): Point {
    const f = this.length > 0 ? Math.min(1, Math.max(0, distance / this.length)) * (this.n - 1) : 0;
    const i = Math.min(this.n - 2, Math.floor(f));
    const k = f - i;
    out.x = this.xs[i] + (this.xs[i + 1] - this.xs[i]) * k;
    out.y = this.ys[i] + (this.ys[i + 1] - this.ys[i]) * k;
    return out;
  }
}

/**
 * Distances along a path of a flow's particles at time `t`, for one travel direction. Particles are spaced
 * `baseGap` (default PARTICLE_GAP) apart and wrap around the path; nothing shows before the flow's start offset.
 * `reverse` returns distances measured from the far end, so the same table serves both directions.
 */
export function particleDistances(
  flow: Pick<Flow, 'speed' | 'offset'>,
  length: number,
  t: number,
  reverse: boolean,
  baseGap: number = PARTICLE_GAP,
): number[] {
  if (length <= 0 || t < flow.offset) return [];
  // `baseGap` is the spacing the flow asks for (a faster link packs dots closer); a very long path still widens it to stay under MAX_PARTICLES.
  const gap = Math.max(Number.isFinite(baseGap) && baseGap > 0 ? baseGap : PARTICLE_GAP, length / MAX_PARTICLES);
  const travelled = (t - flow.offset) * flow.speed;
  const phase = travelled % gap;
  const out: number[] = [];
  for (let d = phase; d < length; d += gap) out.push(reverse ? length - d : d);
  return out;
}

/** Dash offset for a dash-style flow at time `t` (dashes move toward the end for a positive value of `dir`). */
export function dashOffset(flow: Pick<Flow, 'speed' | 'offset'>, t: number, reverse: boolean): number {
  if (t < flow.offset) return 0;
  const travelled = (t - flow.offset) * flow.speed;
  return reverse ? travelled : -travelled;
}

/**
 * Which particles (indices into the array `particleDistances` returns for the same arguments) carry the speed text. A particle's
 * identity is the count of spacings travelled minus its index, so the labelled particles stay the same ones while they move and
 * wrap. Every `period`-th particle is labelled, with `period` chosen so a path gets `want` labels (1 or 2) spread evenly; if a
 * moment shows more than `want`, the newest ones (lowest index) wait until an older one leaves.
 */
export function labelledIndices(
  flow: Pick<Flow, 'speed' | 'offset'>,
  length: number,
  t: number,
  baseGap: number,
  want: number,
  minSpacing = 0,
): number[] {
  if (length <= 0 || t < flow.offset || want < 1) return [];
  const gap = Math.max(Number.isFinite(baseGap) && baseGap > 0 ? baseGap : PARTICLE_GAP, length / MAX_PARTICLES);
  const travelled = (t - flow.offset) * flow.speed;
  const steps = Math.floor(travelled / gap);
  const phase = travelled % gap;
  const count = Math.max(0, Math.ceil((length - phase) / gap));
  const nmin = Math.max(1, Math.floor(length / gap));
  const period = Math.min(nmin, Math.max(1, Math.floor(nmin / want), Math.ceil(minSpacing / gap)));
  const out: number[] = [];
  for (let i = 0; i < count; i++) if ((((steps - i) % period) + period) % period === 0) out.push(i);
  const kept = out.length > want ? out.slice(out.length - want) : out;
  // Labels visible together must be at least `minSpacing` apart along the path; the later one (higher index) is dropped.
  const spaced: number[] = [];
  for (const i of kept) if (!spaced.length || (i - spaced[spaced.length - 1]) * gap >= minSpacing) spaced.push(i);
  return spaced;
}
