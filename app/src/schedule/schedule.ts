import type { AttributeChange, CellInfo, LayerInfo } from '../engine/DiagramEngine';
import { htmlToText } from '../engine/htmlText';
import { LINK_SPEED_ATTR, speedChange, speedOf } from '../engine/linkSpeed';

/**
 * The cable schedule is a view over the diagram: one row per edge, filled from the edge's
 * attributes and from the attributes/labels of the two devices it joins. Nothing here is stored
 * separately; editing a row writes the edge's attributes back (see FIELD_ATTR).
 *
 * The attribute names are ours (the fixtures use the same ones). They are a choice, not something
 * draw.io or any vendor defines.
 */

export type EditableField =
  | 'cableId'
  | 'linkType'
  | 'connectorType'
  | 'linkSpeed'
  | 'cable'
  | 'fromPort'
  | 'toPort'
  | 'length'
  | 'vlan'
  | 'circuit'
  | 'notes';

/** Edge attribute behind each editable column. `port_a` is the source end, `port_b` the target end. */
export const FIELD_ATTR: Record<EditableField, string> = {
  cableId: 'cable_id',
  linkType: 'link_type',
  connectorType: 'connector_type',
  linkSpeed: LINK_SPEED_ATTR,
  cable: 'cable',
  fromPort: 'port_a',
  toPort: 'port_b',
  length: 'length',
  vlan: 'vlan',
  circuit: 'circuit',
  notes: 'notes',
};

export interface ScheduleRow extends Record<EditableField, string> {
  /** Edge id. */
  id: string;
  /** Edge label as text. Real draw.io files often keep link facts ("Gi0/1", "10G fibre") there. */
  label: string;
  /** Link speed in bits per second, recomputed from the text; null when blank or not a speed. Sorts the column. */
  speedBps: number | null;
  fromDevice: string;
  /** Device `role` attribute (the properties panel edits it). */
  fromRole: string;
  toDevice: string;
  toRole: string;
  /** Device cell ids; undefined when that end is not connected. Role edits write to these. */
  fromId?: string;
  toId?: string;
  /** Device `vlan` / `circuit` (panel-editable). In the CSV only; the table and PDF are wide enough already. */
  fromVlan: string;
  fromCircuit: string;
  toVlan: string;
  toCircuit: string;
  /** Position of the edge in the document; the tie-breaker for sorting. */
  order: number;
  issues: string[];
}

export interface Column {
  key: keyof ScheduleRow & string;
  label: string;
  editable: boolean;
}

/** Columns whose edit writes somewhere other than an edge attribute. */
export type OtherEditable = 'fromRole' | 'toRole' | 'label';

export const COLUMNS: Column[] = [
  { key: 'cableId', label: 'Cable ID', editable: true },
  { key: 'linkType', label: 'Link type', editable: true },
  // Read-only here: the type also drives the edge's line style, so it is set from the properties panel or toolbar.
  { key: 'connectorType', label: 'Connector', editable: false },
  // Edited through the speed normaliser: writes link_speed and link_speed_bps together (see editCell).
  { key: 'linkSpeed', label: 'Speed', editable: true },
  { key: 'cable', label: 'Cable', editable: true },
  // Device names are read-only (rename on the canvas). A role edit writes `role` on the device, so every row of it changes.
  { key: 'fromDevice', label: 'From device', editable: false },
  { key: 'fromRole', label: 'From role', editable: true },
  { key: 'fromPort', label: 'From port', editable: true },
  { key: 'toDevice', label: 'To device', editable: false },
  { key: 'toRole', label: 'To role', editable: true },
  { key: 'toPort', label: 'To port', editable: true },
  { key: 'length', label: 'Length', editable: true },
  { key: 'vlan', label: 'VLAN', editable: true },
  { key: 'circuit', label: 'Circuit', editable: true },
  { key: 'notes', label: 'Notes', editable: true },
  // Edited as plain text, like the properties panel; an unedited HTML label is never rewritten.
  { key: 'label', label: 'Label', editable: true },
];

/** The CSV has the table's columns plus the devices' VLAN and circuit at both ends. */
export const CSV_COLUMNS: Column[] = [
  ...COLUMNS.map((c) => (c.key === 'linkSpeed' ? { ...c, label: 'Link speed' } : c)),
  { key: 'speedBps', label: 'Speed (bps)', editable: false },
  { key: 'fromVlan', label: 'From VLAN', editable: false },
  { key: 'fromCircuit', label: 'From circuit', editable: false },
  { key: 'toVlan', label: 'To VLAN', editable: false },
  { key: 'toCircuit', label: 'To circuit', editable: false },
];

/**
 * Which cables the schedule lists. Hidden layers are always left out. `selection` holds a snapshot of the
 * selected ids taken when the scope was chosen, so selecting a row afterwards does not shrink the table.
 */
export type ScheduleScope = { kind: 'all' } | { kind: 'layer'; layerId: string } | { kind: 'selection'; ids: string[] };

export const ALL: ScheduleScope = { kind: 'all' };

export const selectionScope = (ids: readonly string[]): ScheduleScope => ({ kind: 'selection', ids: [...ids] });

/**
 * The scope actually applied: a layer scope whose layer was hidden, removed, or undone away (or is missing after a
 * load) falls back to the whole diagram rather than showing an empty table for a layer the user cannot see.
 */
export function usableScope(scope: ScheduleScope, layers: readonly LayerInfo[]): ScheduleScope {
  if (scope.kind !== 'layer') return scope;
  return layers.some((l) => l.id === scope.layerId && l.visible) ? scope : ALL;
}

/** An edge is in a selection when it is selected, or either end is a selected shape or inside a selected group. */
function inScope(scope: ScheduleScope, edge: CellInfo, byId: Map<string, CellInfo>): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'layer') return edge.layer === scope.layerId;
  const picked = new Set(scope.ids);
  const under = (id: string | undefined) => {
    for (let c = id ? byId.get(id) : undefined; c; c = c.parent ? byId.get(c.parent) : undefined) if (picked.has(c.id)) return true;
    return false;
  };
  return picked.has(edge.id) || under(edge.source) || under(edge.target);
}

/** Labels may be HTML (draw.io writes `html=1` labels); the schedule wants the text. */
export function plainText(label: string): string {
  return htmlToText(label, false);
}

function deviceName(cell: CellInfo | undefined, fallbackId: string | undefined): string {
  if (!cell) return '';
  return cell.attrs.hostname?.trim() || plainText(cell.label) || fallbackId || '';
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function buildSchedule(cells: CellInfo[], scope: ScheduleScope = ALL): ScheduleRow[] {
  const byId = new Map(cells.map((c) => [c.id, c]));
  const rows: ScheduleRow[] = cells
    .filter((c) => c.kind === 'edge' && !c.hidden && !c.free) // edges on a hidden layer stay out, as they do in the SVG; so do free lines, which join nothing
    .map((edge, order) => {
      const from = edge.source ? byId.get(edge.source) : undefined;
      const to = edge.target ? byId.get(edge.target) : undefined;
      const a = edge.attrs;
      const issues: string[] = [];
      if (!from && !to) issues.push('Not connected at either end');
      else if (!from) issues.push('Not connected at the from end');
      else if (!to) issues.push('Not connected at the to end');
      const speed = speedOf(a);
      return {
        id: edge.id,
        order,
        cableId: a[FIELD_ATTR.cableId] ?? '',
        linkType: a[FIELD_ATTR.linkType] ?? '',
        connectorType: a[FIELD_ATTR.connectorType] ?? '',
        linkSpeed: speed.text,
        speedBps: speed.bps,
        cable: a[FIELD_ATTR.cable] ?? '',
        label: plainText(edge.label),
        fromDevice: deviceName(from, edge.source),
        fromRole: from?.attrs.role ?? '',
        fromId: from?.id,
        fromVlan: from?.attrs.vlan ?? '',
        fromCircuit: from?.attrs.circuit ?? '',
        fromPort: a[FIELD_ATTR.fromPort] ?? '',
        toDevice: deviceName(to, edge.target),
        toRole: to?.attrs.role ?? '',
        toId: to?.id,
        toVlan: to?.attrs.vlan ?? '',
        toCircuit: to?.attrs.circuit ?? '',
        toPort: a[FIELD_ATTR.toPort] ?? '',
        length: a[FIELD_ATTR.length] ?? '',
        vlan: a[FIELD_ATTR.vlan] ?? '',
        circuit: a[FIELD_ATTR.circuit] ?? '',
        notes: a[FIELD_ATTR.notes] ?? '',
        issues,
      };
    });

  const seen = new Map<string, number>();
  for (const r of rows) if (r.cableId) seen.set(r.cableId, (seen.get(r.cableId) ?? 0) + 1);
  for (const r of rows) if (r.cableId && seen.get(r.cableId)! > 1) r.issues.push('Duplicate cable ID');

  // Duplicates are counted over the whole diagram above, then narrowed to the scope.
  const shown = scope.kind === 'all' ? rows : rows.filter((r) => inScope(scope, byId.get(r.id)!, byId));
  // Numeric-aware, blanks last, document order for ties.
  return shown.sort((x, y) => {
    if (!x.cableId !== !y.cableId) return x.cableId ? -1 : 1;
    return collator.compare(x.cableId, y.cableId) || x.order - y.order;
  });
}

/** Attribute change for editing one cell of the table. */
export function fieldChange(row: Pick<ScheduleRow, 'id'>, field: EditableField, value: string): AttributeChange {
  return { id: row.id, attrs: { [FIELD_ATTR[field]]: value.trim() || null } };
}

export type CellEdit = { kind: 'attrs'; changes: AttributeChange[] } | { kind: 'label'; id: string; label: string };

const isField = (key: string): key is EditableField => key in FIELD_ATTR;

/**
 * What editing one table cell writes: an edge attribute, the `role` of the device at that end, or the edge label.
 * Null when the cell is not editable (device names, connector type, a role with no device at that end).
 */
export function editCell(row: ScheduleRow, key: keyof ScheduleRow & string, value: string): CellEdit | null {
  if (key === 'fromRole' || key === 'toRole') {
    const device = key === 'fromRole' ? row.fromId : row.toId;
    return device ? { kind: 'attrs', changes: [{ id: device, attrs: { role: value.trim() || null } }] } : null;
  }
  if (key === 'label') return { kind: 'label', id: row.id, label: value };
  if (key === 'linkSpeed') return { kind: 'attrs', changes: [speedChange(row.id, value)] };
  const column = COLUMNS.find((c) => c.key === key);
  if (!column?.editable || !isField(key)) return null;
  return { kind: 'attrs', changes: [fieldChange(row, key, value)] };
}

/**
 * Gives every edge without a cable ID the next free `C-001`, `C-002`, ... in document order.
 * Existing IDs are never touched, and numbering continues after the highest `C-nnn` in use.
 */
export function assignCableIds(rows: ScheduleRow[], prefix = 'C-', width = 3): AttributeChange[] {
  const used = new Set(rows.map((r) => r.cableId).filter(Boolean));
  let n = 0;
  for (const id of used) {
    const m = id.startsWith(prefix) ? /^\d+$/.exec(id.slice(prefix.length)) : null;
    if (m) n = Math.max(n, Number(m[0]));
  }
  const changes: AttributeChange[] = [];
  for (const row of [...rows].sort((a, b) => a.order - b.order)) {
    if (row.cableId) continue;
    let id: string;
    do id = `${prefix}${String(++n).padStart(width, '0')}`;
    while (used.has(id));
    used.add(id);
    changes.push({ id: row.id, attrs: { [FIELD_ATTR.cableId]: id } });
  }
  return changes;
}

/**
 * A value a spreadsheet would run as a formula gets a leading apostrophe so it opens as text. A leading '-' is a
 * formula too ("-2+3+cmd|..."), unless the whole value is a plain number.
 */
export const guard = (v: string) => (/^[=+@\t\r]/.test(v) || (v.startsWith('-') && !/^-\d+(\.\d+)?$/.test(v)) ? `'${v}` : v);

export const quote = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/**
 * Ordering of two rows by speed: parsed speeds ascending, then unparseable text (by text), then blanks last.
 * Not applied by buildSchedule (which sorts by cable ID); exported for column sorting.
 */
export function compareSpeed(x: Pick<ScheduleRow, 'speedBps' | 'linkSpeed'>, y: Pick<ScheduleRow, 'speedBps' | 'linkSpeed'>): number {
  const rank = (r: Pick<ScheduleRow, 'speedBps' | 'linkSpeed'>) => (r.speedBps !== null ? 0 : r.linkSpeed ? 1 : 2);
  const d = rank(x) - rank(y);
  if (d) return d;
  if (x.speedBps !== null && y.speedBps !== null) return x.speedBps - y.speedBps;
  return collator.compare(x.linkSpeed, y.linkSpeed);
}

export function scheduleToCsv(rows: ScheduleRow[]): string {
  const lines = [CSV_COLUMNS.map((c) => quote(c.label)).join(',')];
  for (const r of rows) lines.push(CSV_COLUMNS.map((c) => quote(guard(String(r[c.key] ?? '')))).join(','));
  return lines.join('\r\n') + '\r\n';
}
