import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { AlignMode, ArrangeDirection, ConnectorType, DiagramEngine, EdgePreset, ShapeKind } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { confirmDiscard } from './confirm';
import { Button, Select } from './controls';
import { ImportTextDialog, type TextImportKind } from './ImportTextDialog';
import { MenuButton } from './MenuButton';
import { CONNECTOR_TYPES, toolbarConnectorType } from './properties';

const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: 'rectangle', label: 'Rectangle' },
  { kind: 'rounded', label: 'Rounded' },
  { kind: 'ellipse', label: 'Ellipse' },
  { kind: 'diamond', label: 'Diamond' },
];

const ALIGN_ITEMS = [
  { value: 'left', label: 'Left' },
  { value: 'centerH', label: 'Centre horizontally' },
  { value: 'right', label: 'Right' },
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' },
];
const ARRANGE_ITEMS = [
  { value: 'DOWN', label: 'Top to bottom' },
  { value: 'RIGHT', label: 'Left to right' },
  { value: 'UP', label: 'Bottom to top' },
  { value: 'LEFT', label: 'Right to left' },
];
const EXPORT_ITEMS = [
  { value: 'pdf', label: 'PDF (diagram + schedule)' },
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
  { value: 'vsdx', label: 'VSDX (Visio)' },
];

/** One of two mutually exclusive tools: a radio with roving tabindex; Arrow keys move the choice. */
function ToolRadio({ checked, title, onPick, other, children }: { checked: boolean; title: string; onPick: () => void; other: () => void; children: ReactNode }) {
  return (
    <Button
      role="radio"
      aria-checked={checked}
      aria-pressed={undefined}
      tabIndex={checked ? 0 : -1}
      title={title}
      className={checked ? 'bg-accent-soft text-accent-text ring-1 ring-inset ring-accent-text' : ''}
      onClick={onPick}
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          other();
          // The newly checked radio is the sibling; move focus once it has rendered its tabindex.
          const sibling = (e.currentTarget.closest('[role=radiogroup]')?.querySelector('[role=radio]:not([aria-checked=true])') as HTMLElement | null) ?? null;
          sibling?.focus();
        }
      }}
    >
      {children}
    </Button>
  );
}

const Sep = () => <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px shrink-0 bg-slate-300 dark:bg-slate-600" />;

/** A labelled cluster of controls. It stays on one line so wrapping happens between groups, not inside them. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-1">
      {children}
    </div>
  );
}

/** Notice banners that are not errors go away on their own. */
const INFO_NOTICE_MS = 8000;

/** Open/closed state of the side drawers, which only collapse below the md breakpoint. */
export interface PanelToggles {
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
}

/**
 * The notice region. Errors stay until dismissed; info notices dismiss themselves after a while, but the timer is paused
 * while the pointer is over the banner or focus is inside it (WCAG 2.2.1), and restarts in full when that ends.
 */
export function NoticeBanner({ notice, onDismiss, durationMs = INFO_NOTICE_MS }: { notice: { kind: 'error' | 'info'; text: string }; onDismiss: () => void; durationMs?: number }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (notice.kind === 'error' || paused) return;
    const t = setTimeout(() => dismiss.current(), durationMs);
    return () => clearTimeout(t);
  }, [notice, paused, durationMs]);
  return (
    <div
      role={notice.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      className={`absolute inset-x-2 top-full z-40 mt-1 flex items-start gap-2 rounded px-3 py-1 text-sm shadow-md ${
        notice.kind === 'error'
          ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
          : 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200'
      }`}
    >
      <span className="min-w-0 flex-1">{notice.text}</span>
      <button
        type="button"
        aria-label="Dismiss message"
        onClick={onDismiss}
        className="min-h-6 min-w-6 shrink-0 rounded px-1 hover:bg-black/10 dark:hover:bg-white/10"
      >
        <span aria-hidden>×</span>
      </button>
    </div>
  );
}

export function Toolbar({
  engine,
  controller,
  panels,
}: {
  engine: DiagramEngine;
  controller: EditorController;
  panels?: PanelToggles;
}) {
  const s = useStore(controller.store);
  const [importText, setImportText] = useState<TextImportKind | null>(null);
  // Recomputed on every render; `revision` in the store state re-renders us after each edit.
  const cells = engine.getCells();
  const connectorType = toolbarConnectorType(cells, s.selectedIds, s.connectorType);
  const canAlign = engine.canAlignSelection();
  const canDistribute = engine.canDistributeSelection();
  const notice = s.notice;
  /** Confirms a menu action in the notice region, unless the action already left its own notice. */
  const announce = (text: string) => {
    if (!controller.store.getState().notice) controller.announce(text);
  };
  return (
    <header className="relative border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
      <div role="group" aria-label="Diagram tools" className="flex items-center gap-1 overflow-x-auto px-2 py-1 md:flex-wrap md:overflow-visible">
        {panels && (
          <div className="flex shrink-0 items-center gap-1 md:hidden">
            <Button aria-expanded={panels.leftOpen} aria-controls="panel-left" onClick={panels.onToggleLeft}>
              Icons
            </Button>
            <Button aria-expanded={panels.rightOpen} aria-controls="panel-right" onClick={panels.onToggleRight}>
              Properties
            </Button>
            <Sep />
          </div>
        )}
        <Group label="File">
          <Button onClick={() => confirmDiscard(controller) && controller.newFile()}>New</Button>
          <Button onClick={() => confirmDiscard(controller) && void controller.open()} title="Open (Ctrl+O)">
            Open
          </Button>
          <Button onClick={() => void controller.save()} title="Save (Ctrl+S)">
            Save
          </Button>
          <Button onClick={() => void controller.saveAs()} title="Save as (Ctrl+Shift+S)">
            Save as
          </Button>
          <MenuButton
            label="Import"
            title="Import into a new untitled document"
            items={[
              { value: 'file', label: 'File (Mermaid, Terraform JSON, CDP/LLDP text, .vsdx)' },
              { value: 'mermaid', label: 'Mermaid text' },
              { value: 'neighbors', label: 'CDP/LLDP text' },
            ]}
            onSelect={(v) => {
              if (!confirmDiscard(controller)) return;
              if (v === 'file') void controller.importFile();
              else setImportText(v as TextImportKind);
            }}
          >
            Import
          </MenuButton>
        </Group>
        <Sep />
        <Group label="History">
          <Button onClick={() => engine.undo()} disabled={!s.canUndo} title="Undo (Ctrl+Z)">
            Undo
          </Button>
          <Button onClick={() => engine.redo()} disabled={!s.canRedo} title="Redo (Ctrl+Y)">
            Redo
          </Button>
          <Button onClick={() => engine.deleteSelection()} disabled={s.selectionCount === 0} title="Delete selection (Del)">
            Delete
          </Button>
        </Group>
        <Sep />
        <Group label="Arrange shapes">
          <Button onClick={() => engine.groupSelection()} disabled={s.selectionCount === 0} title="Group selected shapes (Ctrl+G)">
            Group
          </Button>
          <Button onClick={() => engine.ungroupSelection()} disabled={!engine.canUngroupSelection()} title="Ungroup (Ctrl+Shift+G)">
            Ungroup
          </Button>
          <MenuButton
            label="Align"
            title="Align the selected shapes"
            disabled={!canAlign}
            disabledReason="Align is unavailable: select two or more shapes."
            items={ALIGN_ITEMS}
            onSelect={(v) => {
              controller.alignSelection(v as AlignMode);
              announce(`Aligned ${ALIGN_ITEMS.find((i) => i.value === v)?.label.toLowerCase()}.`);
            }}
          >
            Align
          </MenuButton>
          <MenuButton
            label="Space evenly"
            title="Space the selected shapes evenly"
            disabled={!canDistribute}
            disabledReason="Space evenly is unavailable: select three or more shapes."
            items={[
              { value: 'h', label: 'Left to right' },
              { value: 'v', label: 'Top to bottom' },
            ]}
            onSelect={(v) => {
              controller.distributeSelection(v as 'h' | 'v');
              announce(v === 'h' ? 'Spaced evenly, left to right.' : 'Spaced evenly, top to bottom.');
            }}
          >
            Space
          </MenuButton>
          <MenuButton
            label="Arrange"
            title="Auto-arrange the selected shapes, or the whole diagram when nothing is selected"
            disabled={s.arranging}
            disabledReason="Arrange is unavailable while an arrangement is running."
            items={ARRANGE_ITEMS}
            onSelect={(v) => {
              void controller.arrange(v as ArrangeDirection).then(() => announce(`Arranged ${ARRANGE_ITEMS.find((i) => i.value === v)?.label.toLowerCase()}.`));
            }}
          >
            Arrange
          </MenuButton>
        </Group>
        <Sep />
        <Group label="Tools">
          <div role="radiogroup" aria-label="Pointer tool" className="flex items-center gap-1">
            <ToolRadio checked={s.tool === 'select'} title="Select and move shapes (V)" onPick={() => controller.setTool('select')} other={() => controller.setTool('connect')}>
              Select
            </ToolRadio>
            <ToolRadio checked={s.tool === 'connect'} title="Connect: drag from one shape to another (C)" onPick={() => controller.setTool('connect')} other={() => controller.setTool('select')}>
              Connect
            </ToolRadio>
          </div>
          <Select
            aria-label="Edge style"
            title="Edge style. On an Avoid obstacles edge selected on the canvas, shift-click the edge to add a waypoint and shift-click a waypoint to remove it"
            value={s.edgePreset}
            onChange={(e) => controller.setEdgePreset(e.target.value as EdgePreset)}
          >
            <option value="orthogonal">Orthogonal</option>
            <option value="straight">Straight</option>
            <option value="curved">Curved</option>
            <option value="avoid">Avoid obstacles</option>
          </Select>
          <Select
            aria-label="Connector type"
            title="Default connector type for new edges (change a selected edge in the Properties panel)"
            value={connectorType}
            onChange={(e) => controller.setConnectorType((e.target.value || null) as ConnectorType | null)}
          >
            <option value="">No connector type</option>
            {CONNECTOR_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
          <Button
            onClick={() => controller.setLineJumps(!s.lineJumps)}
            active={s.lineJumps}
            title="Hop over crossing edges (selected and new edges)"
          >
            Line hops
          </Button>
          <Button
            onClick={() => controller.unpinSelection()}
            disabled={!s.hasPinnedSelection}
            title="Unpin waypoints and re-route the selected edge"
          >
            Re-route
          </Button>
        </Group>
        <Sep />
        <Group label="Add shape">
          {SHAPES.map(({ kind, label }) => (
            <Button key={kind} onClick={() => controller.addShape(kind)} title={`Add ${label.toLowerCase()}`}>
              + {label}
            </Button>
          ))}
        </Group>
        <Sep />
        <Group label="Zoom">
          <Button onClick={() => engine.zoomOut()} title="Zoom out">
            −
          </Button>
          <Button onClick={() => engine.zoomReset()} title="Actual size">
            100%
          </Button>
          <Button onClick={() => engine.zoomIn()} title="Zoom in">
            +
          </Button>
          <Button onClick={() => engine.zoomFit()} title="Fit to window">
            Fit
          </Button>
        </Group>
        <Sep />
        <Group label="Export and schedule">
          <MenuButton
            label="Export"
            items={EXPORT_ITEMS}
            onSelect={(v) => {
              const kind = v as 'svg' | 'png' | 'pdf' | 'vsdx';
              void controller.exportDiagram(kind).then(() => announce(`Exported ${kind.toUpperCase()}.`));
            }}
          >
            Export
          </MenuButton>
          <Button onClick={() => controller.toggleSchedule()} active={s.scheduleOpen} title="Cable schedule">
            Schedule
          </Button>
        </Group>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <span className="whitespace-nowrap text-sm text-slate-600 dark:text-slate-300">
            {s.fileName}
            {s.dirty && (
              <>
                <span aria-hidden> •</span>
                <span className="sr-only"> (unsaved changes)</span>
              </>
            )}
          </span>
          <Button onClick={() => controller.setTheme(s.theme === 'dark' ? 'light' : 'dark')}>
            {s.theme === 'dark' ? 'Light' : 'Dark'}
          </Button>
        </span>
      </div>
      {importText && (
        <ImportTextDialog
          kind={importText}
          onClose={() => setImportText(null)}
          onImport={async (kind, text, options) => {
            controller.dismissNotice();
            await controller.importText(kind, text, options);
            const after = controller.store.getState().notice;
            if (after?.kind === 'error') {
              // The failure is shown inside the dialog, not behind its backdrop; the pasted text stays for another try.
              controller.dismissNotice();
              return after.text;
            }
            setImportText(null);
            return null;
          }}
        />
      )}
      {notice && <NoticeBanner key={notice.text} notice={notice} onDismiss={() => controller.dismissNotice()} />}
    </header>
  );
}
