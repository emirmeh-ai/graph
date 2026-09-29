import { describe, expect, it } from 'vitest';
import { JumpConnectorShape } from '../src/engine/JumpConnectorShape';

const P = (x: number, y: number) => ({ x, y }) as never;

function fakeCanvas() {
  const calls: unknown[][] = [];
  const rec = (name: string) => (...a: unknown[]) => void calls.push([name, ...a]);
  const c = new Proxy(
    {},
    { get: (_, name: string) => (name === 'pointerEventsValue' ? undefined : rec(name)) },
  );
  return { c: c as never, calls };
}

function fakeState(self: unknown[], earlier: unknown[][], later: unknown[][] = []) {
  const states = new Map<object, unknown>();
  const edge = (abs: unknown[]) => ({ cell: { isEdge: () => true }, absolutePoints: abs });
  const vertex = { cell: { isEdge: () => false }, absolutePoints: [] };
  states.set(vertex.cell, vertex);
  for (const e of earlier) { const s = edge(e); states.set(s.cell, s); }
  const me = edge(self);
  states.set(me.cell, me);
  for (const e of later) { const s = edge(e); states.set(s.cell, s); }
  const state = me as Record<string, unknown>;
  state.view = { states };
  return state;
}

function shape(style: Record<string, unknown>, state: unknown) {
  const s = new JumpConnectorShape([], '#000', 1);
  (s as unknown as { style: unknown }).style = style;
  (s as unknown as { state: unknown }).state = state;
  return s;
}

const H = [P(0, 50), P(100, 50)];
const V = [P(50, 0), P(50, 100)];

describe('JumpConnectorShape.paintLine', () => {
  it('hops over an earlier edge', () => {
    const { c, calls } = fakeCanvas();
    shape({ jumpStyle: 'arc', jumpSize: 6 }, fakeState(H, [V])).paintLine(c, H, false);
    expect(calls.map((x) => x[0])).toEqual(['begin', 'moveTo', 'lineTo', 'quadTo', 'lineTo', 'stroke']);
    expect(calls[2]).toEqual(['lineTo', 44, 50]);
    expect(calls[3]).toContain(56);
  });

  it('does not hop over a later edge (that edge hops instead)', () => {
    const { c, calls } = fakeCanvas();
    shape({ jumpStyle: 'arc' }, fakeState(H, [], [V])).paintLine(c, H, false);
    expect(calls.some((x) => x[0] === 'quadTo')).toBe(false);
  });

  it('uses a default size of 6 when jumpSize is absent', () => {
    const { c, calls } = fakeCanvas();
    shape({ jumpStyle: 'gap' }, fakeState(H, [V])).paintLine(c, H, false);
    expect(calls).toContainEqual(['lineTo', 44, 50]);
    expect(calls).toContainEqual(['moveTo', 56, 50]);
  });

  it('falls back to the plain line without jumpStyle', () => {
    const { c, calls } = fakeCanvas();
    shape({}, fakeState(H, [V])).paintLine(c, H, false);
    expect(calls.some((x) => x[0] === 'quadTo')).toBe(false);
    expect(calls.map((x) => x[0])).toEqual(['begin', 'moveTo', 'lineTo', 'stroke']);
    expect(calls[2]).toEqual(['lineTo', 100, 50]);
  });
});
