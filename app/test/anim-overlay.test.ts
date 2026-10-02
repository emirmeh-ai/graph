import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay } from '../src/anim/overlay';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

/** Just the parts of the engine the overlay reads; the SVG probe has no layout in jsdom, so it is stubbed in beforeEach. */
function fakeEngine() {
  const listeners = new Set<(e: EngineEvent) => void>();
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const state = { cells: [] as CellInfo[], paths: [] as EdgePath[] };
  const engine = {
    overlayHost: () => host,
    getCells: () => state.cells,
    edgePaths: () => state.paths,
    subscribe: (l: (e: EngineEvent) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  return { engine, host, state, emit };
}

const edge = (id: string, attrs: Record<string, string>): CellInfo => ({ id, kind: 'edge', label: '', attrs });

let overlay: AnimationOverlay | undefined;
afterEach(() => overlay?.dispose());


describe('AnimationOverlay', () => {
  it('draws particles for a flow and drops them when the flow is removed', () => {
    const f = fakeEngine();
    const clock = new TimelineClock();
    // A measure-less path: sample() falls back to length 0 in jsdom, so only dash flows draw here.
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;speed=50', anim_flow_2: 'style=dash;dir=both' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, clock);
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(3); // 1 + 2 (both)
    expect(overlay.flowCount()).toBe(2);

    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;speed=50' })];
    f.emit({ type: 'change' });
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(1);

    f.state.cells = [];
    f.emit({ type: 'change' });
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(0);
    expect(overlay.flowCount()).toBe(0);
  });

  it('follows a re-routed edge and keeps the clock untouched by edits', () => {
    const f = fakeEngine();
    const clock = new TimelineClock();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, clock);
    clock.seek(4);
    overlay.draw(4);
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 50 L200 50' }];
    f.emit({ type: 'geometry' });
    overlay.draw(4);
    expect(f.host.querySelector('path')!.getAttribute('d')).toBe('M0 0 L100 50 L200 50');
    f.emit({ type: 'change' });
    expect(clock.time).toBe(4);
  });

  it('skips an edge that is hidden (no path) without failing', () => {
    const f = fakeEngine();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash' })];
    f.state.paths = [];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0);
    expect(overlay.flowCount()).toBe(0);
  });

  it('hides a dash flow until its start offset', () => {
    const f = fakeEngine();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;offset=2' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(1);
    expect(f.host.querySelector('path')!.getAttribute('visibility')).toBe('hidden');
    overlay.draw(3);
    expect(f.host.querySelector('path')!.getAttribute('visibility')).toBe('visible');
  });
});

describe('AnimationOverlay link speed', () => {
  // jsdom has no path layout: give the probe a straight horizontal path of the length in its d attribute.
  const proto = (window as unknown as { SVGElement: { prototype: Record<string, unknown> } }).SVGElement.prototype;
  const saved = { len: proto.getTotalLength, at: proto.getPointAtLength };
  beforeEach(() => {
    proto.getTotalLength = function (this: Element) {
      return Number(/L(\d+)/.exec(this.getAttribute('d') ?? '')?.[1] ?? 0);
    };
    proto.getPointAtLength = (n: number) => ({ x: n, y: 0 });
  });
  afterEach(() => {
    proto.getTotalLength = saved.len;
    proto.getPointAtLength = saved.at;
  });

  const dots = (host: SVGGElement, i: number) =>
    Array.from(host.children[i].querySelectorAll('circle')).filter((c) => c.getAttribute('visibility') === 'visible');

  it('draws particle dots with radius 5.5 in the flow colour', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;speed=50;color=#15803d' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L960 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.1);
    const root = f.host.firstElementChild as SVGGElement;
    const d = dots(root as never, 0);
    expect(d.length).toBeGreaterThan(0);
    for (const c of d) {
      expect(c.getAttribute('r')).toBe('5.5');
      expect(c.getAttribute('fill')).toBe('#15803d');
    }
  });

  it('uses the link speed for velocity and dot spacing when the flow follows it, and the stored values otherwise', () => {
    const f = fakeEngine();
    f.state.cells = [
      edge('a', { anim_flow_1: 'style=particle;speed=50;follow=link', link_speed: '100 Gbps' }),
      edge('b', { anim_flow_1: 'style=particle;speed=50', link_speed: '100 Gbps' }),
      edge('c', { anim_flow_1: 'style=particle;speed=50;follow=link', link_speed: '10 Mbps' }),
      edge('d', { anim_flow_1: 'style=particle;speed=50;follow=link' }),
    ];
    f.state.paths = ['a', 'b', 'c', 'd'].map((id) => ({ id, d: 'M0 0 L960 0' }));
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.1);
    const root = f.host.firstElementChild as SVGGElement;
    const xs = (i: number) => dots(root as never, i).map((c) => Number(c.getAttribute('cx')));
    // 100 Gbps: gap 24, 120 px/s -> 40 dots, first at 12.
    expect(dots(root as never, 0)).toHaveLength(40);
    expect(xs(0)[0]).toBeCloseTo(12, 1);
    // Not following: stored speed 50, default gap 48 -> 20 dots, first at 5.
    expect(dots(root as never, 1)).toHaveLength(20);
    expect(xs(1)[0]).toBeCloseTo(5, 1);
    // 10 Mbps: gap 64, 40 px/s -> 15 dots, first at 4.
    expect(dots(root as never, 2)).toHaveLength(15);
    expect(xs(2)[0]).toBeCloseTo(4, 1);
    // Follows a link that has no speed: falls back to the stored values.
    expect(dots(root as never, 3)).toHaveLength(20);
    expect(xs(3)[0]).toBeCloseTo(5, 1);
  });

  it('re-reads the link speed on a user change but keeps drawing on a derived one', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;follow=link', link_speed: '10 Mbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L960 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0);
    const root = f.host.firstElementChild as SVGGElement;
    expect(dots(root as never, 0)).toHaveLength(15);
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;follow=link', link_speed: '100 Gbps' })];
    f.emit({ type: 'change', derived: true });
    overlay.draw(0);
    expect(dots(root as never, 0)).toHaveLength(15); // derived changes never edit attributes
    f.emit({ type: 'change' });
    overlay.draw(0);
    expect(dots(root as never, 0)).toHaveLength(40);
  });

  it('keeps the per-flow cap of 200 dots on a very long fast path', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;follow=link;dir=both', link_speed: '400 Gbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L100000' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0);
    const root = f.host.firstElementChild as SVGGElement;
    expect(dots(root as never, 0).length).toBeLessThanOrEqual(401);
    expect(dots(root as never, 0).length).toBeGreaterThan(300);
  });

  const labels = (host: SVGGElement, i = 0) =>
    Array.from(host.children[i].querySelectorAll('text')).filter((t) => t.getAttribute('visibility') === 'visible');

  it('puts the speed text on a few dots: one on a short path, two on a long one, moving with their dot', () => {
    const f = fakeEngine();
    f.state.cells = [
      edge('short', { anim_flow_1: 'style=particle;speed=50;color=#15803d', link_speed: '10 Gbps' }),
      edge('long', { anim_flow_1: 'style=particle;speed=50;color=#15803d', link_speed: '10 Gbps' }),
    ];
    f.state.paths = [
      { id: 'short', d: 'M0 0 L120' },
      { id: 'long', d: 'M0 0 L400' },
    ];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const root = f.host.firstElementChild as SVGGElement;
    for (const t of [0.1, 0.7, 1.3, 2.9, 5.5]) {
      overlay.draw(t);
      expect(labels(root, 0).length).toBe(1);
      expect(labels(root, 1).length).toBe(2);
    }
    overlay.draw(1.3);
    const [a, b] = labels(root, 1);
    expect(a.textContent).toBe('10 Gbps');
    expect(a.getAttribute('font-size')).toBe('9');
    expect(a.getAttribute('text-anchor')).toBe('middle');
    expect(a.getAttribute('dy')).toBe('-9.5');
    expect(a.getAttribute('style')).toContain('--font-mono');
    expect(a.getAttribute('aria-hidden')).toBe('true');
    expect(a.getAttribute('pointer-events')).toBe('none');
    expect(a.getAttribute('transform')).toBeNull();
    expect(a.getAttribute('stroke')).toBeNull();
    // Each label sits exactly on one of the visible dots.
    const dotXs = dots(root as never, 1).map((c) => c.getAttribute('cx'));
    expect(dotXs).toContain(a.getAttribute('x'));
    expect(dotXs).toContain(b.getAttribute('x'));
    expect(a.getAttribute('x')).not.toBe(b.getAttribute('x'));
    expect(overlay.isLabelled('short')).toBe(true);
  });

  it('sizes the label count by text width so labels never overlap', () => {
    const f = fakeEngine();
    f.state.cells = [
      edge('wide150', { anim_flow_1: 'style=particle;speed=50', link_speed: '2000 Mbps' }),
      edge('wide400', { anim_flow_1: 'style=particle;speed=50', link_speed: '2000 Mbps' }),
      edge('narrow100', { anim_flow_1: 'style=particle;speed=50', link_speed: '20 Mbps' }),
    ];
    f.state.paths = [
      { id: 'wide150', d: 'M0 0 L150' },
      { id: 'wide400', d: 'M0 0 L400' },
      { id: 'narrow100', d: 'M0 0 L100' },
    ];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const root = f.host.firstElementChild as SVGGElement;
    for (const t of [0.1, 0.5, 1.3, 2.9, 5.5, 8.1]) {
      overlay.draw(t);
      expect(labels(root, 0).length).toBe(1);
      const two = labels(root, 1).map((l) => Number(l.getAttribute('x')));
      expect(two.length).toBe(2);
      expect(Math.abs(two[1] - two[0])).toBeGreaterThanOrEqual(9 * 0.6 * 9 + 40);
      expect(labels(root, 2).length).toBe(1);
    }
  });

  it('keeps the same dot labelled as it moves', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;speed=50', link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const root = f.host.firstElementChild as SVGGElement;
    overlay.draw(1);
    const x0 = labels(root).map((t) => Number(t.getAttribute('x')));
    overlay.draw(1.2); // 10 px further
    const x1 = labels(root).map((t) => Number(t.getAttribute('x')));
    expect(x1.length).toBe(x0.length);
    for (const x of x0) expect(x1.some((y) => Math.abs(y - x - 10) < 0.2)).toBe(true);
  });

  it('colours the text like the flow, adjusted for contrast on the theme, and the dots keep the exact colour', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;color=#fde047', link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400' }];
    let theme: 'light' | 'dark' = 'light';
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock(), () => theme);
    const root = f.host.firstElementChild as SVGGElement;
    overlay.draw(0.5);
    expect(labels(root)[0].getAttribute('fill')).not.toBe('#fde047'); // pale yellow is darkened on white
    expect(dots(root as never, 0)[0].getAttribute('fill')).toBe('#fde047');
    theme = 'dark';
    overlay.draw(0.5);
    expect(labels(root)[0].getAttribute('fill')).toBe('#fde047');
  });

  it('draws no labels without a link speed or a particle flow', () => {
    const f = fakeEngine();
    f.state.cells = [
      edge('nospeed', { anim_flow_1: 'style=particle' }),
      edge('noflow', { link_speed: '1 Gbps' }),
      edge('dash', { anim_flow_1: 'style=dash', link_speed: '1 Gbps' }),
    ];
    f.state.paths = ['nospeed', 'noflow', 'dash'].map((id) => ({ id, d: 'M0 0 L400' }));
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.5);
    expect(f.host.querySelectorAll('text').length).toBe(0);
    for (const id of ['nospeed', 'noflow', 'dash']) expect(overlay.isLabelled(id)).toBe(false);
  });

  it('labels both directions of a two-way flow and notifies when the labelled set changes', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;dir=both', link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const root = f.host.firstElementChild as SVGGElement;
    let calls = 0;
    overlay.onLabelledChange = () => calls++;
    overlay.draw(0.5);
    expect(labels(root).length).toBeGreaterThanOrEqual(2);
    expect(labels(root).length).toBeLessThanOrEqual(4);
    expect(calls).toBe(1);
    overlay.draw(0.6);
    expect(calls).toBe(1);
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;dir=both' })];
    f.emit({ type: 'change' });
    overlay.draw(0.6);
    expect(labels(root).length).toBe(0);
    expect(overlay.isLabelled('a')).toBe(false);
    expect(calls).toBe(2);
  });

  it('caps text nodes at 300 across flows', () => {
    const f = fakeEngine();
    f.state.cells = Array.from({ length: 400 }, (_, i) => edge(`e${i}`, { anim_flow_1: 'style=particle', link_speed: '1 Gbps' }));
    f.state.paths = f.state.cells.map((c) => ({ id: c.id, d: 'M0 0 L400' }));
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.5);
    const visible = Array.from(f.host.querySelectorAll('text')).filter((t) => t.getAttribute('visibility') === 'visible');
    expect(visible.length).toBe(300);
  });

  it('sets hostile speed text as text only', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle', link_speed: '<img src=x onerror=alert(1)>' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.5);
    expect(f.host.querySelector('img')).toBeNull();
    expect(f.host.querySelector('text')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });
});
