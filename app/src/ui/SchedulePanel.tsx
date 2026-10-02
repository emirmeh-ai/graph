import { memo, useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine } from '../engine/DiagramEngine';
import {
  COLUMNS,
  assignCableIds,
  buildSchedule,
  editCell,
  usableScope,
  type ScheduleRow,
} from '../schedule/schedule';
import type { EditorController } from '../state/editor';
import { Button, Combobox, Select } from './controls';
import { SPEED_OPTIONS, normalizeSpeed, speedFilter, speedHint } from './SpeedField';
import { ROLES, shouldCommit } from './properties';
import { cellKey, composing, isFillDown, keyTarget, parseCellKey, parseScopeValue, rowAbove, scopeValue, type KeyInfo } from './scheduleKeys';

const focusCell = (rowId: string, col: string) =>
  // After the commit has re-rendered (a changed cable ID re-sorts the rows).
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cellKey(rowId, col))}"]`)?.focus(),
  );

/**
 * Commits on blur, Enter or Up/Down (which also move to the next/previous row, like a spreadsheet); Escape reverts.
 * Keyed by value so it resets when the diagram changes under it.
 */
function EditableCell({
  value,
  label,
  cell,
  onCommit,
  onMove,
}: {
  value: string;
  label: string;
  cell: string;
  onCommit: (v: string) => void;
  onMove: (e: KeyInfo) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  // Escape's setDraft has not landed when its blur runs, so the blur is told to skip the commit.
  const cancelled = useRef(false);
  return (
    <input
      aria-label={label}
      data-cell={cell}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (shouldCommit(draft, value, cancelled.current)) onCommit(draft);
        cancelled.current = false;
      }}
      onKeyDown={(e) => {
        const info = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
        if (composing(info)) return; // the IME owns Enter, arrows and Escape while composing
        if (e.key === 'Escape') {
          cancelled.current = true;
          setDraft(value);
          e.currentTarget.blur();
        } else if (onMove(info)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="w-full min-w-20 rounded-control border border-border-strong bg-transparent px-1 py-0.5 min-h-6 font-mono text-small text-text focus:bg-raised focus:ring-2 focus:ring-ring pointer-coarse:min-h-11"
    />
  );
}

/**
 * Link speed cell: the shared Combobox (presets plus free text) in a fixed-position portal, so the list escapes the
 * table's scroll container. While the list is open ArrowUp/ArrowDown/Enter belong to it (the Combobox consumes them);
 * closed, they reach onKeyDown and move rows like every other cell. Alt+ArrowDown, a click or typing opens the list.
 * The value is normalised by editCell, so typed text, a picked preset, paste and fill down all go the same way.
 */
function SpeedCell({ value, label, cell, onCommit, onMove }: Parameters<typeof EditableCell>[0]) {
  // The hint is screen-reader text inside the cell (a live region) plus a tooltip: the h-9 row must not grow or clip it.
  const hint = speedHint(value);
  return (
    <Combobox
      aria-label={label}
      data-cell={cell}
      value={value}
      options={SPEED_OPTIONS}
      filter={speedFilter}
      normalize={normalizeSpeed}
      portal
      openOnArrow={false}
      onCommit={onCommit}
      hint={hint || undefined}
      hintClassName="sr-only"
      title={hint || undefined}
      className="min-w-24 font-mono text-small"
      onKeyDown={(e) => {
        const info = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
        if (composing(info)) return;
        if (onMove(info)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/**
 * Device role: a select that writes on change (one undo step). An imported role we do not list stays shown, as in the
 * properties panel. Enter and Up/Down move rows instead of changing the value; Escape leaves the cell.
 */
function RoleCell({
  value,
  label,
  cell,
  onCommit,
  onMove,
}: {
  value: string;
  label: string;
  cell: string;
  onCommit: (v: string) => void;
  onMove: (e: KeyInfo) => boolean;
}) {
  const options = value && !(ROLES as readonly string[]).includes(value) ? [...ROLES, value] : ROLES;
  return (
    <select
      aria-label={label}
      data-cell={cell}
      value={value}
      onChange={(e) => onCommit(e.target.value)}
      onKeyDown={(e) => {
        const info = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
        if (composing(info)) return;
        if (e.key === 'Escape') e.currentTarget.blur();
        else if (onMove(info)) {
          e.preventDefault(); // otherwise the arrow keys change the role
          e.currentTarget.blur();
        }
      }}
      className="w-full min-w-24 rounded-control border border-border-strong bg-transparent px-0.5 py-0.5 min-h-6 text-small text-text focus:bg-raised focus:ring-2 focus:ring-ring pointer-coarse:min-h-11"
    >
      <option value="" />
      {options.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}

/**
 * Memoised so a change of selection alone re-renders only the rows whose selected state changed. Any edit rebuilds
 * every row object, so after an edit the whole table re-renders (about 30 ms at 500 rows).
 */
const Row = memo(function Row({
  row,
  selected,
  onSelect,
  onEdit,
  onMove,
  onFill,
}: {
  row: ScheduleRow;
  selected: boolean;
  onFill: (rowId: string, col: string) => void;
  onSelect: (id: string) => void;
  onEdit: (row: ScheduleRow, key: keyof ScheduleRow & string, value: string) => void;
  onMove: (rowId: string, col: string, e: KeyInfo) => boolean;
}) {
  return (
    <tr
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(row.id)}
      onFocus={() => !selected && onSelect(row.id)}
      onKeyDown={(e) => {
        // Ctrl+D on a cell: fill down from the row above, through the same normaliser as typing.
        if (!isFillDown({ ...e, isComposing: e.nativeEvent.isComposing })) return;
        const cell = parseCellKey((e.target as HTMLElement).closest('[data-cell]')?.getAttribute('data-cell'));
        if (!cell) return;
        e.preventDefault();
        onFill(cell.rowId, cell.col);
      }}
      className={`h-9 border-b border-border ${selected ? 'bg-accent-soft' : ''} ${
        row.issues.length && !selected ? 'bg-warning/10' : ''
      }`}
      title={row.issues.join('. ') || undefined}
    >
      {COLUMNS.map((c, index) => {
        const value = String(row[c.key] ?? '');
        const props = {
          cell: cellKey(row.id, c.key),
          label: `${c.label} of cable ${row.cableId || row.id}`,
          value,
          onCommit: (v: string) => onEdit(row, c.key, v),
          onMove: (e: KeyInfo) => onMove(row.id, c.key, e),
        };
        const role = c.key === 'fromRole' || c.key === 'toRole';
        // A role with no device at that end has nothing to write to.
        const editable = c.editable && !(role && !(c.key === 'fromRole' ? row.fromId : row.toId));
        return (
          // The selected row is marked by a 2px accent-text bar on its first cell as well as the fill (never a fill alone).
          <td key={c.key} className={`px-1 py-0 align-middle ${c.key === 'linkSpeed' ? 'min-w-28' : ''} ${index === 0 ? `border-l-2 ${selected ? 'border-accent-text' : 'border-transparent'}` : ''}`}>
            {index === 0 && row.issues.length > 0 && (
              <span className="sr-only">Issues: {row.issues.join('. ')}. </span>
            )}
            {editable && c.key === 'linkSpeed' ? (
              <SpeedCell {...props} />
            ) : editable && role ? (
              <RoleCell {...props} />
            ) : editable ? (
              <EditableCell key={`${row.id}:${value}`} {...props} />
            ) : (
              // Read-only: device names such as "core-sw-1" should not break at the hyphen.
              <span className="whitespace-nowrap px-1 font-mono text-small text-text">{value}</span>
            )}
          </td>
        );
      })}
    </tr>
  );
});

export function SchedulePanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  const storedScope = useStore(controller.store, (s) => s.scheduleScope);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const cells = useMemo(() => engine.getCells(), [engine, revision]);
  const layers = useMemo(() => engine.listLayers(), [engine, revision]);
  void revision;
  // A layer scope whose layer was hidden, removed or undone shows the whole diagram (and the select says so).
  const scope = useMemo(() => usableScope(storedScope, layers), [storedScope, layers]);
  const rows = useMemo(() => buildSchedule(cells, scope), [cells, scope]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  // Assign IDs numbers every cable in the diagram, whatever the scope, so numbering never collides.
  const allRows = useMemo(() => (scope.kind === 'all' ? rows : buildSchedule(cells)), [cells, rows, scope]);
  const headingId = useId();
  const unnumbered = allRows.filter((r) => !r.cableId).length;
  const problems = rows.filter((r) => r.issues.length).length;

  // Stable callbacks (a ref holds the latest row order) so a selection change does not re-render every memoised row.
  const rowIds = useRef<string[]>([]);
  rowIds.current = rows.map((r) => r.id);
  const rowById = useRef(new Map<string, ScheduleRow>());
  rowById.current = new Map(rows.map((r) => [r.id, r]));
  const handlers = useMemo(
    () => ({
      select: (id: string) => engine.select([id]),
      edit: (row: ScheduleRow, key: keyof ScheduleRow & string, value: string) => {
        const change = editCell(row, key, value);
        if (change?.kind === 'attrs') engine.updateAttributes(change.changes);
        else if (change?.kind === 'label') engine.setLabelText(change.id, change.label);
      },
      fill: (rowId: string, col: string) => {
        const source = rowAbove(rowIds.current, rowId);
        const from = source === undefined ? undefined : rowById.current.get(source);
        const to = rowById.current.get(rowId);
        if (!from || !to || !(col in from)) return;
        const change = editCell(to, col as keyof ScheduleRow & string, String(from[col as keyof ScheduleRow] ?? ''));
        if (change?.kind === 'attrs') engine.updateAttributes(change.changes);
        else if (change?.kind === 'label') engine.setLabelText(change.id, change.label);
      },
      move: (rowId: string, col: string, e: KeyInfo) => {
        const target = keyTarget(rowIds.current, rowId, col, e);
        if (target === undefined) return false;
        if (target) focusCell(target.rowId, target.col);
        return true;
      },
    }),
    [engine],
  );

  return (
    <section
      aria-label="Cable schedule"
      className="flex max-h-[45vh] min-h-40 flex-col rounded-card border border-border bg-raised text-text shadow-float"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1">
        <h2 id={headingId} className="text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Cable schedule</h2>
        <Select
          aria-label="Schedule scope"
          value={scopeValue(scope)}
          onChange={(e) => controller.setScheduleScope(parseScopeValue(e.target.value))}
          title="Which cables to list (Export CSV and Export PDF use the same)"
        >
          <option value="all">Whole diagram</option>
          {layers
            .filter((l) => l.visible)
            .map((l) => (
              <option key={l.id} value={`layer:${l.id}`}>
                Layer: {l.name}
              </option>
            ))}
          {scope.kind === 'selection' ? (
            <option value="selection">Selection ({scope.ids.length} picked)</option>
          ) : (
            <option value="selection" disabled={selectedIds.length === 0}>
              Selected items
            </option>
          )}
        </Select>
        {scope.kind === 'selection' && (
          <Button
            variant="outline"
            disabled={selectedIds.length === 0}
            onClick={() => controller.setScheduleScope('selection')}
            title="Replace the picked items with the current selection"
          >
            Use current selection
          </Button>
        )}
        <span className="text-body text-text-muted">
          {rows.length} {rows.length === 1 ? 'cable' : 'cables'}
          {problems > 0 && <span className="ml-2 text-warning-text">{problems} with issues</span>}
        </span>
        <span className="ml-auto flex gap-1">
          <Button
            variant="outline"
            disabled={unnumbered === 0}
            onClick={() => engine.updateAttributes(assignCableIds(allRows))}
            title="Give every cable without an ID the next free C-nnn"
          >
            Assign IDs{unnumbered > 0 ? ` (${unnumbered})` : ''}
          </Button>
          <Button
            variant="outline"
            disabled={rows.length === 0}
            onClick={() => controller.exportSchedule('csv')}
          >
            Export CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => void controller.exportDiagram('pdf')}
            title="PDF with the diagram and this schedule"
          >
            Export PDF
          </Button>
          <Button
            variant="outline"
            onClick={() => controller.toggleSchedule(false)}
          >
            Close
          </Button>
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="px-3 py-4 text-body text-text-muted">
          {scope.kind === 'all'
            ? 'No cables yet. Connect two shapes and the link appears here.'
            : 'No cables in this scope. Choose "Whole diagram" to see them all.'}
        </p>
      ) : (
        // scroll-pt-9: a focused cell scrolls into view below the 36px sticky header, not under it.
        <div className="scroll-pt-9 overflow-auto rounded-b-card">
          <table aria-labelledby={headingId} className="w-full border-collapse text-body">
            <thead className="sticky top-0 z-10 bg-panel">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col" className="h-9 border-b border-border-strong px-2 py-0 text-left text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  selected={selected.has(row.id)}
                  onSelect={handlers.select}
                  onEdit={handlers.edit}
                  onMove={handlers.move}
                  onFill={handlers.fill}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
