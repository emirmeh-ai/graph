import { describe, expect, it } from 'vitest';
import { BADGE_FONT, BadgeCache, badgeFontScale, badgeSize, badgeText, flattenPath, placeBadges, type BadgeEdge } from '../src/engine/speedBadges';
import { SpeedBadgeLayer } from '../src/engine/speedBadgeLayer';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

const opts = { scale: 1, fontPx: BADGE_FONT };
const one = (e: BadgeEdge, o = {}) => placeBadges([e], { ...opts, ...o })[0];
const line = (len: number) => `M0 0 L${len} 0`;

describe('placeBadges', () => {
  it('puts a badge at the middle of a long clear edge', () => {
    const b = one({ id: 'a', d: line(400), text: '10 Gbps' });
    expect(b.fraction).toBe(0.5);
    expect(b.x).toBeCloseTo(200, 3);
    expect(b.y).toBeCloseTo(0, 3);
  });

  it('starts at 0.3 when the edge has a label at its midpoint', () => {
    const b = one({ id: 'a', d: line(400), text: '10 Gbps', label: 'uplink' });
    expect(b.fraction).toBe(0.3);
    // The badge box and the label box do not overlap.
    const labelRight = 200 - (6 * 6.5 + 8) / 2;
    expect(b.x + b.w / 2).toBeLessThan(labelRight + 0.001);
  });

  it('keeps clear of a line hop (a Q piece) by its radius plus 4 px', () => {
    // Hop of radius 6 at 200 along a 400 px line.
    const d = 'M0 0 L194 0 Q200 -12 206 0 L400 0';
    const b = one({ id: 'a', d, text: '10 Gbps' });
    expect(b.fraction).not.toBe(0.5);
    const half = b.w / 2 + 4;
    const lo = b.x - half;
    const hi = b.x + half;
    expect(hi <= 194 - 4 || lo >= 206 + 4).toBe(true);
  });

  it('avoids a bend: a candidate whose window holds a corner loses to a straight one', () => {
    // Corner at x=200 (the midpoint) of an L-shaped path.
    const d = 'M0 0 L200 0 L200 300';
    const b = one({ id: 'a', d, text: '1 Gbps' });
    const total = 500;
    const s = total * b.fraction;
    expect(Math.abs(s - 200)).toBeGreaterThan(b.w / 2 + 4 - 0.001);
  });

  it('never hides a badge on a short edge: the least-bad (centred) spot is used', () => {
    const b = one({ id: 'a', d: line(20), text: '100 Gbps' });
    expect(b.fraction).toBe(0.5);
    expect(b.x).toBeCloseTo(10, 3);
  });

  it('places a badge on a self-loop', () => {
    const d = 'M100 100 L100 40 L160 40 L160 100 L100 100';
    const b = one({ id: 'a', d, text: '10 Gbps' });
    expect(b).toBeDefined();
    expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
  });

  it('places a badge on a zero-length edge and skips an edge with no path', () => {
    const out = placeBadges(
      [
        { id: 'a', d: 'M5 5 L5 5', text: '1 Gbps' },
        { id: 'b', d: '', text: '1 Gbps' },
        { id: 'c', d: 'garbage', text: '1 Gbps' },
      ],
      opts,
    );
    // A zero-length edge still gets its badge, on its point; paths with no usable start are skipped without throwing.
    expect(out.map((b) => b.id)).toEqual(['a']);
    expect(out[0].x).toBe(5);
    expect(out[0].y).toBe(5);
  });

  it('is deterministic: input order does not matter and a rerun gives the same result', () => {
    const edges: BadgeEdge[] = [
      { id: 'e3', d: 'M0 0 L300 0', text: '10 Gbps' },
      { id: 'e1', d: 'M0 0 L300 0', text: '10 Gbps' },
      { id: 'e2', d: 'M0 0 L300 0', text: '1 Gbps' },
    ];
    const a = placeBadges(edges, opts);
    const b = placeBadges([...edges].reverse(), opts);
    expect(b).toEqual(a);
    expect(a.map((x) => x.id)).toEqual(['e1', 'e2', 'e3']);
  });

  it('does not let two badges overlap when another spot is free', () => {
    const edges: BadgeEdge[] = [
      { id: 'a', d: 'M0 0 L400 0', text: '10 Gbps' },
      { id: 'b', d: 'M0 0 L400 0', text: '10 Gbps' },
    ];
    const [a, b] = placeBadges(edges, opts);
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(a.w);
  });

  it('treats edges without text as obstacles only (soft penalty tie-break)', () => {
    const crossing: BadgeEdge[] = [
      { id: 'a', d: 'M0 0 L400 0', text: '10 Gbps' },
      { id: 'z', d: 'M200 -50 L200 50' },
    ];
    const [b] = placeBadges(crossing, opts);
    expect(b.fraction).not.toBe(0.5);
  });

  it('reuses the cached fraction while the path signature is unchanged and searches again when it changes', () => {
    const cache = new BadgeCache();
    const e: BadgeEdge = { id: 'a', d: line(400), text: '10 Gbps' };
    placeBadges([e], { ...opts, cache });
    expect(cache.searches).toBe(1);
    placeBadges([e], { ...opts, cache });
    placeBadges([e], { ...opts, cache });
    expect(cache.searches).toBe(1);
    placeBadges([{ ...e, d: line(500) }], { ...opts, cache });
    expect(cache.searches).toBe(2);
  });

  it('keeps the cached fraction across zoom (size changes) without a new search', () => {
    const cache = new BadgeCache();
    const e = { id: 'z', d: line(300), text: '10 Gbps' };
    const first = placeBadges([e], { scale: 1, fontPx: 11, cache })[0];
    const zoomed = placeBadges([e], { scale: 1.5, fontPx: 16, cache })[0];
    expect(zoomed.w).toBeGreaterThan(first.w);
    expect(zoomed.fraction).toBe(first.fraction);
    expect(cache.searches).toBe(1);
  });

  it('keeps the cached fraction during a drag (freeze) and drops entries of removed edges otherwise', () => {
    const cache = new BadgeCache();
    const e: BadgeEdge = { id: 'a', d: 'M0 0 L194 0 Q200 -12 206 0 L400 0', text: '10 Gbps' };
    const first = placeBadges([e], { ...opts, cache })[0];
    const moved = placeBadges([{ ...e, d: line(400) }], { ...opts, cache, freeze: true })[0];
    expect(moved.fraction).toBe(first.fraction);
    expect(cache.searches).toBe(1);
    placeBadges([{ ...e, d: line(400) }], { ...opts, cache }); // drop: search again
    expect(cache.searches).toBe(2);
    placeBadges([], { ...opts, cache });
    expect(cache.entries.size).toBe(0);
  });

  it('strips control characters and caps the text at 32 characters', () => {
    expect(badgeText('10\u0000 G\u0007bps')).toBe('10 Gbps');
    expect(badgeText('x'.repeat(100))).toHaveLength(32);
    expect(badgeSize('10 Gbps', 11).h).toBe(17);
  });

  it('clamps the font scale to 0.75..1.5', () => {
    expect(badgeFontScale(0.5)).toBe(0.75);
    expect(badgeFontScale(1)).toBe(1);
    expect(badgeFontScale(4)).toBe(1.5);
    expect(badgeFontScale(NaN)).toBe(1);
  });

  it('flattens relative commands and closes subpaths', () => {
    const p = flattenPath('m0 0 l10 0 v10 h-10 z')!;
    expect(p.length).toBeCloseTo(40, 6);
  });

  it('scales to 200 edges quickly', () => {
    const edges: BadgeEdge[] = Array.from({ length: 200 }, (_, i) => ({
      id: `e${String(i).padStart(3, '0')}`,
      d: `M0 ${i * 20} L${300 + (i % 7) * 40} ${i * 20 + (i % 5) * 10}`,
      text: '10 Gbps',
      label: i % 3 ? '' : 'link',
    }));
    const t = performance.now();
    const out = placeBadges(edges, opts);
    expect(out).toHaveLength(200);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

function fakeHost() {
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
  return { engine, host, state, emit: (e: EngineEvent) => listeners.forEach((l) => l(e)) };
}
const edge = (id: string, attrs: Record<string, string>, extra: Partial<CellInfo> = {}): CellInfo => ({ id, kind: 'edge', label: '', attrs, ...extra });


describe('SpeedBadgeLayer', () => {
  const view = (zoom = 1, theme: 'light' | 'dark' = 'light') => ({ zoom: () => zoom, theme: () => theme, dragging: () => false });

  it('draws a pill per connector with a speed, below the animation overlay, inert and hidden from assistive tech', () => {
    const f = fakeHost();
    const overlayRoot = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    f.host.appendChild(overlayRoot);
    f.state.cells = [edge('a', { link_speed: '10 Gbps' }), edge('b', {})];
    f.state.paths = [
      { id: 'a', d: line(400) },
      { id: 'b', d: line(400) },
    ];
    const layer = new SpeedBadgeLayer(f.engine, view());
    layer.render();
    expect(layer.count()).toBe(1);
    const root = f.host.firstElementChild!;
    expect(root).not.toBe(overlayRoot);
    expect(f.host.lastElementChild).toBe(overlayRoot);
    expect(root.getAttribute('pointer-events')).toBe('none');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('text')!.textContent).toBe('10 Gbps');
    expect(root.querySelector('rect')!.getAttribute('stroke-width')).toBe('1');
    layer.dispose();
  });

  it('hides badges below zoom 0.4 and when toggled off, and clamps the font scale', () => {
    const f = fakeHost();
    f.state.cells = [edge('a', { link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: line(400) }];
    let zoom = 0.3;
    const layer = new SpeedBadgeLayer(f.engine, { zoom: () => zoom, theme: () => 'light', dragging: () => false });
    layer.render();
    expect(layer.count()).toBe(0);
    zoom = 0.5;
    layer.render();
    expect(f.host.querySelector('text')!.getAttribute('font-size')).toBe(String(11 * 0.75));
    zoom = 3;
    layer.render();
    expect(f.host.querySelector('text')!.getAttribute('font-size')).toBe(String(11 * 1.5));
    layer.setVisible(false);
    layer.render();
    expect(layer.count()).toBe(0);
    layer.dispose();
  });

  it('skips an edge on a hidden layer and an edge without a path', () => {
    const f = fakeHost();
    f.state.cells = [edge('a', { link_speed: '1 Gbps' }, { hidden: true }), edge('b', { link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: line(400) }];
    const layer = new SpeedBadgeLayer(f.engine, view());
    layer.render();
    expect(layer.count()).toBe(0);
    layer.dispose();
  });

  it('follows speed edits (non-derived change), ignores derived ones, and uses the theme palette', () => {
    const f = fakeHost();
    f.state.cells = [edge('a', { link_speed: '1 Gbps' })];
    f.state.paths = [{ id: 'a', d: line(400) }];
    const layer = new SpeedBadgeLayer(f.engine, view(1, 'dark'));
    layer.render();
    expect(f.host.querySelector('rect')!.getAttribute('fill')).toBe('#111827');
    expect(f.host.querySelector('text')!.getAttribute('fill')).toBe('#e5e7eb');
    f.state.cells = [edge('a', { link_speed: '10 Gbps' })];
    f.emit({ type: 'change', derived: true });
    layer.render();
    expect(f.host.querySelector('text')!.textContent).toBe('1 Gbps');
    f.emit({ type: 'change' });
    layer.render();
    expect(f.host.querySelector('text')!.textContent).toBe('10 Gbps');
    layer.dispose();
  });

  it('writes hostile text as text, never as markup', () => {
    const f = fakeHost();
    f.state.cells = [edge('a', { link_speed: '<img src=x onerror=alert(1)>' })];
    f.state.paths = [{ id: 'a', d: line(400) }];
    const layer = new SpeedBadgeLayer(f.engine, view());
    layer.render();
    expect(f.host.querySelector('img')).toBeNull();
    expect(f.host.querySelector('text')!.textContent).toBe('<img src=x onerror=alert(1)>');
    layer.dispose();
  });
});
