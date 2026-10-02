import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOW, MAX_FLOWS_PER_EDGE, nextFlowId, parseFlow, readFlows, removeFlowChange, serializeFlow, setFlowChange } from '../src/anim/flows';
import { TimelineClock } from '../src/anim/clock';
import { contrastRatio, MIN_CONTRAST } from '../src/anim/contrast';
import { CANVAS_BACKGROUND, FLOW_PALETTE } from '../src/anim/palette';

describe('flow attributes', () => {
  it('round-trips a flow through its attribute value', () => {
    const flow = { id: 'a1', color: '#15803d', speed: 120, direction: 'both' as const, style: 'dash' as const, offset: 1.5, followLink: false };
    expect(parseFlow('a1', serializeFlow(flow))).toEqual(flow);
  });

  it('falls back to defaults for missing or invalid parts', () => {
    expect(parseFlow('1', 'color=red;speed=-4;dir=sideways;junk')).toEqual({ id: '1', ...DEFAULT_FLOW });
    expect(parseFlow('1', '')).toEqual({ id: '1', ...DEFAULT_FLOW });
  });

  it('rejects an invalid id', () => {
    expect(parseFlow('Bad Id', 'speed=10')).toBeNull();
    expect(parseFlow('', 'speed=10')).toBeNull();
  });

  it('reads only anim_flow_ attributes, in name order, capped', () => {
    const attrs: Record<string, string> = { cable_id: 'C1', anim_flow_2: 'speed=20', anim_flow_1: 'speed=10' };
    expect(readFlows(attrs).map((f) => [f.id, f.speed])).toEqual([['1', 10], ['2', 20]]);
    const many: Record<string, string> = {};
    for (let i = 0; i < MAX_FLOWS_PER_EDGE + 3; i++) many[`anim_flow_f${String(i).padStart(2, '0')}`] = '';
    expect(readFlows(many)).toHaveLength(MAX_FLOWS_PER_EDGE);
  });

  it('picks the next free id and builds set/remove changes', () => {
    expect(nextFlowId({ anim_flow_1: '', anim_flow_2: '' })).toBe('3');
    expect(nextFlowId({ anim_flow_2: '' })).toBe('1');
    const flow = { id: '3', ...DEFAULT_FLOW };
    expect(setFlowChange('e1', flow)).toEqual({ id: 'e1', attrs: { anim_flow_3: serializeFlow(flow) } });
    expect(removeFlowChange('e1', '3')).toEqual({ id: 'e1', attrs: { anim_flow_3: null } });
  });
});

describe('TimelineClock', () => {
  it('advances only while playing and keeps time on pause', () => {
    const c = new TimelineClock();
    c.tick(1000);
    expect(c.time).toBe(0);
    c.play();
    c.tick(1000);
    expect(c.tick(1050)).toBeCloseTo(0.05);
    c.pause();
    expect(c.tick(9000)).toBeCloseTo(0.05);
    c.play();
    c.tick(20000);
    expect(c.tick(20050)).toBeCloseTo(0.1);
  });

  it('scrubs while playing without a jump on the next tick', () => {
    const c = new TimelineClock();
    c.play();
    c.tick(0);
    c.tick(100);
    c.seek(5);
    expect(c.tick(5000)).toBe(5);
    expect(c.tick(5100)).toBeCloseTo(5.1);
  });

  it('clamps negative and invalid seeks', () => {
    const c = new TimelineClock();
    c.seek(-3);
    expect(c.time).toBe(0);
    c.seek(Number.NaN);
    expect(c.time).toBe(0);
  });
});

describe('flow palette contrast', () => {
  it.each(FLOW_PALETTE.flatMap((p) => (['light', 'dark'] as const).map((t) => [p.name, t, p.hex] as const)))(
    '%s meets 3:1 on the %s canvas',
    (_name, theme, hex) => {
      expect(contrastRatio(hex, CANVAS_BACKGROUND[theme])).toBeGreaterThanOrEqual(MIN_CONTRAST);
    },
  );
});

import { PathTable, PARTICLE_GAP, dashOffset, particleDistances } from '../src/anim/sampler';

const line = (len: number) => ({
  getTotalLength: () => len,
  getPointAtLength: (d: number) => ({ x: d, y: 0 }),
});

describe('PathTable', () => {
  it('interpolates points along the path and clamps at the ends', () => {
    const t = new PathTable(line(100));
    expect(t.at(0).x).toBeCloseTo(0);
    expect(t.at(37).x).toBeCloseTo(37, 3);
    expect(t.at(1000).x).toBeCloseTo(100);
    expect(t.at(-5).x).toBeCloseTo(0);
  });

  it('handles a zero-length path', () => {
    const t = new PathTable(line(0));
    expect(t.length).toBe(0);
    expect(t.at(5)).toEqual({ x: 0, y: 0 });
  });
});

describe('particleDistances', () => {
  const flow = { speed: 50, offset: 1 };
  it('shows nothing before the start offset', () => {
    expect(particleDistances(flow, 200, 0.5, false)).toEqual([]);
  });
  it('spaces particles by the gap and moves them at the speed', () => {
    const a = particleDistances(flow, 200, 1.2, false);
    expect(a[0]).toBeCloseTo(10);
    expect(a[1] - a[0]).toBe(PARTICLE_GAP);
    const b = particleDistances(flow, 200, 1.3, false);
    expect(b[0] - a[0]).toBeCloseTo(5);
  });
  it('mirrors distances for reverse and returns none on an empty path', () => {
    expect(particleDistances(flow, 200, 1.2, true)[0]).toBeCloseTo(190);
    expect(particleDistances(flow, 0, 5, false)).toEqual([]);
  });
  it('is a pure function of time, so scrubbing back gives the same frame', () => {
    expect(particleDistances(flow, 200, 3, false)).toEqual(particleDistances(flow, 200, 3, false));
  });
});

describe('dashOffset', () => {
  it('is 0 before the offset and moves with time', () => {
    expect(dashOffset({ speed: 10, offset: 2 }, 1, false)).toBe(0);
    expect(dashOffset({ speed: 10, offset: 2 }, 3, false)).toBe(-10);
    expect(dashOffset({ speed: 10, offset: 2 }, 3, true)).toBe(10);
  });
});

import { LEGACY_BASE_SPEED, legacyClear, migrateLegacyChange } from '../src/anim/flows';

describe('legacy single-flow attributes', () => {
  const legacy = { anim_speed: '2', anim_color: '#00AA55', anim_direction: 'both', anim_flow: 'req' };
  it('reads them as one flow with the multiplier applied', () => {
    expect(readFlows(legacy)).toEqual([{ id: 'legacy', color: '#00aa55', speed: 2 * LEGACY_BASE_SPEED, direction: 'both', style: 'particle', offset: 0, followLink: false }]);
  });
  it('accepts anim_dir and ignores an edge with no legacy attributes', () => {
    expect(readFlows({ anim_dir: 'reverse' })[0].direction).toBe('reverse');
    expect(readFlows({ anim_flow: 'req', cable_id: 'C1' })).toEqual([]);
  });
  it('migrates on edit: new flow written, old attributes removed', () => {
    const flow = readFlows(legacy)[0];
    const change = migrateLegacyChange('e1', { ...legacy, anim_flow_1: '' }, { ...flow, speed: 50 });
    expect(change.attrs).toMatchObject({ anim_speed: null, anim_color: null, anim_direction: null });
    expect(Object.keys(change.attrs)).toContain('anim_flow_2');
    expect(change.attrs.anim_flow_2).toContain('speed=50');
    expect(legacyClear({ anim_speed: '1' })).toEqual({ anim_speed: null });
  });
});

import { MAX_PARTICLES } from '../src/anim/sampler';

describe('hostile input limits', () => {
  it('caps particles on a huge path and the sample table size', () => {
    let calls = 0;
    const huge = { getTotalLength: () => 1e9, getPointAtLength: (d: number) => (calls++, { x: d, y: 0 }) };
    const table = new PathTable(huge);
    expect(calls).toBeLessThanOrEqual(4096);
    expect(table.at(5e8).x).toBeGreaterThan(0);
    expect(particleDistances({ speed: 10, offset: 0 }, 1e9, 1, false).length).toBeLessThanOrEqual(MAX_PARTICLES + 1);
  });
  it('does not sample a zero-length path', () => {
    let calls = 0;
    new PathTable({ getTotalLength: () => 0, getPointAtLength: () => (calls++, { x: 0, y: 0 }) });
    expect(calls).toBe(0);
  });
  it('rejects the reserved legacy id as a stored flow id', () => {
    expect(parseFlow('legacy', 'speed=10')).toBeNull();
  });
  it('caps a clock step so a hidden tab does not leap', () => {
    const c = new TimelineClock();
    c.play();
    c.tick(0);
    expect(c.tick(60_000)).toBeCloseTo(0.1);
  });
});

describe('follow=link', () => {
  const flow = { id: 'a1', color: '#15803d', speed: 120, direction: 'both' as const, style: 'dash' as const, offset: 1.5, followLink: true };
  it('serialises as a trailing key and round-trips', () => {
    expect(serializeFlow(flow)).toBe('color=#15803d;speed=120;dir=both;style=dash;offset=1.5;follow=link');
    expect(parseFlow('a1', serializeFlow(flow))).toEqual(flow);
  });
  it('leaves the stored value of a flow without it byte-for-byte unchanged', () => {
    expect(serializeFlow({ ...flow, followLink: false })).toBe('color=#15803d;speed=120;dir=both;style=dash;offset=1.5');
    expect(serializeFlow({ id: '1', ...DEFAULT_FLOW })).toBe('color=#2563eb;speed=80;dir=forward;style=particle;offset=0');
  });
  it('is stable: serialise, parse, serialise gives the same text', () => {
    const once = serializeFlow(flow);
    expect(serializeFlow(parseFlow('a1', once)!)).toBe(once);
  });
  it('defaults to off, and reads only the exact value "link"', () => {
    expect(parseFlow('1', 'speed=10')!.followLink).toBe(false);
    expect(parseFlow('1', 'follow=link')!.followLink).toBe(true);
    expect(parseFlow('1', 'follow= link ')!.followLink).toBe(true);
    for (const v of ['', 'yes', 'LINK', 'true', 'links']) expect(parseFlow('1', `follow=${v}`)!.followLink).toBe(false);
  });
  it('is read from the key in any position', () => {
    expect(parseFlow('1', 'follow=link;speed=33')).toMatchObject({ followLink: true, speed: 33 });
  });
  it('is ignored by a parser that predates it (unknown keys are skipped, stored speed kept)', () => {
    // Emulates the previous build's loop: it only acts on known keys.
    const old = (value: string) => {
      const out: Record<string, string> = {};
      for (const part of value.split(';')) {
        const eq = part.indexOf('=');
        if (eq < 0) continue;
        const key = part.slice(0, eq).trim();
        if (['color', 'speed', 'offset', 'dir', 'style'].includes(key)) out[key] = part.slice(eq + 1).trim();
      }
      return out;
    };
    expect(old(serializeFlow(flow))).toEqual(old(serializeFlow({ ...flow, followLink: false })));
  });
  it('is carried by set and read changes', () => {
    const change = setFlowChange('e1', flow);
    expect(change.attrs.anim_flow_a1).toContain('follow=link');
    expect(readFlows({ anim_flow_a1: change.attrs.anim_flow_a1 as string })[0].followLink).toBe(true);
  });
  it('is off for a legacy flow', () => {
    expect(readFlows({ anim_speed: '2' })[0].followLink).toBe(false);
  });
});
