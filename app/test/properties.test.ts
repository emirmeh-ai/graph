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
  it('toolbarConnectorType shows the default for new edges, whatever is selected', () => {
    const cells = [cell('a', 'vertex'), cell('e', 'edge', { connector_type: 'fibre' }), cell('f', 'edge')];
    expect(toolbarConnectorType(cells, ['e'], 'wan')).toBe('wan');
    expect(toolbarConnectorType(cells, ['f'], 'wan')).toBe('wan');
    expect(toolbarConnectorType(cells, ['a'], null)).toBe('');
  });
});
