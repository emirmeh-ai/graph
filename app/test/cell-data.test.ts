import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { EngineEvent } from '../src/engine/DiagramEngine';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const OBJECTS = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<object label="core-1" id="a" hostname="core-1" role="core"><mxCell style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></object>
<mxCell id="b" value="plain" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<object label="" id="e" link_type="fiber" port_a="Te1/0/1"><mxCell edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></object>
</root></mxGraphModel>`;

// The graph is private; these tests reach in for maxGraph behaviour the engine overrides.
type GraphLike = {
  convertValueToString(c: unknown): string;
  cellLabelChanged(c: unknown, v: string): void;
  getDataModel(): { getCell(id: string): unknown };
};
const graphOf = (e: MaxGraphEngine) => (e as unknown as { graph: GraphLike }).graph;

describe('MaxGraphEngine cell data', () => {
  it('getCells lists vertices and edges with labels, ends and attributes', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    // The style field has its own tests (node-styling.test.ts); this one is about ids, labels, ends and attributes.
    expect(engine.getCells().map(({ style: _style, ...rest }) => rest)).toEqual([
      { id: 'a', kind: 'vertex', label: 'core-1', source: undefined, target: undefined, parent: '1', layer: '1', attrs: { hostname: 'core-1', role: 'core' } },
      { id: 'b', kind: 'vertex', label: 'plain', source: undefined, target: undefined, parent: '1', layer: '1', attrs: {} },
      { id: 'e', kind: 'edge', label: '', source: 'a', target: 'b', parent: '1', layer: '1', attrs: { link_type: 'fiber', port_a: 'Te1/0/1' } },
    ]);
  });

  it('shows the label attribute, not the tag name, for object cells', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    const g = graphOf(engine);
    const text = (id: string) => g.convertValueToString(g.getDataModel().getCell(id));
    expect(text('a')).toBe('core-1');
    expect(text('b')).toBe('plain');
    expect(text('e')).toBe('');
  });

  it('editing a label keeps the cell metadata, and undo restores the old label', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    const g = graphOf(engine);
    g.cellLabelChanged(g.getDataModel().getCell('a'), 'core-renamed');
    g.cellLabelChanged(g.getDataModel().getCell('b'), 'still plain');
    const cells = normalize(engine.serialize());
    expect(cells.get('a')).toMatchObject({ label: 'core-renamed', attrs: { hostname: 'core-1', role: 'core' } });
    expect(cells.get('b')!.label).toBe('still plain');
    engine.undo();
    engine.undo();
    expect(normalize(engine.serialize()).get('a')!.label).toBe('core-1');
  });

  it('updateAttributes sets, changes and removes attributes as one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    engine.updateAttributes([
      { id: 'e', attrs: { port_a: 'Te9/9/9', cable_id: 'C-001', link_type: null } },
      { id: 'a', attrs: { role: '' } },
    ]);
    const cells = normalize(engine.serialize());
    expect(cells.get('e')!.attrs).toEqual({ port_a: 'Te9/9/9', cable_id: 'C-001' });
    expect(cells.get('a')!.attrs).toEqual({ hostname: 'core-1' });
    engine.undo();
    const back = normalize(engine.serialize());
    expect(back.get('e')!.attrs).toEqual({ link_type: 'fiber', port_a: 'Te1/0/1' });
    expect(back.get('a')!.attrs).toEqual({ hostname: 'core-1', role: 'core' });
    expect(engine.canUndo()).toBe(false);
  });

  it('updateAttributes turns a plain cell into an object without losing its label', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    engine.updateAttributes([{ id: 'b', attrs: { role: 'access' } }]);
    expect(normalize(engine.serialize()).get('b')).toMatchObject({ label: 'plain', attrs: { role: 'access' } });
  });

  it('updateAttributes reports one change, rejects unknown ids and reserved names', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    const events: EngineEvent[] = [];
    engine.subscribe((ev) => events.push(ev));
    engine.updateAttributes([
      { id: 'e', attrs: { a: '1' } },
      { id: 'a', attrs: { b: '2' } },
    ]);
    expect(events.filter((ev) => ev.type === 'change')).toHaveLength(1);
    expect(() => engine.updateAttributes([{ id: 'nope', attrs: { a: '1' } }])).toThrow(/No cell with id/);
    expect(() => engine.updateAttributes([{ id: 'a', attrs: { label: 'x' } }])).toThrow(/not a custom attribute/);
  });

  it('a failed updateAttributes leaves the diagram unchanged', () => {
    engine = new MaxGraphEngine();
    engine.load(OBJECTS);
    const before = engine.serialize();
    expect(() =>
      engine.updateAttributes([
        { id: 'e', attrs: { a: '1' } },
        { id: 'nope', attrs: { a: '1' } },
      ]),
    ).toThrow();
    // The first change was applied inside the update that then threw; it must not be half-committed.
    expect(normalize(engine.serialize()).get('e')!.attrs.a).toBeUndefined();
    expect(engine.serialize()).toBe(before);
  });

  it('load reports a load event', () => {
    engine = new MaxGraphEngine();
    const events: EngineEvent[] = [];
    engine.subscribe((ev) => events.push(ev));
    engine.load(OBJECTS);
    expect(events).toContainEqual({ type: 'load' });
  });
});
