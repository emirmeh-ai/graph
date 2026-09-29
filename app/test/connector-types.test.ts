import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import type { ConnectionHandler, Graph } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;rounded=0;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="f" style="edgeStyle=orthogonalEdgeStyle;rounded=0;" edge="1" parent="1" source="b" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

const cell = (id: string) => normalize(engine.serialize()).get(id)!;
const attrs = (id: string) => engine.getCells().find((c) => c.id === id)!.attrs;

describe('connector types', () => {
  it('writes visual style keys and the connector_type attribute on the selected edges only', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('fibre');
    expect(cell('e').style).toMatchObject({ dashed: '1', edgeStyle: 'orthogonalEdgeStyle' });
    expect(cell('e').style.strokeColor).toBeTruthy();
    expect(attrs('e').connector_type).toBe('fibre');
    expect(cell('f').style.dashed).toBeUndefined();
    expect(attrs('f').connector_type).toBeUndefined();
  });

  it('each type looks different from the others', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    const looks = (['fibre', 'copper', 'wan'] as const).map((t) => {
      engine.select(['e']);
      engine.setConnectorType(t);
      const { strokeColor, strokeWidth, dashed, dashPattern } = cell('e').style;
      return JSON.stringify({ strokeColor, strokeWidth, dashed, dashPattern });
    });
    expect(new Set(looks).size).toBe(3);
  });

  it('copper is visibly distinct from an untyped edge (dark green, width 2)', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('copper');
    expect(cell('e').style).toMatchObject({ strokeColor: '#2e7d32', strokeWidth: '2' });
    expect(cell('e').style.dashed).toBeUndefined();
    expect(cell('f').style.strokeColor).toBeUndefined(); // untyped edges keep the theme colour
  });

  it('switching type replaces the previous type keys; null removes type and attribute', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('fibre');
    engine.setConnectorType('copper');
    expect(cell('e').style.dashPattern).toBeUndefined();
    expect(attrs('e').connector_type).toBe('copper');
    engine.setConnectorType(null);
    expect(cell('e').style.strokeColor).toBeUndefined();
    expect(cell('e').style.dashed).toBeUndefined();
    expect(attrs('e').connector_type).toBeUndefined();
  });

  it('is independent of the routing preset, in both directions', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('wan');
    const before = { ...cell('e').style };
    engine.setEdgePreset('avoid');
    expect(cell('e').style).toMatchObject({ libavoid: '1', strokeColor: before.strokeColor, dashed: '1' });
    expect(attrs('e').connector_type).toBe('wan');
    engine.setConnectorType('fibre');
    expect(cell('e').style).toMatchObject({ libavoid: '1', rounded: '0' });
    engine.setEdgePreset('curved');
    expect(cell('e').style).toMatchObject({ curved: '1', dashed: '1' });
    expect(cell('e').style.libavoid).toBeUndefined();
    expect(attrs('e').connector_type).toBe('fibre');
  });

  it('keeps other attributes and is one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.updateAttributes([{ id: 'e', attrs: { vlan: '10' } }]);
    engine.select(['e', 'f']);
    engine.setConnectorType('fibre');
    expect(attrs('e')).toEqual({ vlan: '10', connector_type: 'fibre' });
    expect(attrs('f').connector_type).toBe('fibre');
    engine.undo();
    expect(attrs('e')).toEqual({ vlan: '10' });
    expect(attrs('f')).toEqual({});
    expect(cell('e').style.dashed).toBeUndefined();
    expect(cell('f').style.dashed).toBeUndefined();
  });

  it('ignores vertices in the selection', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'e']);
    engine.setConnectorType('copper');
    expect(attrs('a').connector_type).toBeUndefined();
    expect(attrs('e').connector_type).toBe('copper');
  });

  it('edges created afterwards get the chosen type', () => {
    engine = new MaxGraphEngine({ container: document.createElement('div') });
    engine.load(MODEL);
    engine.setConnectorType('wan');
    const graph = (engine as unknown as { graph: Graph }).graph;
    const connections = graph.getPlugin<ConnectionHandler>('ConnectionHandler')!;
    const model = graph.getDataModel();
    connections.insertEdge(graph.getDefaultParent(), 'n1', '', model.getCell('a')!, model.getCell('b')!, {});
    expect(attrs('n1').connector_type).toBe('wan');
    expect(cell('n1').style).toMatchObject({ dashed: '1', edgeStyle: 'orthogonalEdgeStyle' });
    engine.setConnectorType(null);
    connections.insertEdge(graph.getDefaultParent(), 'n2', '', model.getCell('a')!, model.getCell('b')!, {});
    expect(attrs('n2').connector_type).toBeUndefined();
    expect(cell('n2').style.dashed).toBeUndefined();
  });

  it('survives serialize and load, as plain draw.io style keys and an object attribute', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('fibre');
    engine.updateAttributes([{ id: 'e', attrs: { vlan: '20', circuit: 'CKT-9' } }]);
    const xml = engine.serialize();
    expect(xml).toMatch(/connector_type="fibre"/);
    engine.load(xml);
    expect(attrs('e')).toEqual({ connector_type: 'fibre', vlan: '20', circuit: 'CKT-9' });
    expect(cell('e').style.dashed).toBe('1');
    expect(engine.serialize()).toBe(xml);
  });
});

describe('connector type edge cases', () => {
  const RED = MODEL.replace('id="f" style="', 'id="f" style="strokeColor=#ff0000;dashed=1;');

  it('null leaves an untyped, hand-styled edge alone: no style change, no attribute wrapping, no undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(RED);
    engine.select(['f']);
    engine.setConnectorType(null);
    expect(cell('f').style).toMatchObject({ strokeColor: '#ff0000', dashed: '1' });
    expect(engine.serialize()).not.toMatch(/<object/);
    expect(engine.canUndo()).toBe(false);
  });

  it('null on a typed edge removes the stroke keys and the attribute', () => {
    engine = new MaxGraphEngine();
    engine.load(RED);
    engine.select(['e']);
    engine.setConnectorType('fibre');
    engine.setConnectorType(null);
    expect(cell('e').style.strokeColor).toBeUndefined();
    expect(attrs('e').connector_type).toBeUndefined();
  });

  it('re-applying the same type adds no undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('wan');
    engine.undo();
    engine.redo();
    engine.setConnectorType('wan');
    engine.undo();
    expect(attrs('e').connector_type).toBeUndefined(); // one undo removed the only step
    expect(engine.canUndo()).toBe(false);
  });

  it('selectionOnly does not change the default for new edges', () => {
    engine = new MaxGraphEngine({ container: document.createElement('div') });
    engine.load(MODEL);
    engine.select(['e']);
    engine.setConnectorType('fibre', { selectionOnly: true });
    const graph = (engine as unknown as { graph: Graph }).graph;
    const connections = graph.getPlugin<ConnectionHandler>('ConnectionHandler')!;
    const model = graph.getDataModel();
    connections.insertEdge(graph.getDefaultParent(), 'n1', '', model.getCell('a')!, model.getCell('b')!, {});
    expect(attrs('n1').connector_type).toBeUndefined();
    expect(attrs('e').connector_type).toBe('fibre');
  });

  it('pin and line-hop keys survive a type change; a routing preset change keeps the stroke keys', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL.replace('id="e" style="edgeStyle=orthogonalEdgeStyle;', 'id="e" style="libavoid=1;libavoid_pinned=1;jumpStyle=arc;jumpSize=6;'));
    engine.select(['e']);
    engine.setConnectorType('fibre');
    engine.setConnectorType('wan');
    expect(cell('e').style).toMatchObject({ libavoid: '1', libavoid_pinned: '1', jumpStyle: 'arc', jumpSize: '6' });
    engine.setEdgePreset('straight');
    expect(cell('e').style).toMatchObject({ strokeColor: '#2563eb', strokeWidth: '3', dashed: '1', dashPattern: '2 4', jumpStyle: 'arc' });
    expect(attrs('e').connector_type).toBe('wan');
  });
});

describe('setLabel', () => {
  it('changes the label as one undo step and keeps attributes', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.updateAttributes([{ id: 'a', attrs: { role: 'router' } }]);
    engine.setLabel('a', 'core-1');
    expect(engine.getCells().find((c) => c.id === 'a')).toMatchObject({ label: 'core-1', attrs: { role: 'router' } });
    engine.undo();
    expect(engine.getCells().find((c) => c.id === 'a')).toMatchObject({ label: 'A', attrs: { role: 'router' } });
  });
});
