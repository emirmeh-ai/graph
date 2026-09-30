import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { elkLayoutCompound } from '../src/engine/arrange';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { emptyGraph, validateGraph, type IrGraph } from '../src/interop/ir';
import { toModel } from '../src/interop/toModel';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const NODE = { w: 120, h: 60 };
const graph = (): IrGraph => ({
  ...emptyGraph(),
  groups: [
    { id: 'vpc', label: 'VPC' },
    { id: 'sub', label: 'Subnet', group: 'vpc' },
  ],
  nodes: [
    { id: 'a', label: 'a & <b>', group: 'sub', attrs: { role: 'server' } },
    { id: 'b', label: 'b', group: 'sub' },
    { id: 'c', label: 'c', group: 'vpc' },
    { id: 'd', label: 'outside' },
  ],
  edges: [
    { id: 'e1', from: 'a', to: 'b' },
    { id: 'e2', from: 'b', to: 'c', connectorType: 'fibre', label: 'uplink', attrs: { port_a: 'Gi0/1' } },
    { id: 'e3', from: 'c', to: 'd' },
  ],
});

const layoutOf = (g: IrGraph) =>
  elkLayoutCompound({
    nodes: g.nodes.map((n) => ({ id: n.id, w: NODE.w, h: NODE.h, parent: n.group })),
    groups: g.groups.map((x) => ({ id: x.id, parent: x.group })),
    edges: g.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
    direction: 'DOWN',
  });

describe('elkLayoutCompound', () => {
  it('sizes two nested levels around their children, positions relative to the parent', async () => {
    const g = graph();
    const r = await layoutOf(g);
    const vpc = r.groups.get('vpc')!;
    const sub = r.groups.get('sub')!;
    expect(r.nodes.size).toBe(4);
    // Subnet lies inside the VPC (relative frame: 0..vpc size) and its nodes inside the subnet.
    expect(sub.x).toBeGreaterThanOrEqual(0);
    expect(sub.y).toBeGreaterThanOrEqual(0);
    expect(sub.x + sub.w).toBeLessThanOrEqual(vpc.w);
    expect(sub.y + sub.h).toBeLessThanOrEqual(vpc.h);
    for (const id of ['a', 'b']) {
      const p = r.nodes.get(id)!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + NODE.w).toBeLessThanOrEqual(sub.w);
      expect(p.y + NODE.h).toBeLessThanOrEqual(sub.h);
    }
    // The group's label row is kept clear.
    expect(r.nodes.get('a')!.y).toBeGreaterThanOrEqual(40);
  });

  it('is deterministic', async () => {
    const g = graph();
    const a = await layoutOf(g);
    const b = await layoutOf(g);
    expect([...a.nodes]).toEqual([...b.nodes]);
    expect([...a.groups]).toEqual([...b.groups]);
  });

  it('handles an empty input, a flat input and an empty group', async () => {
    expect((await elkLayoutCompound({ nodes: [], groups: [], edges: [], direction: 'DOWN' })).nodes.size).toBe(0);
    const flat = await elkLayoutCompound({ nodes: [{ id: 'x', ...NODE }], groups: [], edges: [], direction: 'RIGHT' });
    expect(flat.nodes.get('x')).toBeDefined();
    const empty = await elkLayoutCompound({ nodes: [], groups: [{ id: 'g' }], edges: [], direction: 'DOWN' });
    expect(empty.groups.get('g')!.w).toBeGreaterThan(0);
  });
});

describe('toModel', () => {
  it('writes containers with relative geometry, avoid edges, attributes, and plain-text labels', async () => {
    const g = graph();
    const xml = toModel(g, await layoutOf(g));
    const cells = normalize(xml);
    expect(cells.get('sub')!.parent).toBe('vpc');
    expect(cells.get('a')!.parent).toBe('sub');
    expect(cells.get('d')!.parent).toBe('1');
    expect(cells.get('vpc')!.style).toMatchObject({ container: '1', dashed: '1' });
    expect(cells.get('a')!.style).toMatchObject({ html: '0' });
    expect(cells.get('e1')!.style).toMatchObject({ libavoid: '1', html: '0' });
    expect(cells.get('e2')!.style).toMatchObject({ libavoid: '1', strokeColor: '#d97706' });
    expect(cells.get('e2')!.source).toBe('b');
    expect(xml).toContain('<object label="uplink" id="e2" port_a="Gi0/1" connector_type="fibre">');
    expect(xml).toContain('role="server"');
    // The label is escaped text, not markup.
    expect(xml).toContain('label="a &amp; &lt;b&gt;"');
  });

  it('is deterministic: same input, same text', async () => {
    const g = graph();
    const l = await layoutOf(g);
    expect(toModel(g, l)).toBe(toModel(g, l));
  });

  it('loads into the engine with labels and attributes intact', async () => {
    const g = graph();
    engine = new MaxGraphEngine();
    engine.load(toModel(g, await layoutOf(g)));
    const cells = engine.getCells();
    expect(cells.filter((c) => c.kind === 'vertex')).toHaveLength(6);
    expect(cells.filter((c) => c.kind === 'edge')).toHaveLength(3);
    const a = cells.find((c) => c.id === 'a')!;
    expect(a.label).toBe('a & <b>');
    expect(a.attrs).toEqual({ role: 'server' });
    expect(cells.find((c) => c.id === 'e2')!.attrs).toEqual({ port_a: 'Gi0/1', connector_type: 'fibre' });
  });

  it('keeps hostile text and style values from breaking out', () => {
    const g: IrGraph = {
      ...emptyGraph(),
      nodes: [{ id: 'n', label: '"><script>alert(1)</script>\u0001', style: { fillColor: 'red;shape=image', image: 'x\nfoo' }, attrs: { 'bad name': 'x', ok: 'v"w' } }],
    };
    const xml = toModel(g, { nodes: new Map(), groups: new Map() });
    expect(xml).not.toContain('<script');
    expect(xml).not.toContain('\u0001');
    expect(xml).not.toContain('bad name');
    const cell = normalize(xml).get('n')!;
    expect(cell.style.shape).toBeUndefined();
    expect(cell.style.fillColor).toBe('redshape=image');
    engine = new MaxGraphEngine();
    engine.load(xml);
    expect(engine.getCells()[0].attrs).toEqual({ ok: 'v"w' });
  });

  it('writes a parent before its children whatever the IR order', () => {
    const g: IrGraph = { ...emptyGraph(), groups: [{ id: 'in', label: 'in', group: 'out' }, { id: 'out', label: 'out' }] };
    const xml = toModel(g, { nodes: new Map(), groups: new Map() });
    expect(xml.indexOf('id="out"')).toBeLessThan(xml.indexOf('id="in"'));
  });
});

describe('validateGraph', () => {
  it('rejects reserved and duplicate ids, unknown ends and groups, and group cycles', () => {
    const base = emptyGraph();
    expect(() => validateGraph({ ...base, nodes: [{ id: '1', label: '' }] })).toThrow(/reserved/);
    expect(() => validateGraph({ ...base, nodes: [{ id: 'a', label: '' }, { id: 'a', label: '' }] })).toThrow(/Duplicate/);
    expect(() => validateGraph({ ...base, nodes: [{ id: 'a', label: '' }], edges: [{ id: 'e', from: 'a', to: 'z' }] })).toThrow(/unknown end/);
    expect(() => validateGraph({ ...base, nodes: [{ id: 'a', label: '', group: 'z' }] })).toThrow(/unknown group/);
    expect(() => validateGraph({ ...base, groups: [{ id: 'g', label: '', group: 'h' }, { id: 'h', label: '', group: 'g' }] })).toThrow(/itself/);
  });
});
