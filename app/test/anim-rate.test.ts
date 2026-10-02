import { describe, expect, it } from 'vitest';
import { PARTICLE_GAP } from '../src/anim/sampler';
import { DEFAULT_FLOW } from '../src/anim/flows';
import { effectiveFlowRate, flowGap, flowVelocity, speedFraction } from '../src/anim/rate';

const flow = { id: '1', ...DEFAULT_FLOW, speed: 77 };

describe('speedFraction', () => {
  it('maps 10 Mbps to 0 and 100 Gbps to 1 on a log scale', () => {
    expect(speedFraction(10e6)).toBeCloseTo(0, 12);
    expect(speedFraction(100e6)).toBeCloseTo(0.25, 12);
    expect(speedFraction(1e9)).toBeCloseTo(0.5, 12);
    expect(speedFraction(10e9)).toBeCloseTo(0.75, 12);
    expect(speedFraction(100e9)).toBeCloseTo(1, 12);
  });
  it('clamps below and above the range', () => {
    expect(speedFraction(1)).toBe(0);
    expect(speedFraction(1e3)).toBe(0);
    expect(speedFraction(400e9)).toBe(1);
    expect(speedFraction(1e15)).toBe(1);
  });
  it('is 0 for invalid input rather than NaN', () => {
    for (const v of [0, -5, Number.NaN, -Infinity]) expect(speedFraction(v)).toBe(0);
    expect(speedFraction(Infinity)).toBe(1);
  });
  it('is monotonic and bounded', () => {
    let prev = -1;
    for (let e = 0; e <= 16; e += 0.25) {
      const x = speedFraction(10 ** e);
      expect(x).toBeGreaterThanOrEqual(prev);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      prev = x;
    }
  });
});

describe('flowVelocity and flowGap', () => {
  it('runs 10 to 50 px/s and 60 to 30 px gap across the range', () => {
    expect(flowVelocity(10e6)).toBeCloseTo(10);
    expect(flowVelocity(100e9)).toBeCloseTo(50);
    expect(flowGap(10e6)).toBeCloseTo(60);
    expect(flowGap(100e9)).toBeCloseTo(30);
  });
  it('passes through the calibrated knots', () => {
    const v: [number, number][] = [[100e6, 13], [200e6, 20], [400e6, 41], [1e9, 45]];
    for (const [b, x] of v) expect(flowVelocity(b)).toBeCloseTo(x);
    const g: [number, number][] = [[100e6, 52], [200e6, 34], [400e6, 32], [1e9, 32]];
    for (const [b, x] of g) expect(flowGap(b)).toBeCloseTo(x);
  });
  it('clamps outside the knots', () => {
    expect(flowVelocity(1e3)).toBe(10);
    expect(flowVelocity(1e15)).toBe(50);
    expect(flowGap(1e3)).toBe(60);
    expect(flowGap(1e15)).toBe(30);
  });
  it('never slows down or widens the gap as speed rises', () => {
    let pv = -Infinity;
    let pg = Infinity;
    for (let e = 6; e <= 12; e += 0.05) {
      const v = flowVelocity(10 ** e);
      const g = flowGap(10 ** e);
      expect(v).toBeGreaterThanOrEqual(pv);
      expect(g).toBeLessThanOrEqual(pg);
      pv = v;
      pg = g;
    }
  });
  it('is bounded for any input', () => {
    for (const v of [0, -1, Number.NaN, 1, 1e20, Infinity]) {
      expect(flowVelocity(v)).toBeGreaterThanOrEqual(10);
      expect(flowVelocity(v)).toBeLessThanOrEqual(50);
      expect(flowGap(v)).toBeGreaterThanOrEqual(30);
      expect(flowGap(v)).toBeLessThanOrEqual(60);
    }
  });
  it('is pure: same input, same output', () => {
    expect(flowVelocity(2.5e9)).toBe(flowVelocity(2.5e9));
    expect(flowGap(2.5e9)).toBe(flowGap(2.5e9));
  });
});

describe('effectiveFlowRate', () => {
  it('uses the stored speed and the default gap when the flow does not follow the link', () => {
    expect(effectiveFlowRate(flow, { link_speed: '10 Gbps', link_speed_bps: '10000000000' })).toEqual({ speed: 77, gap: PARTICLE_GAP, followed: false });
  });
  it('uses the link-speed mapping when following and the edge has a parseable speed', () => {
    const r = effectiveFlowRate({ ...flow, followLink: true }, { link_speed: '10 Gbps' });
    expect(r.followed).toBe(true);
    expect(r.speed).toBeCloseTo(flowVelocity(10e9));
    expect(r.gap).toBeCloseTo(flowGap(10e9));
  });
  it('recomputes from the text, not from a stale bps attribute', () => {
    const r = effectiveFlowRate({ ...flow, followLink: true }, { link_speed: '10 Mbps', link_speed_bps: '100000000000' });
    expect(r.speed).toBeCloseTo(10);
  });
  it('falls back to the stored speed when following but the edge has no or unparseable speed', () => {
    const f = { ...flow, followLink: true };
    const cases: Record<string, string>[] = [{},{ link_speed: 'fast' }, { link_speed: '1000' }, { link_speed_bps: 'abc' }];
    for (const attrs of cases) {
      expect(effectiveFlowRate(f, attrs)).toEqual({ speed: 77, gap: PARTICLE_GAP, followed: false });
    }
  });
  it('orders faster links faster and denser', () => {
    const f = { ...flow, followLink: true };
    const slow = effectiveFlowRate(f, { link_speed: '100 Mbps' });
    const fast = effectiveFlowRate(f, { link_speed: '100 Gbps' });
    expect(fast.speed).toBeGreaterThan(slow.speed);
    expect(fast.gap).toBeLessThan(slow.gap);
  });
});
