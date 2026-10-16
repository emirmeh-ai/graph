import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { CellInfo, ConnectorType, DiagramEngine, ShapeKind } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { speedChange, speedOf } from '../engine/linkSpeed';
import { NumberField } from './NumberField';
import { ColorField, normalizeHex } from './ColorField';
import { Button, Input, Select } from './controls';
import { Icon } from './Icon';
import { CONNECTOR_TYPES, ROLES, attrChange, bulkAnimateChanges, bulkSpeedChanges, connectorTypeOf, labelText, panelModel, sharedSpeed, shouldCommit } from './properties';
import { composing } from './scheduleKeys';
import { Section, useSectionState } from './Section';
import { SpeedField } from './SpeedField';
import { ARROWHEAD_CHOICES, BRANCH_CHOICES, FONT_FAMILIES, FONT_SIZE_RANGE, fontFamilyOf, fontFamilyPatch, fontFlag, fontFlagPatch, fontSizeOf, fontSizePatch, NODE_COLORS, PROTOCOLS, ROUTING_CHOICES, SHAPE_CHOICES, branchOf, arrowheadsOf, arrowheadsPatch, branchPatch, nodeColorOf, nodeColorPatch, routingOf, shapeOf, shapePatch } from './styling';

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

/** Family, size, bold, italic and colour of a cell's label. Applies to every selected cell of `kind`. */
function FontFields({ cell, kind, engine }: { cell: CellInfo; kind: 'vertex' | 'edge'; engine: DiagramEngine }) {
  const style = cell.style;
  const colour = normalizeHex(style?.fontColor ?? '');
  const flag = (f: 'bold' | 'italic', label: string) => (
    <Button variant={fontFlag(style, f) ? 'primary' : 'outline'} aria-pressed={fontFlag(style, f)} onClick={() => engine.styleSelection(fontFlagPatch(style, f, !fontFlag(style, f)), kind)}>
      {label}
    </Button>
  );
  return (
    <>
      <SelectField
        key={`${cell.id}:font:${fontFamilyOf(style)}`}
        label="Font"
        value={fontFamilyOf(style)}
        options={FONT_FAMILIES}
        noneLabel="Default"
        onCommit={(v) => engine.styleSelection(fontFamilyPatch(v), kind)}
      />
      <NumberField
        key={`${cell.id}:size:${fontSizeOf(style)}`}
        label="Size"
        value={fontSizeOf(style)}
        unit="px"
        min={FONT_SIZE_RANGE.min}
        max={FONT_SIZE_RANGE.max}
        onCommit={(n) => engine.styleSelection(fontSizePatch(n), kind)}
      />
      <div role="group" aria-label="Text style" className="flex gap-1">
        {flag('bold', 'Bold')}
        {flag('italic', 'Italic')}
      </div>
      <ColorField
        key={`${cell.id}:fontcolor:${colour ?? ''}`}
        label="Text color"
        value={colour ?? '#1f2937'}
        swatches={NODE_COLORS}
        onCommit={(hex) => engine.styleSelection({ fontColor: hex }, kind)}
      />
      {colour && (
        <Button variant="outline" className="w-full" onClick={() => engine.styleSelection({ fontColor: null }, kind)}>
          Default text color
        </Button>
      )}
    </>
  );
}

function SelectField({
  label,
  value,
  options,
  onCommit,
  allowNone = true,
  noneLabel = 'None',
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onCommit: (v: string) => void;
  /** Offer an empty "None" choice (a role may be unset; a shape always has a kind). */
  allowNone?: boolean;
  /** Text of the empty choice. */
  noneLabel?: string;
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
        {allowNone && <option value="">{noneLabel}</option>}
        {shown.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Row of toggle buttons, one pressed; clicking one commits it. */
function ChoiceRow<T extends string>({ label, value, choices, onCommit }: { label: string; value: T | null; choices: { value: T; label: string }[]; onCommit: (v: T) => void }) {
  return (
    <div className="text-small text-text-muted">
      <span className="block">{label}</span>
      <div role="group" aria-label={label} className="mt-1 flex flex-wrap gap-1">
        {choices.map((c) => (
          <Button key={c.value} variant="outline" active={c.value === value} onClick={() => c.value !== value && onCommit(c.value)} className="flex-1">
            {c.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Line weight in px; commits on blur or Enter, reverts on Escape or text that is not a positive number. */
function WeightField({ value, onCommit }: { value: string; onCommit: (px: number) => void }) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  const id = useId();
  return (
    <div className="text-small text-text-muted">
      <label htmlFor={id} className="block">
        Line weight (px)
      </label>
      <Input
        id={id}
        type="number"
        min={0.5}
        step={0.5}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const n = Number(draft);
          if (!cancelled.current && draft.trim() !== '' && Number.isFinite(n) && n > 0 && String(n) !== value) onCommit(n);
          else setDraft(value);
          cancelled.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
        className="w-full"
      />
    </div>
  );
}

const ROLE_OPTIONS =ROLES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }));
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
  const sharedHeads = useMemo(() => {
    if (model.kind !== 'edges') return null;
    const first = arrowheadsOf(model.edges[0]?.style);
    return model.edges.every((e) => arrowheadsOf(e.style) === first) ? first : null;
  }, [model]);
  const shared = useMemo(() => (model.kind === 'edges' ? sharedSpeed(model.edges) : { mixed: false, text: '' }), [model]);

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
    <div className="px-1 pb-2">
      <h2 className="truncate text-title font-semibold text-text" title={title}>
        {title}
      </h2>
      <p className="text-micro uppercase tracking-[0.04em] text-text-muted">{type}</p>
    </div>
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
          {section(
            'style',
            'Style',
            <>
              <ColorField
                key={`${model.cell.id}:color:${nodeColorOf(model.cell.style) ?? ''}`}
                label="Color"
                value={normalizeHex(nodeColorOf(model.cell.style) ?? '') ?? NODE_COLORS[8]}
                swatches={NODE_COLORS}
                onCommit={(hex) => engine.styleSelection(nodeColorPatch(hex, model.cell.style), 'vertex')}
              />
              <SelectField
                key={`${model.cell.id}:shape:${shapeOf(model.cell.style)}`}
                label="Shape"
                value={shapeOf(model.cell.style)}
                options={shapeOf(model.cell.style) === 'other' ? [{ value: 'other', label: 'Other' }, ...SHAPE_CHOICES] : SHAPE_CHOICES}
                allowNone={false}
                onCommit={(v) => engine.styleSelection(shapePatch(v as ShapeKind), 'vertex')}
              />
            </>,
          )}
          {section('font', 'Font', <FontFields cell={model.cell} kind="vertex" engine={engine} />)}
        </>
      )}
      {model.kind === 'free' && (
        <>
          {heading(labelText(model.cell) || 'Untitled line', 'Line')}
          {section('text', 'Text', labelField(model.cell))}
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
              <SpeedField
                key={`${model.cell.id}:speed`} // not the value: a commit must not remount the field and drop focus
                label="Link speed"
                value={speedOf(model.cell.attrs).text}
                onCommit={(v) => engine.updateAttributes([speedChange(model.cell.id, v)])}
              />
              {text(model.cell, 'Circuit', 'circuit')}
              {text(model.cell, 'VLAN', 'vlan')}
            </>,
          )}
          {section(
            'style',
            'Style',
            <>
              <ChoiceRow
                label="Routing"
                value={routingOf(model.cell.style)}
                choices={[...ROUTING_CHOICES]}
                onCommit={(v) => engine.setEdgePreset(v, { selectionOnly: true })}
              />
              <ChoiceRow
                label="Branch"
                value={branchOf(model.cell.style, (connectorTypeOf(model.cell) || null) as ConnectorType | null)}
                choices={BRANCH_CHOICES}
                onCommit={(v) => engine.styleSelection(branchPatch(v, (connectorTypeOf(model.cell) || null) as ConnectorType | null), 'edge')}
              />
              <ChoiceRow
                label="Arrowheads"
                value={arrowheadsOf(model.cell.style)}
                choices={ARROWHEAD_CHOICES}
                onCommit={(v) => engine.styleSelection(arrowheadsPatch(v), 'edge')}
              />
              <WeightField
                key={`${model.cell.id}:weight:${model.cell.style?.strokeWidth ?? ''}`}
                value={model.cell.style?.strokeWidth ?? '1'}
                onCommit={(px) => engine.styleSelection({ strokeWidth: px }, 'edge')}
              />
              <div className="text-small text-text-muted">
                <span className="block">Protocol</span>
                <div role="group" aria-label="Protocol" className="mt-1 flex flex-wrap gap-1">
                  {PROTOCOLS.map((p) => (
                    <Button
                      key={p.label}
                      variant="outline"
                      onClick={() => engine.styleSelection({ strokeColor: p.color }, 'edge', { label: p.label })}
                    >
                      {p.label}
                    </Button>
                  ))}
                </div>
              </div>
            </>,
          )}
          {section('font', 'Font', <FontFields cell={model.cell} kind="edge" engine={engine} />)}
        </>
      )}
      {model.kind === 'edges' && (
        <>
          {heading(`${model.edges.length} connectors`, 'Connectors')}
          {section(
            'details',
            'Details',
            <>
              <SpeedField
                key={`${model.edges.map((e) => e.id).join('|')}:speed`}
                label={`Link speed (${model.edges.length} connectors)`}
                value={shared.text}
                mixed={shared.mixed}
                onCommit={(v) => engine.updateAttributes(bulkSpeedChanges(model.edges, v))}
              />
              {(shared.mixed || shared.text !== '') && (
                <Button variant="outline" className="w-full" onClick={() => engine.updateAttributes(bulkSpeedChanges(model.edges, ''))}>
                  Clear link speed
                </Button>
              )}
              <ChoiceRow
                label="Arrowheads"
                value={sharedHeads}
                choices={ARROWHEAD_CHOICES}
                onCommit={(v) => engine.styleSelection(arrowheadsPatch(v), 'edge')}
              />
              <Button variant="outline" className="w-full" onClick={() => engine.updateAttributes(bulkAnimateChanges(model.edges))}>
                Animate by link speed
              </Button>
              {model.ignored > 0 && (
                <p className="text-small text-text-muted">
                  {model.ignored} selected {model.ignored === 1 ? 'item is' : 'items are'} not connectors and {model.ignored === 1 ? 'is' : 'are'} left unchanged.
                </p>
              )}
            </>,
          )}
        </>
      )}
      {(model.kind === 'vertex' || model.kind === 'edge' || model.kind === 'edges') && (
        <p className="px-1 pt-1 text-small text-text-muted">Text fields apply when you press Enter or leave the field. Esc cancels.</p>
      )}
    </div>
  );
}
