import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { attrChange, bulkAnimateChanges, bulkSpeedChanges, connectorTypeOf, labelText, newFlowFor, panelModel, sharedSpeed, shouldCommit, toolbarConnectorType } from '../src/ui/properties';
import { readFlows } from '../src/anim/flows';
import { buildSchedule } from '../src/schedule/schedule';
import { fakeFiles, memoryAutosave } from './helpers';

const cell = (id: string, kind: 'vertex' | 'edge', attrs: Record<string, string> = {}, label = ''): CellInfo => ({
  id,
  kind,
  label,
  attrs,
});

describe('panelModel', () => {
  const cells = [cell('a', 'vertex'), cell('a2', 'vertex'), cell('e', 'edge'), cell('e2', 'edge')];
  it('follows the selection size and the kind of the one selected cell', () => {
    expect(panelModel(cells, [])).toEqual({ kind: 'none' });
    expect(panelModel(cells, ['a', 'a2'])).toEqual({ kind: 'multi', count: 2 });
    expect(panelModel(cells, ['a'])).toEqual({ kind: 'vertex', cell: cells[0] });
    expect(panelModel(cells, ['e'])).toEqual({ kind: 'edge', cell: cells[2] });
    expect(panelModel(cells, ['gone'])).toEqual({ kind: 'none' });
  });
  it('a multi-selection with at least one edge is an edges model; other cells are counted as ignored', () => {
    expect(panelModel(cells, ['e', 'e2'])).toEqual({ kind: 'edges', edges: [cells[2], cells[3]], ignored: 0 });
    expect(panelModel(cells, ['a', 'e'])).toEqual({ kind: 'edges', edges: [cells[2]], ignored: 1 });
    expect(panelModel(cells, ['a', 'e', 'gone'])).toEqual({ kind: 'edges', edges: [cells[2]], ignored: 2 });
  });
});

describe('panel field helpers', () => {
  it('attrChange trims and removes blank values', () => {
    expect(attrChange('a', 'vlan', ' 10 ')).toEqual({ id: 'a', attrs: { vlan: '10' } });
    expect(attrChange('a', 'vlan', '  ')).toEqual({ id: 'a', attrs: { vlan: null } });
  });
  it('connectorTypeOf only reports known types; labelText strips HTML', () => {
    expect(connectorTypeOf(cell('e', 'edge', { connector_type: 'wan' }))).toBe('wan');
    expect(connectorTypeOf(cell('e', 'edge', { connector_type: 'coax' }))).toBe('');
    expect(labelText(cell('a', 'vertex', {}, '<b>core</b>&nbsp;1'))).toBe('core 1');
  });
});

describe('field commit and toolbar helpers', () => {
  it('shouldCommit: changed draft commits, unchanged or cancelled (Escape) does not', () => {
    expect(shouldCommit('20', '10', false)).toBe(true);
    expect(shouldCommit('10', '10', false)).toBe(false);
    expect(shouldCommit('20', '10', true)).toBe(false);
  });
  it('toolbarConnectorType shows the default for new edges, whatever is selected', () => {
    const cells = [cell('a', 'vertex'), cell('e', 'edge', { connector_type: 'fibre' }), cell('f', 'edge')];
    expect(toolbarConnectorType(cells, ['e'], 'wan')).toBe('wan');
    expect(toolbarConnectorType(cells, ['f'], 'wan')).toBe('wan');
    expect(toolbarConnectorType(cells, ['a'], null)).toBe('');
  });
});

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e1" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" edge="1" parent="1" source="b" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e3" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

describe('link speed in the panel', () => {
  it('sharedSpeed: equal speeds show the value, differing ones are mixed with an empty value', () => {
    const e = (speed?: string) => cell('x', 'edge', speed ? { link_speed: speed } : {});
    expect(sharedSpeed([e('10 Gbps'), e('10 Gbps')])).toEqual({ mixed: false, text: '10 Gbps' });
    expect(sharedSpeed([e('10 Gbps'), e('1 Gbps')])).toEqual({ mixed: true, text: '' });
    expect(sharedSpeed([e('10 Gbps'), e()])).toEqual({ mixed: true, text: '' });
    expect(sharedSpeed([e(), e()])).toEqual({ mixed: false, text: '' });
    expect(sharedSpeed([])).toEqual({ mixed: false, text: '' });
  });

  it('bulkSpeedChanges writes both attributes on every edge, normalised; blank removes both', () => {
    const edges = [cell('e1', 'edge'), cell('e2', 'edge')];
    expect(bulkSpeedChanges(edges, '10g')).toEqual([
      { id: 'e1', attrs: { link_speed: '10 Gbps', link_speed_bps: '10000000000' } },
      { id: 'e2', attrs: { link_speed: '10 Gbps', link_speed_bps: '10000000000' } },
    ]);
    expect(bulkSpeedChanges(edges, ' ')[0]).toEqual({ id: 'e1', attrs: { link_speed: null, link_speed_bps: null } });
  });

  let engine: MaxGraphEngine | undefined;
  afterEach(() => engine?.destroy());

  it('bulk apply to several edges is one undo step, and one undo restores all of them', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    const speeds = () => engine!.getCells().filter((c) => c.kind === 'edge').map((c) => c.attrs.link_speed ?? '');
    const edges = engine.getCells().filter((c) => c.kind === 'edge');
    engine.undo(); // nothing to undo yet; must not throw
    engine.updateAttributes(bulkSpeedChanges(edges, '25 Gbps'));
    expect(speeds()).toEqual(['25 Gbps', '25 Gbps', '25 Gbps']);
    engine.undo();
    expect(speeds()).toEqual(['', '', '']);
    engine.redo();
    expect(speeds()).toEqual(['25 Gbps', '25 Gbps', '25 Gbps']);
  });

  it('Animate by link speed adds a follow=link flow only to edges without flows, in one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.updateAttributes([{ id: 'e2', attrs: { anim_flow_1: 'color=#ff0000;speed=50;dir=forward;style=dash;offset=0' } }]);
    const edges = () => engine!.getCells().filter((c) => c.kind === 'edge');
    const changes = bulkAnimateChanges(edges());
    expect(changes.map((c) => c.id)).toEqual(['e1', 'e3']);
    engine.updateAttributes(changes);
    const flows = (id: string) => readFlows(engine!.getCells().find((c) => c.id === id)!.attrs);
    expect(flows('e1')).toHaveLength(1);
    expect(flows('e1')[0].followLink).toBe(true);
    expect(flows('e2')).toHaveLength(1);
    expect(flows('e2')[0]).toMatchObject({ followLink: false, style: 'dash', speed: 50 });
    engine.undo();
    expect(flows('e1')).toHaveLength(0);
    expect(flows('e3')).toHaveLength(0);
    expect(flows('e2')).toHaveLength(1); // the earlier, separate step stays
  });

  it('a new flow matches the link speed only when the edge has a parseable one', () => {
    expect(newFlowFor({ link_speed: '10 Gbps' })).toMatchObject({ id: '1', followLink: true });
    expect(newFlowFor({ link_speed: 'fast' }).followLink).toBe(false);
    expect(newFlowFor({}).followLink).toBe(false);
    expect(newFlowFor({ anim_flow_1: 'color=#000000', link_speed: '1 Gbps' }).id).toBe('2');
  });
});
