import type { AttributeChange, CellInfo, ConnectorType } from '../engine/DiagramEngine';
import { CONNECTOR_ATTR } from '../engine/presets';
import { DEFAULT_FLOW, nextFlowId, readFlows, setFlowChange, type Flow } from '../anim/flows';
import { speedChange, speedOf } from '../engine/linkSpeed';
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
  /** Two or more cells selected, at least one an edge: connector fields apply to `edges` only; `ignored` cells are left alone. */
  | { kind: 'edges'; edges: CellInfo[]; ignored: number }
  | { kind: 'vertex'; cell: CellInfo }
  | { kind: 'edge'; cell: CellInfo }
  /** A free line, arrow or stroke: it joins nothing, so it has a label and no connector fields. */
  | { kind: 'free'; cell: CellInfo };

export function panelModel(cells: CellInfo[], selectedIds: string[]): PanelModel {
  if (selectedIds.length === 0) return { kind: 'none' };
  if (selectedIds.length > 1) {
    const byId = new Map(cells.map((c) => [c.id, c]));
    const edges = selectedIds.map((id) => byId.get(id)).filter((c): c is CellInfo => !!c && c.kind === 'edge' && !c.free);
    if (edges.length > 0) return { kind: 'edges', edges, ignored: selectedIds.length - edges.length };
    return { kind: 'multi', count: selectedIds.length };
  }
  const cell = cells.find((c) => c.id === selectedIds[0]);
  if (!cell) return { kind: 'none' };
  return cell.kind === 'edge' && cell.free ? { kind: 'free', cell } : { kind: cell.kind, cell };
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

/** The type the toolbar select shows: the default for new edges. The selected edge's own type is edited in the panel. */
export function toolbarConnectorType(_cells: CellInfo[], _selectedIds: string[], fallback: ConnectorType | null): ConnectorType | '' {
  return fallback || '';
}

/** The link speed text the edges share, or `mixed` when they differ (the field then shows a Mixed placeholder and an empty value). */
export function sharedSpeed(edges: CellInfo[]): { mixed: boolean; text: string } {
  if (edges.length === 0) return { mixed: false, text: '' };
  const first = speedOf(edges[0].attrs).text;
  return edges.every((e) => speedOf(e.attrs).text === first) ? { mixed: false, text: first } : { mixed: true, text: '' };
}

/** One change per edge, for a single `updateAttributes` call: one undo step however many edges. Blank removes the speed. */
export const bulkSpeedChanges = (edges: CellInfo[], text: string): AttributeChange[] => edges.map((e) => speedChange(e.id, text));

/** A new flow for an edge: it matches the link speed from the start when the edge has a parseable one, never otherwise. */
export const newFlowFor = (attrs: Record<string, string>): Flow => ({
  id: nextFlowId(attrs),
  ...DEFAULT_FLOW,
  followLink: speedOf(attrs).bps !== null,
});

/** Adds a default flow that follows the link speed to each edge that has no flow yet. Edges with flows are left untouched. */
export function bulkAnimateChanges(edges: CellInfo[]): AttributeChange[] {
  return edges
    .filter((e) => readFlows(e.attrs).length === 0)
    .map((e) => setFlowChange(e.id, { id: nextFlowId(e.attrs), ...DEFAULT_FLOW, followLink: true }));
}
