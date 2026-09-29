import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const cells = () => normalize(engine.serialize());

const v = (id: string, x: number, y: number, parent = '1', w = 80, h = 40) =>
  `<mxCell id="${id}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
const e = (id: string, s: string, t: string, style = '', pts = '') =>
  `<mxCell id="${id}" style="${style}" edge="1" parent="1" source="${s}" target="${t}"><mxGeometry relative="1" as="geometry">${pts}</mxGeometry></mxCell>`;
const model = (...parts: string[]) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${parts.join('')}</root></mxGraphModel>`;

/** A scrambled chain a -> b -> c plus a branch a -> d, all piled up at odd places. */
const TREE = model(v('a', 500, 300), v('b', 20, 20), v('c', 40, 500), v('d', 300, 40), e('e1', 'a', 'b'), e('e2', 'b', 'c'), e('e3', 'a', 'd'));

function box(id: string) {
  const g = cells().get(id)!.geometry!;
  return { x: g.x!, y: g.y!, w: g.width!, h: g.height! };
}
const overlap = (p: ReturnType<typeof box>, q: ReturnType<typeof box>) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

describe('arrange (ELK)', () => {
  it('lays a graph out in layers without overlaps, top-left anchored', async () => {
    engine = new MaxGraphEngine();
    engine.load(TREE);
    expect(await engine.arrange('DOWN')).toBe(4);
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(box);
    expect(a.y).toBeLessThan(b.y);
    expect(b.y).toBeLessThan(c.y);
    expect(d.y).toBe(b.y);
    for (const [p, q] of [[a, b], [a, c], [a, d], [b, c], [b, d], [c, d]]) expect(overlap(p, q)).toBe(false);
    expect(Math.min(a.x, b.x, c.x, d.x)).toBe(20); // original bounding box left
    expect(Math.min(a.y, b.y, c.y, d.y)).toBe(20);
  });

  it('RIGHT flows left to right', async () => {
    engine = new MaxGraphEngine();
    engine.load(TREE);
    await engine.arrange('RIGHT');
    expect(box('a').x).toBeLessThan(box('b').x);
    expect(box('b').x).toBeLessThan(box('c').x);
  });

  it('is deterministic', async () => {
    engine = new MaxGraphEngine();
    engine.load(TREE);
    await engine.arrange('DOWN');
    const first = engine.serialize();
    engine.load(TREE);
    await engine.arrange('DOWN');
    expect(engine.serialize()).toBe(first);
  });

  it('is one undo step', async () => {
    engine = new MaxGraphEngine();
    engine.load(TREE);
    const before = engine.serialize();
    await engine.arrange('DOWN');
    expect(engine.serialize()).not.toBe(before);
    engine.undo();
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
  });

  it('arranges only the selection, leaving other cells alone', async () => {
    engine = new MaxGraphEngine();
    engine.load(TREE);
    engine.select(['a', 'b']);
    expect(await engine.arrange('DOWN')).toBe(2);
    expect(box('c')).toMatchObject({ x: 40, y: 500 });
    expect(box('d')).toMatchObject({ x: 300, y: 40 });
    expect(box('a').y).toBeLessThan(box('b').y);
  });

  it('handles an empty diagram, a single node and disconnected components', async () => {
    engine = new MaxGraphEngine();
    engine.load(model());
    expect(await engine.arrange('DOWN')).toBe(0);
    expect(engine.canUndo()).toBe(false);
    engine.load(model(v('a', 33, 44)));
    expect(await engine.arrange('DOWN')).toBe(1);
    expect(box('a')).toMatchObject({ x: 33, y: 44 });
    expect(engine.canUndo()).toBe(false); // nothing moved
    engine.load(model(v('a', 0, 0), v('b', 0, 0), v('c', 0, 0)));
    await engine.arrange('DOWN');
    const [a, b, c] = ['a', 'b', 'c'].map(box);
    expect(overlap(a, b) || overlap(a, c) || overlap(b, c)).toBe(false);
  });

  it('moves a group as one block with its children, laying out top-level cells', async () => {
    engine = new MaxGraphEngine();
    engine.load(model(v('x', 0, 0), v('g', 400, 400, '1', 200, 100), v('k', 10, 20, 'g', 60, 30), e('e1', 'x', 'k')));
    await engine.arrange('DOWN');
    const g = box('g');
    expect(cells().get('k')!.geometry).toMatchObject({ x: 10, y: 20 }); // relative geometry untouched
    expect(g).toMatchObject({ w: 200, h: 100 });
    expect(box('x').y).toBeLessThan(g.y); // the edge to the child counts as an edge to the group
  });

  it('unpins and clears waypoints of edges whose ends moved apart, keeps those of unmoved ends', async () => {
    engine = new MaxGraphEngine();
    const pts = '<Array as="points"><mxPoint x="150" y="150"/></Array>';
    engine.load(model(v('a', 0, 300), v('b', 400, 0), v('c', 0, 0), v('d', 400, 300), e('e1', 'a', 'b', 'libavoid=1;libavoid_pinned=1;', pts), e('e2', 'c', 'd', 'libavoid=1;libavoid_pinned=1;', pts)));
    engine.select(['a', 'b']);
    await engine.arrange('DOWN');
    const c = cells();
    expect(c.get('e1')!.points ?? []).toEqual([]);
    expect(String(c.get('e1')!.style.libavoid_pinned)).not.toBe('1');
    // e2 has one end (c) untouched and one end (d) untouched as well: nothing moved, nothing changes
    expect(c.get('e2')!.points).toHaveLength(1);
    expect(String(c.get('e2')!.style.libavoid_pinned)).toBe('1');
  });
});

describe('arrange re-routes avoid edges', () => {
  it('asks the router again with the new shape positions', async () => {
    const posts: RouteRequest[] = [];
    const worker = {
      onmessage: null as ((e: MessageEvent<RouteResponse>) => void) | null,
      postMessage: (r: RouteRequest) => void posts.push(r),
      terminate() {},
    };
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')), createAvoidWorker: () => worker });
    engine.load(model(v('a', 0, 300), v('b', 400, 0), e('e1', 'a', 'b', 'libavoid=1;')));
    await new Promise<void>((r) => queueMicrotask(r));
    const n = posts.length;
    await engine.arrange('DOWN');
    await new Promise<void>((r) => queueMicrotask(r));
    expect(posts.length).toBeGreaterThan(n);
    const last = posts[posts.length - 1];
    const a = last.shapes.find((s) => s.id === 'a')!;
    const b = last.shapes.find((s) => s.id === 'b')!;
    expect(a.y).toBeLessThan(b.y); // moved into layers, top to bottom
    expect(last.edges.map((x) => x.id)).toEqual(['e1']);
  });
});
