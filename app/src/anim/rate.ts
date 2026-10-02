import { speedOf } from '../engine/linkSpeed';
import type { Flow } from './flows';
import { PARTICLE_GAP } from './sampler';

/**
 * Maps a link speed to how a flow looks (plan section 5.1). Pure, monotonic, bounded.
 *
 * Exported API:
 *   speedFraction(bps): number         x = clamp(log10(bps / 10e6) / 4, 0, 1); 10 Mbps -> 0, 100 Gbps -> 1; invalid -> 0
 *   flowVelocity(bps): number          40 + 80x px/s
 *   flowGap(bps): number               64 - 40x px between dots
 *   effectiveFlowRate(flow, attrs): { speed, gap, followed }
 *                                      attrs are the edge's attributes. When flow.followLink is set and the edge has a
 *                                      parseable link speed: velocity and gap from the mapping, followed = true.
 *                                      Otherwise flow.speed and PARTICLE_GAP, followed = false.
 * The overlay still widens the gap on very long paths (MAX_PARTICLES) and applies its global caps after this.
 */

const BASE_BPS = 10e6;
const DECADES = 4;
export const MIN_VELOCITY = 40;
export const MAX_VELOCITY = 120;
export const MAX_GAP = 64;
export const MIN_GAP = 24;

export function speedFraction(bps: number): number {
  if (!(bps > 0)) return 0; // also catches NaN
  const x = Math.log10(bps / BASE_BPS) / DECADES;
  return Math.min(1, Math.max(0, x));
}

export function flowVelocity(bps: number): number {
  return MIN_VELOCITY + (MAX_VELOCITY - MIN_VELOCITY) * speedFraction(bps);
}

export function flowGap(bps: number): number {
  return MAX_GAP - (MAX_GAP - MIN_GAP) * speedFraction(bps);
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
