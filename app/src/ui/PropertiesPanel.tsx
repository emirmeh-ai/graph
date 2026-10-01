import { useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { CellInfo, ConnectorType, DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Input, Select } from './controls';
import { CONNECTOR_TYPES, ROLES, attrChange, connectorTypeOf, labelText, panelModel, shouldCommit } from './properties';
import { composing } from './scheduleKeys';


/** Commits on blur or Enter, reverts on Escape; never per keystroke, so one edit is one undo step. */
function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  const id = useId();
  return (
    <div className="text-xs text-slate-600 dark:text-slate-300">
      <label htmlFor={id} className="block">
        {label}
      </label>
      <Input
        id={id}
        placeholder={`Enter ${label.toLowerCase()}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (shouldCommit(draft, value, cancelled.current)) onCommit(draft);
          cancelled.current = false;
        }}
        onKeyDown={(e) => {
          if (composing({ isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return; // the IME owns Enter/Escape
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            cancelled.current = true;
            setDraft(value);
            e.currentTarget.blur();
          }
        }}
        className="w-full"
      />
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  onCommit,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onCommit: (v: string) => void;
}) {
  // A role we do not list (from an imported file) stays visible instead of silently blanking.
  const id = useId();
  const shown = value && !options.some((o) => o.value === value) ? [...options, { value, label: value }] : options;
  return (
    <div className="text-xs text-slate-600 dark:text-slate-300">
      <label htmlFor={id} className="block">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onCommit(e.target.value)} className="w-full">
        <option value="">None</option>
        {shown.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }));

export function PropertiesPanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const model = useMemo(() => panelModel(engine.getCells(), selectedIds), [engine, revision, selectedIds]);
  void revision;

  // Fields are keyed by cell and stored value, so they reset after an undo or when another cell is selected.
  const text = (cell: CellInfo, label: string, attr: string) => (
    <TextField
      key={`${cell.id}:${attr}:${cell.attrs[attr] ?? ''}`}
      label={label}
      value={cell.attrs[attr] ?? ''}
      onCommit={(v) => engine.updateAttributes([attrChange(cell.id, attr, v)])}
    />
  );
  const labelField = (cell: CellInfo) => (
    <TextField
      key={`${cell.id}:label:${cell.label}`}
      label="Label"
      value={labelText(cell)}
      onCommit={(v) => engine.setLabelText(cell.id, v)}
    />
  );

  return (
    <aside
      aria-label="Properties"
      className="min-h-0 w-56 flex-1 space-y-2 overflow-auto border-l border-slate-300 bg-white p-3 dark:border-slate-600 dark:bg-slate-900"
    >
      <h2 className="text-sm font-semibold">Properties</h2>
      {model.kind === 'none' && (
        <p className="text-sm text-slate-600 dark:text-slate-300">Select a shape or connector to edit it.</p>
      )}
      {model.kind === 'multi' && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{model.count} items selected. Select one to edit it.</p>
      )}
      {model.kind === 'vertex' && (
        <>
          {labelField(model.cell)}
          <SelectField
            key={`${model.cell.id}:role:${model.cell.attrs.role ?? ''}`}
            label="Role"
            value={model.cell.attrs.role ?? ''}
            options={ROLE_OPTIONS}
            onCommit={(v) => engine.updateAttributes([attrChange(model.cell.id, 'role', v)])}
          />
          {text(model.cell, 'VLAN', 'vlan')}
          {text(model.cell, 'Circuit', 'circuit')}
        </>
      )}
      {model.kind === 'edge' && (
        <>
          {labelField(model.cell)}
          <SelectField
            key={`${model.cell.id}:type:${connectorTypeOf(model.cell)}`}
            label="Connector type"
            value={connectorTypeOf(model.cell)}
            // Selection only: the default for new edges is the toolbar's business.
            onCommit={(v) => controller.setSelectionConnectorType((v || null) as ConnectorType | null)}
            options={CONNECTOR_TYPES}
          />
          {text(model.cell, 'Circuit', 'circuit')}
          {text(model.cell, 'VLAN', 'vlan')}
        </>
      )}
      {(model.kind === 'vertex' || model.kind === 'edge') && (
        <p className="text-xs text-slate-600 dark:text-slate-300">Text fields apply when you press Enter or leave the field. Esc cancels.</p>
      )}
    </aside>
  );
}
