import { memo, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine } from '../engine/DiagramEngine';
import {
  COLUMNS,
  assignCableIds,
  buildSchedule,
  fieldChange,
  usableScope,
  type EditableField,
  type ScheduleRow,
} from '../schedule/schedule';
import type { EditorController } from '../state/editor';
import { shouldCommit } from './properties';
import { cellKey, composing, keyTarget, parseScopeValue, scopeValue, type KeyInfo } from './scheduleKeys';

const focusCell = (rowId: string, col: string) =>
  // After the commit has re-rendered (a changed cable ID re-sorts the rows).
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(`[data-cell="${CSS.escape(cellKey(rowId, col))}"]`)?.focus(),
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
      className="w-full min-w-20 bg-transparent px-1 py-0.5 outline-none focus:bg-white focus:ring-1 focus:ring-blue-500 dark:focus:bg-slate-900"
    />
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
}: {
  row: ScheduleRow;
  selected: boolean;
  onSelect: (id: string) => void;
  onEdit: (row: ScheduleRow, field: EditableField, value: string) => void;
  onMove: (rowId: string, col: string, e: KeyInfo) => boolean;
}) {
  return (
    <tr
      aria-selected={selected}
      onClick={() => onSelect(row.id)}
      onFocus={() => !selected && onSelect(row.id)}
      className={`border-b border-slate-100 dark:border-slate-800 ${selected ? 'bg-blue-100 dark:bg-blue-950' : ''} ${
        row.issues.length ? 'bg-amber-50 dark:bg-amber-950/40' : ''
      }`}
      title={row.issues.join('. ') || undefined}
    >
      {COLUMNS.map((c) => (
        <td key={c.key} className="px-1 py-0.5 align-top">
          {c.editable ? (
            <EditableCell
              key={`${row.id}:${row[c.key as EditableField]}`}
              cell={cellKey(row.id, c.key)}
              label={`${c.label} of cable ${row.cableId || row.id}`}
              value={row[c.key as EditableField]}
              onCommit={(v) => onEdit(row, c.key as EditableField, v)}
              onMove={(e) => onMove(row.id, c.key, e)}
            />
          ) : (
            // Device names such as "core-sw-1" should not break at the hyphen; the free-text label may wrap.
            <span className={`px-1 ${c.key === 'label' ? '' : 'whitespace-nowrap'}`}>{String(row[c.key])}</span>
          )}
        </td>
      ))}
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
  const unnumbered = allRows.filter((r) => !r.cableId).length;
  const problems = rows.filter((r) => r.issues.length).length;

  // Stable callbacks (a ref holds the latest row order) so a selection change does not re-render every memoised row.
  const rowIds = useRef<string[]>([]);
  rowIds.current = rows.map((r) => r.id);
  const handlers = useMemo(
    () => ({
      select: (id: string) => engine.select([id]),
      edit: (row: ScheduleRow, field: EditableField, value: string) => engine.updateAttributes([fieldChange(row, field, value)]),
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
      className="flex max-h-[45vh] min-h-40 flex-col border-t border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-1 dark:border-slate-700">
        <h2 className="text-sm font-semibold">Cable schedule</h2>
        <select
          aria-label="Schedule scope"
          value={scopeValue(scope)}
          onChange={(e) => controller.setScheduleScope(parseScopeValue(e.target.value))}
          className="rounded border border-slate-300 bg-transparent px-1 py-0.5 text-sm dark:border-slate-600 dark:bg-slate-900"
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
        </select>
        {scope.kind === 'selection' && (
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => controller.setScheduleScope('selection')}
            className="rounded px-2 py-1 text-sm hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-slate-700"
            title="Replace the picked items with the current selection"
          >
            Use current selection
          </button>
        )}
        <span className="text-sm text-slate-600 dark:text-slate-300">
          {rows.length} {rows.length === 1 ? 'cable' : 'cables'}
          {problems > 0 && <span className="ml-2 text-amber-700 dark:text-amber-400">{problems} with issues</span>}
        </span>
        <span className="ml-auto flex gap-1">
          <button
            type="button"
            disabled={unnumbered === 0}
            onClick={() => engine.updateAttributes(assignCableIds(allRows))}
            className="rounded px-2 py-1 text-sm hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-slate-700"
            title="Give every cable without an ID the next free C-nnn"
          >
            Assign IDs{unnumbered > 0 ? ` (${unnumbered})` : ''}
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => controller.exportSchedule('csv')}
            className="rounded px-2 py-1 text-sm hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-slate-700"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void controller.exportDiagram('pdf')}
            className="rounded px-2 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700"
            title="PDF with the diagram and this schedule"
          >
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => controller.toggleSchedule(false)}
            className="rounded px-2 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            Close
          </button>
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="px-3 py-4 text-sm text-slate-600 dark:text-slate-300">
          {scope.kind === 'all'
            ? 'No cables yet. Connect two shapes and the link appears here.'
            : 'No cables in this scope. Choose "Whole diagram" to see them all.'}
        </p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="border-b border-slate-300 px-2 py-1 text-left font-medium dark:border-slate-600">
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
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
