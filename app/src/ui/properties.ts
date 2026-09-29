import type { AttributeChange, CellInfo, ConnectorType } from '../engine/DiagramEngine';
import { CONNECTOR_ATTR } from '../engine/presets';
import { plainText } from '../schedule/schedule';

/** Device roles offered in the panel. A file may carry any other `role` text; the panel keeps showing it. */
export const ROLES = ['router', 'switch', 'firewall', 'server', 'workstation', 'cloud', 'other'] as const;

export const CONNECTOR_TYPES: { value: ConnectorType; label: string }[] = [
  { value: 'fibre', label: 'Fibre' },
  { value: 'copper', label: 'Copper' },
  { value: 'wan', label: 'WAN' },
];

/**
 * What the properties panel shows for a selection. More than one cell shows only the count: editing
 * shared fields of a mixed selection would need per-field "mixed" states, which is not worth it yet.
 */
export type PanelModel =
  | { kind: 'none' }
  | { kind: 'multi'; count: number }
  | { kind: 'vertex'; cell: CellInfo }
  | { kind: 'edge'; cell: CellInfo };

export function panelModel(cells: CellInfo[], selectedIds: string[]): PanelModel {
  if (selectedIds.length === 0) return { kind: 'none' };
  if (selectedIds.length > 1) return { kind: 'multi', count: selectedIds.length };
  const cell = cells.find((c) => c.id === selectedIds[0]);
  return cell ? { kind: cell.kind, cell } : { kind: 'none' };
}

/** Attribute change for one panel field; blank removes the attribute. */
export function attrChange(id: string, name: string, value: string): AttributeChange {
  return { id, attrs: { [name]: value.trim() || null } };
}

/** The connector type an edge carries, or '' when none or not one we know. */
export function connectorTypeOf(cell: CellInfo): ConnectorType | '' {
  const v = cell.attrs[CONNECTOR_ATTR];
  return CONNECTOR_TYPES.some((t) => t.value === v) ? (v as ConnectorType) : '';
}

/** Labels may be HTML; the panel edits plain text, so a label is only rewritten when the text really changed. */
export const labelText = (cell: CellInfo) => plainText(cell.label);

/**
 * Whether a text field's blur writes its draft. Escape cancels (`cancelled`), and an unchanged draft writes nothing.
 * The cancel flag is needed because the draft state set by Escape is not yet applied when the blur handler runs.
 */
export const shouldCommit = (draft: string, stored: string, cancelled: boolean) => !cancelled && draft !== stored;

/** The type the toolbar select shows: the selected edge's own type when it has one, else the default for new edges. */
export function toolbarConnectorType(cells: CellInfo[], selectedIds: string[], fallback: ConnectorType | null): ConnectorType | '' {
  const m = panelModel(cells, selectedIds);
  const own = m.kind === 'edge' ? connectorTypeOf(m.cell) : '';
  return own || fallback || '';
}
