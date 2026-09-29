import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { attrChange, connectorTypeOf, labelText, panelModel, shouldCommit, toolbarConnectorType } from '../src/ui/properties';
import { buildSchedule } from '../src/schedule/schedule';
import { fakeFiles, memoryAutosave } from './helpers';

const cell = (id: string, kind: 'vertex' | 'edge', attrs: Record<string, string> = {}, label = ''): CellInfo => ({
  id,
  kind,
  label,
  attrs,
});

describe('panelModel', () => {
  const cells = [cell('a', 'vertex'), cell('e', 'edge')];
  it('follows the selection size and the kind of the one selected cell', () => {
    expect(panelModel(cells, [])).toEqual({ kind: 'none' });
    expect(panelModel(cells, ['a', 'e'])).toEqual({ kind: 'multi', count: 2 });
    expect(panelModel(cells, ['a'])).toEqual({ kind: 'vertex', cell: cells[0] });
    expect(panelModel(cells, ['e'])).toEqual({ kind: 'edge', cell: cells[1] });
    expect(panelModel(cells, ['gone'])).toEqual({ kind: 'none' });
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
  it('toolbarConnectorType shows the selected edge type, else the default', () => {
    const cells = [cell('a', 'vertex'), cell('e', 'edge', { connector_type: 'fibre' }), cell('f', 'edge')];
    expect(toolbarConnectorType(cells, ['e'], 'wan')).toBe('fibre');
    expect(toolbarConnectorType(cells, ['f'], 'wan')).toBe('wan');
    expect(toolbarConnectorType(cells, ['a'], null)).toBe('');
    expect(toolbarConnectorType(cells, [], null)).toBe('');
  });
});

describe('editing through the panel path', () => {
  let engine: MaxGraphEngine;
  let controller: EditorController;
  afterEach(() => {
    controller?.dispose();
    engine?.destroy();
  });

  const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

  it('device metadata and connector type flow to the schedule, and each commit is one undo step', () => {
    engine = new MaxGraphEngine();
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'));
    engine.load(MODEL);
    engine.updateAttributes([{ id: 'a', attrs: { role: 'router', vlan: '10', circuit: 'CKT-1' } }]);
    engine.setLabel('a', 'core-1');
    engine.select(['e']);
    expect(controller.store.getState().selectedIds).toEqual(['e']);
    controller.setConnectorType('fibre');
    expect(controller.store.getState().connectorType).toBe('fibre');
    engine.updateAttributes([attrChange('e', 'vlan', '20'), attrChange('e', 'circuit', 'CKT-2')]);

    const row = buildSchedule(engine.getCells())[0];
    expect(row).toMatchObject({ connectorType: 'fibre', vlan: '20', circuit: 'CKT-2', fromDevice: 'core-1' });
    expect(engine.getCells().find((c) => c.id === 'a')!.attrs).toEqual({ role: 'router', vlan: '10', circuit: 'CKT-1' });

    engine.undo(); // the vlan+circuit commit
    expect(buildSchedule(engine.getCells())[0]).toMatchObject({ connectorType: 'fibre', vlan: '', circuit: '' });
    engine.undo(); // the connector type
    expect(buildSchedule(engine.getCells())[0].connectorType).toBe('');
  });
});
