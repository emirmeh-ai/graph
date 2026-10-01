import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { AlignMode, ArrangeDirection, ConnectorType, DiagramEngine, EdgePreset, ShapeKind } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { confirmDiscard } from './confirm';
import { ImportTextDialog, type TextImportKind } from './ImportTextDialog';
import { CONNECTOR_TYPES, toolbarConnectorType } from './properties';

const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: 'rectangle', label: 'Rectangle' },
  { kind: 'rounded', label: 'Rounded' },
  { kind: 'ellipse', label: 'Ellipse' },
  { kind: 'diamond', label: 'Diamond' },
];

function Button({
  children,
  onClick,
  disabled,
  active,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={`whitespace-nowrap rounded px-2 py-1 text-sm hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-slate-700 ${
        active ? 'bg-slate-200 dark:bg-slate-700' : ''
      }`}
    >
      {children}
    </button>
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
  useEffect(() => {
    if (!notice || notice.kind === 'error') return;
    const t = setTimeout(() => controller.dismissNotice(), INFO_NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, controller]);
  return (
    <header className="relative border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
      <div role="toolbar" aria-label="Diagram tools" className="flex items-center gap-1 overflow-x-auto px-2 py-1 md:flex-wrap md:overflow-visible">
        {panels && (
          <div className="flex shrink-0 items-center gap-1 md:hidden">
            <button
              type="button"
              aria-expanded={panels.leftOpen}
              aria-controls="panel-left"
              onClick={panels.onToggleLeft}
              className="whitespace-nowrap rounded px-2 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Icons
            </button>
            <button
              type="button"
              aria-expanded={panels.rightOpen}
              aria-controls="panel-right"
              onClick={panels.onToggleRight}
              className="whitespace-nowrap rounded px-2 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Properties
            </button>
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
          <select
            aria-label="Import"
            title="Import into a new untitled document"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (!v || !confirmDiscard(controller)) return;
              if (v === 'file') void controller.importFile();
              else setImportText(v as TextImportKind);
            }}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm dark:border-slate-600"
          >
            <option value="">Import…</option>
            <option value="file">File (Mermaid, Terraform JSON, CDP/LLDP text, .vsdx)</option>
            <option value="mermaid">Mermaid text</option>
            <option value="neighbors">CDP/LLDP text</option>
          </select>
        </Group>
        <Sep />
        <Group label="History">
          <Button onClick={() => engine.undo()} disabled={!s.canUndo} title="Undo (Ctrl+Z)">
            Undo
          </Button>
          <Button onClick={() => engine.redo()} disabled={!s.canRedo} title="Redo (Ctrl+Y)">
            Redo
          </Button>
          <Button onClick={() => engine.deleteSelection()} disabled={s.selectionCount === 0} title="Delete">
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
          <select
            aria-label="Align"
            title="Align the selected shapes (select two or more)"
            value=""
            disabled={!canAlign}
            onChange={(e) => e.target.value && controller.alignSelection(e.target.value as AlignMode)}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm disabled:opacity-40 dark:border-slate-600"
          >
            <option value="">Align…</option>
            <option value="left">Left</option>
            <option value="centerH">Centre horizontally</option>
            <option value="right">Right</option>
            <option value="top">Top</option>
            <option value="middle">Middle</option>
            <option value="bottom">Bottom</option>
          </select>
          <Button onClick={() => controller.distributeSelection('h')} disabled={!canDistribute} title="Space evenly, left to right (select three or more)">
            Space H
          </Button>
          <Button onClick={() => controller.distributeSelection('v')} disabled={!canDistribute} title="Space evenly, top to bottom (select three or more)">
            Space V
          </Button>
          <select
            aria-label="Arrange"
            title="Auto-arrange the selected shapes, or the whole diagram when nothing is selected"
            value=""
            disabled={s.arranging}
            onChange={(e) => e.target.value && void controller.arrange(e.target.value as ArrangeDirection)}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm dark:border-slate-600"
          >
            <option value="">Arrange…</option>
            <option value="DOWN">Top to bottom</option>
            <option value="RIGHT">Left to right</option>
            <option value="UP">Bottom to top</option>
            <option value="LEFT">Right to left</option>
          </select>
        </Group>
        <Sep />
        <Group label="Tools">
          <Button onClick={() => controller.setTool('select')} active={s.tool === 'select'}>
            Select
          </Button>
          <Button
            onClick={() => controller.setTool('connect')}
            active={s.tool === 'connect'}
            title="Drag from one shape to another"
          >
            Connect
          </Button>
          <select
            aria-label="Edge style"
            title="Edge style. On an Avoid obstacles edge selected on the canvas, shift-click the edge to add a waypoint and shift-click a waypoint to remove it"
            value={s.edgePreset}
            onChange={(e) => controller.setEdgePreset(e.target.value as EdgePreset)}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm dark:border-slate-600"
          >
            <option value="orthogonal">Orthogonal</option>
            <option value="straight">Straight</option>
            <option value="curved">Curved</option>
            <option value="avoid">Avoid obstacles</option>
          </select>
          <select
            aria-label="Connector type"
            title="Default connector type for new edges (change a selected edge in the Properties panel)"
            value={connectorType}
            onChange={(e) => controller.setConnectorType((e.target.value || null) as ConnectorType | null)}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm dark:border-slate-600"
          >
            <option value="">No connector type</option>
            {CONNECTOR_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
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
          <select
            aria-label="Export"
            value=""
            onChange={(e) => {
              const kind = e.target.value as 'svg' | 'png' | 'pdf' | 'vsdx';
              if (kind) void controller.exportDiagram(kind);
            }}
            className="rounded border border-slate-300 bg-transparent px-1 py-1 text-sm dark:border-slate-600"
          >
            <option value="">Export…</option>
            <option value="pdf">PDF (diagram + schedule)</option>
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
            <option value="vsdx">VSDX (Visio)</option>
          </select>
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
          onImport={(kind, text, options) => {
            setImportText(null);
            void controller.importText(kind, text, options);
          }}
        />
      )}
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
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
            onClick={() => controller.dismissNotice()}
            className="shrink-0 rounded px-1 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <span aria-hidden>×</span>
          </button>
        </div>
      )}
    </header>
  );
}
