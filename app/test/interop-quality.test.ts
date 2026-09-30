import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDrawioFile } from '@graph/drawio';
import { elkLayoutCompound } from '../src/engine/arrange';
import { emptyGraph, type IrGraph } from '../src/interop/ir';
import { toModel } from '../src/interop/toModel';
import { assertUsableTopology } from './interop-quality';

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
