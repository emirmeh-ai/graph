import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOW, MAX_FLOWS_PER_EDGE, nextFlowId, parseFlow, readFlows, removeFlowChange, serializeFlow, setFlowChange } from '../src/anim/flows';
import { TimelineClock } from '../src/anim/clock';
import { contrastRatio, MIN_CONTRAST } from '../src/anim/contrast';
import { CANVAS_BACKGROUND, FLOW_PALETTE } from '../src/anim/palette';

describe('flow attributes', () => {
  it('round-trips a flow through its attribute value', () => {
    const flow = { id: 'a1', color: '#15803d', speed: 120, direction: 'both' as const, style: 'dash' as const, offset: 1.5 };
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
    expect(c.tick(1500)).toBeCloseTo(0.5);
    c.pause();
    expect(c.tick(9000)).toBeCloseTo(0.5);
    c.play();
    c.tick(20000);
    expect(c.tick(20250)).toBeCloseTo(0.75);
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
