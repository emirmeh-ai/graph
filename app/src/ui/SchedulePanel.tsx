import { useMemo, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine } from '../engine/DiagramEngine';
import {
  COLUMNS,
  assignCableIds,
  buildSchedule,
  fieldChange,
  type EditableField,
  type ScheduleRow,
} from '../schedule/schedule';
import type { EditorController } from '../state/editor';

const baseName = (file: string) => file.replace(/\.(drawio|xml)$/i, '');

/** Commits on blur or Enter, reverts on Escape. Keyed by value so it resets when the diagram changes under it. */
function EditableCell({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className="w-full min-w-20 bg-transparent px-1 py-0.5 outline-none focus:bg-white focus:ring-1 focus:ring-blue-500 dark:focus:bg-slate-900"
    />
  );
}

export function SchedulePanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const rows = useMemo(() => buildSchedule(engine.getCells()), [engine, revision]);
  void revision;
  const unnumbered = rows.filter((r) => !r.cableId).length;
  const problems = rows.filter((r) => r.issues.length).length;

  const edit = (row: ScheduleRow, field: EditableField, value: string) =>
    engine.updateAttributes([fieldChange(row, field, value)]);

  return (
    <section
      aria-label="Cable schedule"
      className="flex max-h-[45vh] min-h-40 flex-col border-t border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-1 dark:border-slate-700">
        <h2 className="text-sm font-semibold">Cable schedule</h2>
        <span className="text-sm text-slate-600 dark:text-slate-300">
          {rows.length} {rows.length === 1 ? 'cable' : 'cables'}
          {problems > 0 && <span className="ml-2 text-amber-700 dark:text-amber-400">{problems} with issues</span>}
        </span>
        <span className="ml-auto flex gap-1">
          <button
            type="button"
            disabled={unnumbered === 0}
            onClick={() => engine.updateAttributes(assignCableIds(rows))}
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
          No cables yet. Connect two shapes and the link appears here.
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
              {rows.map((row) => {
                const selected = selectedIds.includes(row.id);
                return (
                  <tr
                    key={row.id}
                    aria-selected={selected}
                    onClick={() => engine.select([row.id])}
                    className={`border-b border-slate-100 dark:border-slate-800 ${
                      selected ? 'bg-blue-100 dark:bg-blue-950' : ''
                    } ${row.issues.length ? 'bg-amber-50 dark:bg-amber-950/40' : ''}`}
                    title={row.issues.join('. ') || undefined}
                  >
                    {COLUMNS.map((c) => (
                      <td key={c.key} className="px-1 py-0.5 align-top">
                        {c.editable ? (
                          <EditableCell
                            key={`${row.id}:${row[c.key as EditableField]}`}
                            label={`${c.label} of cable ${row.cableId || row.id}`}
                            value={row[c.key as EditableField]}
                            onCommit={(v) => edit(row, c.key as EditableField, v)}
                          />
                        ) : (
                          <span className="px-1">{String(row[c.key])}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
