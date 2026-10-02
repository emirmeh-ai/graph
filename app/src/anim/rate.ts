import { speedOf } from '../engine/linkSpeed';
import type { Flow } from './flows';
import { PARTICLE_GAP } from './sampler';

/**
 * Maps a link speed to how a flow looks (plan section 5.1). Pure, monotonic, bounded. Calibrated against the reference app.
 *
 * Exported API:
 *   speedFraction(bps): number         x = clamp(log10(bps / 10e6) / 4, 0, 1); 10 Mbps -> 0, 100 Gbps -> 1; invalid -> 0
 *   flowVelocity(bps): number          10 to 50 px/s, piecewise linear in log10(bps) through
 *                                      10M->10, 100M->13, 200M->20, 400M->41, 1G->45, 100G->50 (clamped)
 *   flowGap(bps): number               60 to 30 px between dots, same scheme through
 *                                      10M->60, 100M->52, 200M->34, 400M->32, 1G->32 (ref 34, held flat), 100G->30
 *   effectiveFlowRate(flow, attrs): { speed, gap, followed }
 *                                      attrs are the edge's attributes. When flow.followLink is set and the edge has a
 *                                      parseable link speed: velocity and gap from the mapping, followed = true.
 *                                      Otherwise flow.speed and PARTICLE_GAP, followed = false.
 * The overlay still widens the gap on very long paths (MAX_PARTICLES) and applies its global caps after this.
 */

const BASE_BPS = 10e6;
const DECADES = 4;
export const MIN_VELOCITY = 10;
export const MAX_VELOCITY = 50;
export const MAX_GAP = 60;
export const MIN_GAP = 30;

/** [bps, value] knots, interpolated linearly in log10(bps), clamped outside. Calibrated against the reference app. */
type Knots = ReadonlyArray<readonly [number, number]>;
const VELOCITY_KNOTS: Knots = [[10e6, 10], [100e6, 13], [200e6, 20], [400e6, 41], [1e9, 45], [100e9, 50]];
// The reference gap rises slightly from 400 Mbps to 1 Gbps (32 -> 34); held flat at 32 to stay non-increasing.
const GAP_KNOTS: Knots = [[10e6, 60], [100e6, 52], [200e6, 34], [400e6, 32], [1e9, 32], [100e9, 30]];

function interpolate(knots: Knots, bps: number): number {
  if (!(bps > 0)) return knots[0][1]; // also catches NaN
  if (bps <= knots[0][0]) return knots[0][1];
  const last = knots[knots.length - 1];
  if (bps >= last[0]) return last[1];
  const lb = Math.log10(bps);
  for (let i = 1; i < knots.length; i++) {
    const [b1, v1] = knots[i];
    if (bps <= b1) {
      const [b0, v0] = knots[i - 1];
      const t = (lb - Math.log10(b0)) / (Math.log10(b1) - Math.log10(b0));
      return v0 + (v1 - v0) * t;
    }
  }
  return last[1];
}

export function speedFraction(bps: number): number {
  if (!(bps > 0)) return 0; // also catches NaN
  const x = Math.log10(bps / BASE_BPS) / DECADES;
  return Math.min(1, Math.max(0, x));
}

export function flowVelocity(bps: number): number {
  return interpolate(VELOCITY_KNOTS, bps);
}

export function flowGap(bps: number): number {
  return interpolate(GAP_KNOTS, bps);
}

export interface FlowRate {
  /** Travel speed in px/s. */
  speed: number;
  /** Distance between dots in px. */
  gap: number;
  /** True when the values came from the link speed. */
  followed: boolean;
}

export function effectiveFlowRate(flow: Pick<Flow, 'speed' | 'followLink'>, attrs: Record<string, string>): FlowRate {
  if (flow.followLink) {
    const { bps } = speedOf(attrs);
    if (bps !== null) return { speed: flowVelocity(bps), gap: flowGap(bps), followed: true };
  }
  return { speed: flow.speed, gap: PARTICLE_GAP, followed: false };
}
