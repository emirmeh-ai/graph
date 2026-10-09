import { afterEach, describe, expect, it } from 'vitest';
import { CAUSAL_PAUSE, planCausal } from '../src/anim/causal';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay } from '../src/anim/overlay';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

const e = (id: string, from: string, to: string, duration = 1) => ({ id, from, to, duration });

describe('planCausal', () => {
  it('starts a chain one edge after the other', () => {
    const plan = planCausal([e('ab', 'a', 'b', 2), e('bc', 'b', 'c', 3)]);
    expect(plan.start.get('ab')).toBe(0);
    expect(plan.start.get('bc')).toBe(2);
    expect(plan.cycle).toBe(5 + CAUSAL_PAUSE);
  });

  it('starts every edge out of a source together, and waits for the slowest edge into a shape', () => {
    const plan = planCausal([e('ab', 'a', 'b', 1), e('ac', 'a', 'c', 4), e('bd', 'b', 'd', 1), e('cd', 'c', 'd', 1), e('de', 'd', 'e', 1)]);
    expect(plan.start.get('ab')).toBe(0);
    expect(plan.start.get('ac')).toBe(0);
    expect(plan.start.get('bd')).toBe(1);
    expect(plan.start.get('cd')).toBe(4);
    expect(plan.start.get('de')).toBe(5); // d is ready when the later of its two feeds has arrived
  });

  it('starts separate parts of the diagram at the same moment', () => {
    const plan = planCausal([e('ab', 'a', 'b'), e('xy', 'x', 'y')]);
    expect(plan.start.get('ab')).toBe(0);
    expect(plan.start.get('xy')).toBe(0);
  });

  it('copes with a loop: every edge gets a finite start and the cycle is finite', () => {
    const plan = planCausal([e('ab', 'a', 'b'), e('bc', 'b', 'c'), e('ca', 'c', 'a'), e('self', 'a', 'a')]);
    for (const id of ['ab', 'bc', 'ca', 'self']) expect(Number.isFinite(plan.start.get(id))).toBe(true);
    expect(plan.start.get('ab')).toBe(0);
    expect(plan.start.get('bc')).toBe(1);
    expect(plan.cycle).toBeGreaterThan(1);
  });

  it('starts a loop from the side nothing else feeds, not from an unrelated shape that was seen first', () => {
    // C is listed first but only plays after the A-B loop has handed over; starting C at 0 would break the order.
    const plan = planCausal([e('cd', 'c', 'd'), e('ab', 'a', 'b'), e('ba', 'b', 'a'), e('bc', 'b', 'c')]);
    expect(plan.start.get('ab')).toBe(0);
    expect(plan.start.get('bc')).toBe(1);
    expect(plan.start.get('cd')).toBe(2);
  });

  it('does not let an edge from a shape to itself hold that shape back', () => {
    const plan = planCausal([e('bc', 'b', 'c'), e('ab', 'a', 'b'), e('aa', 'a', 'a'), e('xa', 'x', 'a')]);
    expect(plan.start.get('xa')).toBe(0);
    expect(plan.start.get('ab')).toBe(1); // after x has fed a, not forced early
    expect(plan.start.get('bc')).toBe(2);
  });

  it('starts parallel edges between the same two shapes together, and a long chain does not overflow', () => {
    const twin = planCausal([e('one', 'a', 'b', 2), e('two', 'a', 'b', 3), e('next', 'b', 'c')]);
    expect(twin.start.get('one')).toBe(0);
    expect(twin.start.get('two')).toBe(0);
    expect(twin.start.get('next')).toBe(3);
    const long = planCausal(Array.from({ length: 5000 }, (_, i) => e(`e${i}`, `n${i}`, `n${i + 1}`, 0.5)));
    expect(long.start.get('e4999')).toBe(2499.5);
  });

  it('gives the same plan for the same input, and a sane one for nothing or for bad durations', () => {
    const edges = [e('ab', 'a', 'b'), e('bc', 'b', 'c')];
    expect([...planCausal(edges).start]).toEqual([...planCausal(edges).start]);
    expect(planCausal([]).cycle).toBeGreaterThanOrEqual(1);
    const odd = planCausal([e('x', 'a', 'b', NaN), e('y', 'b', 'c', -3)]);
    expect(Number.isFinite(odd.cycle)).toBe(true);
    expect(odd.start.get('y')).toBe(0);
  });
});

/** Just the parts of the engine the overlay reads; the SVG probe has no layout in jsdom, so dash flows are used. */
function fakeEngine() {
  const listeners = new Set<(ev: EngineEvent) => void>();
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const state = { cells: [] as CellInfo[], paths: [] as EdgePath[], doc: {} as Record<string, string> };
  const engine = {
    overlayHost: () => host,
    getCells: () => state.cells,
    edgePaths: () => state.paths,
    documentAttr: (n: string) => state.doc[n] ?? null,
    subscribe: (l: (ev: EngineEvent) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { engine, host, state, emit: (ev: EngineEvent) => listeners.forEach((l) => l(ev)) };
}
const edge = (id: string, source: string, target: string, attrs: Record<string, string> = { anim_flow_1: 'style=dash' }): CellInfo => ({ id, kind: 'edge', label: '', attrs, source, target });

let overlay: AnimationOverlay | undefined;
afterEach(() => overlay?.dispose());

describe('AnimationOverlay in causal mode', () => {
  const setup = (mode?: string) => {
    const f = fakeEngine();
    if (mode) f.state.doc.anim_mode = mode;
    f.state.cells = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c')];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }, { id: 'e2', d: 'M100 0 L200 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const shown = (t: number) => {
      overlay!.draw(t);
      const groups = [...f.host.querySelectorAll('g[data-anim-overlay] > g')];
      return groups.map((g) => g.querySelector('path')!.getAttribute('visibility'));
    };
    return { f, shown };
  };

  it('plays everything at once in continuous mode', () => {
    const { shown } = setup();
    expect(overlay!.flowMode).toBe('continuous');
    expect(shown(0.5)).toEqual(['visible', 'visible']);
    expect(shown(7)).toEqual(['visible', 'visible']);
  });

  it('runs the waves one after the other and starts over after the pause', () => {
    const { shown } = setup('causal');
    expect(overlay!.flowMode).toBe('causal');
    // Each dash edge has no measured path here, so a wave takes the default second: e1 at 0 to 1, e2 at 1 to 2, cycle 3.
    expect(shown(0.5)).toEqual(['visible', 'hidden']);
    expect(shown(1.5)).toEqual(['hidden', 'visible']);
    expect(shown(2.5)).toEqual(['hidden', 'hidden']); // the pause
    expect(shown(3.5)).toEqual(['visible', 'hidden']); // the next cycle
  });

  it('switches when the document attribute changes, and ignores the flows own start offset', () => {
    const { f, shown } = setup();
    f.state.cells = [edge('e1', 'a', 'b', { anim_flow_1: 'style=dash;offset=5' }), edge('e2', 'b', 'c')];
    f.emit({ type: 'change' });
    expect(shown(0.5)).toEqual(['hidden', 'visible']); // continuous: e1 waits for its offset
    f.state.doc.anim_mode = 'causal';
    f.emit({ type: 'change' });
    expect(shown(0.5)).toEqual(['visible', 'hidden']); // causal: the plan starts it
    delete f.state.doc.anim_mode;
    f.emit({ type: 'change' });
    expect(shown(0.5)).toEqual(['hidden', 'visible']);
  });
});

describe('causal waves with measured paths', () => {
  // jsdom has no path layout: give the probe a straight horizontal path of the length in its d attribute.
  const proto = (window as unknown as { SVGElement: { prototype: Record<string, unknown> } }).SVGElement.prototype;
  const saved = { len: proto.getTotalLength, at: proto.getPointAtLength };
  const stub = () => {
    proto.getTotalLength = function (this: Element) {
      return Number(/L(\d+)/.exec(this.getAttribute('d') ?? '')?.[1] ?? 0);
    };
    proto.getPointAtLength = (n: number) => ({ x: n, y: 0 });
  };
  afterEach(() => {
    proto.getTotalLength = saved.len;
    proto.getPointAtLength = saved.at;
  });

  const make = (mode: string | undefined) => {
    stub();
    const f = fakeEngine();
    if (mode) f.state.doc.anim_mode = mode;
    // 400 px at 80 px/s: the wave takes (400 + 48) / 80 = 5.6 s, rounded to 5.6.
    f.state.cells = [edge('e1', 'a', 'b', { anim_flow_1: 'style=particle;speed=80' }), edge('e2', 'b', 'c', { anim_flow_1: 'style=particle;speed=80' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L400 0' }, { id: 'e2', d: 'M0 0 L400 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    /** Furthest visible dot of each edge, in path px from its start (null when none shows). */
    const reach = (t: number) => {
      overlay!.draw(t);
      return [...f.host.querySelectorAll('g[data-anim-overlay] > g')].map((g) => {
        const xs = [...g.querySelectorAll('circle')].filter((c) => c.getAttribute('visibility') === 'visible').map((c) => Number(c.getAttribute('cx')));
        return xs.length ? Math.max(...xs) : null;
      });
    };
    return { f, reach };
  };

  it('draws a front that moves along the edge instead of the whole train at once', () => {
    const { reach } = make('causal');
    const early = reach(1)[0]!; // 80 px in
    const later = reach(3)[0]!; // 240 px in
    expect(early).toBeLessThanOrEqual(80);
    expect(later).toBeGreaterThan(early);
    expect(later).toBeLessThanOrEqual(240);
    expect(reach(1)[1]).toBeNull(); // the next edge has not started
  });

  it('passes the wave on only when the first edge is done, then pauses and repeats', () => {
    const { reach } = make('causal');
    expect(reach(4)[1]).toBeNull();
    expect(reach(6)[0]).toBeNull(); // first edge done at 5.6
    expect(reach(6)[1]).not.toBeNull(); // second one running
    expect(reach(5.6 * 2 + 0.5)[1]).toBeNull(); // pause: the cycle is 5.6 + 5.6 + 1
    expect(reach(5.6 * 2 + 1 + 1)[0]).not.toBeNull(); // the next cycle
  });

  it('keeps the plan still while the paths change a little (a shape being dragged)', () => {
    const { f, reach } = make('causal');
    reach(1);
    f.state.paths = [{ id: 'e1', d: 'M0 0 L401 0' }, { id: 'e2', d: 'M0 0 L401 0' }];
    f.emit({ type: 'geometry' });
    expect(reach(6)[1]).not.toBeNull(); // still the same cycle, still the second edge's turn
  });

  it('plays the whole train from the start in continuous mode', () => {
    const { reach } = make(undefined);
    expect(reach(1)[0]).toBeGreaterThan(300); // dots are spread over the whole edge
  });
});

describe('the mode in the document', () => {
  it('survives deleting the first layer, and renaming one', () => {
    const engine = new MaxGraphEngine();
    engine.setDocumentAttr('anim_mode', 'causal');
    const second = engine.addLayer('Second');
    expect(engine.documentAttr('anim_mode')).toBe('causal');
    const first = engine.listLayers()[0]!.id;
    expect(engine.removeLayer(first)).toEqual({ ok: true }); // the layer that went was the first, the one that carried it before
    expect(engine.documentAttr('anim_mode')).toBe('causal');
    engine.renameLayer(second, 'Renamed');
    expect(engine.documentAttr('anim_mode')).toBe('causal');
    engine.setDocumentAttr('anim_mode', null);
    expect(engine.documentAttr('anim_mode')).toBeNull();
    engine.destroy();
  });

  let engine: MaxGraphEngine;
  afterEach(() => engine?.destroy());

  it('is saved in the file, restored on load, and undone like any edit', () => {
    engine = new MaxGraphEngine();
    expect(engine.documentAttr('anim_mode')).toBeNull();
    engine.setDocumentAttr('anim_mode', 'causal');
    expect(engine.documentAttr('anim_mode')).toBe('causal');
    const xml = engine.serialize();
    expect(xml).toMatch(/<object id="1"[^>]*anim_mode="causal"/);
    engine.destroy();
    engine = new MaxGraphEngine();
    engine.load(xml);
    expect(engine.documentAttr('anim_mode')).toBe('causal');
    expect(engine.listLayers()).toHaveLength(1); // the layer is still a layer
    engine.setDocumentAttr('anim_mode', null);
    expect(engine.documentAttr('anim_mode')).toBeNull();
    expect(engine.serialize()).not.toMatch(/anim_mode/);
    engine.undo();
    expect(engine.documentAttr('anim_mode')).toBe('causal');
  });

  it('does nothing, and records no edit, when the value is already set', () => {
    engine = new MaxGraphEngine();
    engine.setDocumentAttr('anim_mode', 'causal');
    engine.undo();
    engine.setDocumentAttr('anim_mode', null);
    expect(engine.canUndo()).toBe(false);
  });
});
