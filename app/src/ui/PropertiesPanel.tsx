import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { CellInfo, ConnectorType, DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Input, Select } from './controls';
import { Icon } from './Icon';
import { CONNECTOR_TYPES, ROLES, attrChange, connectorTypeOf, labelText, panelModel, shouldCommit } from './properties';
import { composing } from './scheduleKeys';
import { Section, useSectionState } from './Section';

/** Commits on blur or Enter, reverts on Escape; never per keystroke, so one edit is one undo step. */
function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  const id = useId();
  return (
    <div className="text-small text-text-muted">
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
    <div className="text-small text-text-muted">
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
const SECTION_KEY = 'graph.inspector.sections';
const openByDefault = () => true;

/**
 * Inspector content: shape title and type, then collapsible Text and Details sections (open/closed remembered). The engine
 * exposes no geometry or style setters yet, so there are no Geometry/Style sections; ColorField and NumberField are ready for them.
 */
export function PropertiesPanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const model = useMemo(() => panelModel(engine.getCells(), selectedIds), [engine, revision, selectedIds]);
  void revision;
  const sections = useSectionState(SECTION_KEY, openByDefault);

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
  const section = (id: string, title: string, children: ReactNode) => (
    <Section title={title} open={sections.isOpen(id)} onToggle={() => sections.toggle(id)}>
      <div className="space-y-2">{children}</div>
    </Section>
  );
  const heading = (title: string, type: string) => (
    <header className="px-1 pb-2">
      <h2 className="truncate text-title font-semibold text-text" title={title}>
        {title}
      </h2>
      <p className="text-micro uppercase tracking-[0.04em] text-text-muted">{type}</p>
    </header>
  );
  const empty = (line: string) => (
    <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
      <Icon name="select" size={20} className="text-text-muted" />
      <h2 className="sr-only">Properties</h2>
      <p className="text-body text-text-muted">{line}</p>
    </div>
  );

  return (
    <div data-panel="Properties" className="min-h-0 w-full flex-1 overflow-auto bg-transparent p-2 text-text">
      {model.kind === 'none' && empty('Select a shape or connector to edit it.')}
      {model.kind === 'multi' && empty(`${model.count} items selected. Select one to edit it.`)}
      {model.kind === 'vertex' && (
        <>
          {heading(labelText(model.cell) || 'Untitled shape', model.cell.attrs.role ? `Shape · ${model.cell.attrs.role}` : 'Shape')}
          {section('text', 'Text', labelField(model.cell))}
          {section(
            'details',
            'Details',
            <>
              <SelectField
                key={`${model.cell.id}:role:${model.cell.attrs.role ?? ''}`}
                label="Role"
                value={model.cell.attrs.role ?? ''}
                options={ROLE_OPTIONS}
                onCommit={(v) => engine.updateAttributes([attrChange(model.cell.id, 'role', v)])}
              />
              {text(model.cell, 'VLAN', 'vlan')}
              {text(model.cell, 'Circuit', 'circuit')}
            </>,
          )}
        </>
      )}
      {model.kind === 'edge' && (
        <>
          {heading(
            labelText(model.cell) || 'Untitled connector',
            `Connector · ${CONNECTOR_TYPES.find((t) => t.value === connectorTypeOf(model.cell))?.label ?? 'default type'}`,
          )}
          {section('text', 'Text', labelField(model.cell))}
          {section(
            'details',
            'Details',
            <>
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
            </>,
          )}
        </>
      )}
      {(model.kind === 'vertex' || model.kind === 'edge') && (
        <p className="px-1 pt-1 text-small text-text-muted">Text fields apply when you press Enter or leave the field. Esc cancels.</p>
      )}
    </div>
  );
}
