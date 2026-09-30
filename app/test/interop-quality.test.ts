import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDrawioFile } from '@graph/drawio';
import { elkLayoutCompound } from '../src/engine/arrange';
import { emptyGraph, type IrGraph } from '../src/interop/ir';
import { toModel } from '../src/interop/toModel';
import { InlineRouterWorker, assertRoutesAreReal, assertUsableTopology, segmentCrossesBox } from './interop-quality';

const fixture = async (n: string) => (await parseDrawioFile(readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8'))).pages[0].modelXml;
const model = (...parts: string[]) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${parts.join('')}</root></mxGraphModel>`;
const v = (id: string, x: number, y: number, parent = '1', w = 80, h = 40) => `<mxCell id="${id}" value="${id}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
const e = (id: string, s: string, t: string, style = 'libavoid=1;') => `<mxCell id="${id}" style="${style}" edge="1" parent="1" source="${s}" target="${t}"><mxGeometry relative="1" as="geometry"/></mxCell>`;

async function built(): Promise<string> {
  const g: IrGraph = {
    ...emptyGraph(),
    groups: [{ id: 'vpc', label: 'VPC' }, { id: 'sub', label: 'Subnet', group: 'vpc' }],
    nodes: [
      { id: 'a', label: 'a', group: 'sub' },
      { id: 'b', label: 'b', group: 'sub' },
      { id: 'c', label: 'c', group: 'vpc' },
      { id: 'd', label: 'd' },
    ],
    edges: [
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'b', to: 'c' },
      { id: 'e3', from: 'c', to: 'd' },
      { id: 'e4', from: 'a', to: 'd' },
      { id: 'e5', from: 'vpc', to: 'd' }, // container end: the router treats it as dangling
    ],
  };
  const layout = await elkLayoutCompound({
    nodes: g.nodes.map((n) => ({ id: n.id, w: 120, h: 60, parent: n.group })),
    groups: g.groups.map((x) => ({ id: x.id, parent: x.group })),
    edges: g.edges.map((x) => ({ id: x.id, from: x.from, to: x.to })),
    direction: 'RIGHT',
  });
  return toModel(g, layout);
}

describe('assertUsableTopology', { timeout: 60_000 }, () => {
  it('passes on a laid-out nested IR and reports what it checked', async () => {
    const r = await assertUsableTopology(await built(), { expected: { vertices: 6, edges: 5 } });
    expect(r).toMatchObject({ vertices: 6, edges: 5, routable: 4, containerEdges: 1 });
    expect(r.routeMs).toBeLessThan(20_000);
  });

  it('passes on an existing dogfood fixture with avoid edges', async () => {
    const xml = (await parseDrawioFile(readFileSync(join(import.meta.dirname, '..', '..', 'spikes', 'fixtures', 'real', 'network-dogfood.drawio'), 'utf8'))).pages[0].modelXml;
    const r = await assertUsableTopology(xml, { allowOverlap: true });
    expect(r.vertices).toBeGreaterThan(10);
  });

  it('passes on a diagram with no avoid edges (nothing to route)', async () => {
    const r = await assertUsableTopology(await fixture('network-branch.drawio'), { allowOverlap: true });
    expect(r.routable).toBe(0);
  });

  it('fails on a count mismatch', async () => {
    await expect(assertUsableTopology(model(v('a', 0, 0)), { expected: { vertices: 2 } })).rejects.toThrow(/vertex count/);
    await expect(assertUsableTopology(model(v('a', 0, 0)), { expected: { vertices: 1, edges: 1 } })).rejects.toThrow(/edge count/);
  });

  it('fails on overlapping siblings, unless allowed', async () => {
    const xml = model(v('a', 0, 0), v('b', 40, 10));
    await expect(assertUsableTopology(xml)).rejects.toThrow(/overlap/);
    await expect(assertUsableTopology(xml, { allowOverlap: true })).resolves.toBeDefined();
  });

  it('fails on an edge with a missing end', async () => {
    const xml = model(v('a', 0, 0), `<mxCell id="e" style="libavoid=1;" edge="1" parent="1" source="a"><mxGeometry relative="1" as="geometry"/></mxCell>`);
    await expect(assertUsableTopology(xml)).rejects.toThrow(/has a target/);
  });

  it('re-routes when a vertex moves (routes flow from the real router in both steps)', async () => {
    const xml = model(v('a', 0, 0), v('b', 400, 0), v('wall', 200, -100, '1', 40, 300), e('e1', 'a', 'b'));
    const r = await assertUsableTopology(xml);
    expect(r.routable).toBe(1);
  });
});

describe('route quality checks', () => {
  const box = { x: 100, y: 100, w: 100, h: 50 };
  it('segmentCrossesBox: inside, through, touching, missing', () => {
    expect(segmentCrossesBox({ x: 0, y: 125 }, { x: 300, y: 125 }, box, 1)).toBe(true); // straight through
    expect(segmentCrossesBox({ x: 120, y: 110 }, { x: 180, y: 140 }, box, 1)).toBe(true); // entirely inside
    expect(segmentCrossesBox({ x: 0, y: 100 }, { x: 300, y: 100 }, box, 1)).toBe(false); // along the border
    expect(segmentCrossesBox({ x: 200, y: 125 }, { x: 300, y: 125 }, box, 1)).toBe(false); // leaves from the edge
    expect(segmentCrossesBox({ x: 0, y: 0 }, { x: 300, y: 10 }, box, 1)).toBe(false); // misses
  });

  const worker = (routes: { edgeId: string; points: { x: number; y: number }[] }[]) => Object.assign(new InlineRouterWorker(), { responses: [{ seq: 1, routes }] }) as unknown as InlineRouterWorker;
  const geo = { vertices: [{ id: 'a', x: 0, y: 0, w: 50, h: 50, parents: ['1'], rotation: 0, hidden: false }, { id: 'b', x: 400, y: 0, w: 50, h: 50, parents: ['1'], rotation: 0, hidden: false }, { id: 'wall', x: 200, y: -50, w: 20, h: 200, parents: ['1'], rotation: 0, hidden: false }], edges: [] };
  const edges = [{ id: 'e', source: 'a', target: 'b' }];
  const check = (routes: { edgeId: string; points: { x: number; y: number }[] }[]) => assertRoutesAreReal(worker(routes), ['e'], edges, geo, new Set(), false);

  it('accepts a real route around the wall', () => {
    expect(() => check([{ edgeId: 'e', points: [{ x: 50, y: 25 }, { x: 50, y: 200 }, { x: 425, y: 200 }, { x: 425, y: 50 }] }])).not.toThrow();
  });
  it('rejects a missing, single-point or zero-length route', () => {
    expect(() => check([])).toThrow(/has a route/);
    expect(() => check([{ edgeId: 'e', points: [{ x: 5, y: 5 }] }])).toThrow(/at least two points/);
    expect(() => check([{ edgeId: 'e', points: [{ x: 5, y: 5 }, { x: 5, y: 5 }] }])).toThrow(/length/);
    expect(() => check([{ edgeId: 'e', points: [{ x: 5, y: 5 }, { x: NaN, y: 5 }] }])).toThrow(/finite/);
  });
  it('rejects a route through another shape', () => {
    expect(() => check([{ edgeId: 'e', points: [{ x: 50, y: 25 }, { x: 400, y: 25 }] }])).toThrow(/route cuts through shape/);
  });

  it('a self-loop gets a degenerate route: rejected, unless it is a recorded known finding', async () => {
    const xml = model(v('a', 0, 0), v('b', 300, 0), e('e1', 'a', 'b'), e('loop', 'a', 'a'));
    await expect(assertUsableTopology(xml)).rejects.toThrow();
    const r = await assertUsableTopology(xml, { knownDegenerate: ['loop'] });
    expect(r.degenerate).toEqual(['loop']);
    // A recorded entry that is not degenerate any more is an error, so the list cannot rot.
    await expect(assertUsableTopology(model(v('a', 0, 0), v('b', 300, 0), e('e1', 'a', 'b')), { knownDegenerate: ['e1'] })).rejects.toThrow(/still degenerate/);
  });

  it('runs the move check on several edges with different sources', async () => {
    const xml = model(v('a', 0, 0), v('b', 300, 0), v('c', 0, 200), v('d', 300, 200), v('f', 0, 400), v('g', 300, 400), e('e1', 'a', 'b'), e('e2', 'c', 'd'), e('e3', 'f', 'g'), e('e4', 'a', 'd'));
    const r = await assertUsableTopology(xml);
    expect(r.routable).toBe(4);
    expect(r.moveChecked).toBe(3);
  });

  it('a route through a shape is a recorded finding only when listed, and the list cannot rot', () => {
    const cutting = [{ edgeId: 'e', points: [{ x: 50, y: 25 }, { x: 400, y: 25 }] }];
    expect(() => assertRoutesAreReal(worker(cutting), ['e'], edges, geo, new Set(), false, new Set(['e']))).not.toThrow();
    const clear = [{ edgeId: 'e', points: [{ x: 50, y: 25 }, { x: 50, y: 200 }, { x: 425, y: 200 }, { x: 425, y: 50 }] }];
    expect(() => assertRoutesAreReal(worker(clear), ['e'], edges, geo, new Set(), false, new Set(['e']))).toThrow(/still cuts/);
  });
});
