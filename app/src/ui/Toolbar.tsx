import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { browserScreenApi } from '../export/screenRecord';
import { useStore } from 'zustand';
import type { AlignMode, ArrangeDirection, ConnectorType, DiagramEngine, CanvasBackground, EdgePreset, ExportArea, ShapeKind, Tool } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { confirmDiscard } from './confirm';
import { Button, IconButton } from './controls';
import { FloatingCard } from './FloatingCard';
import { Icon, type IconName } from './Icon';
import { focusCanvas } from './focusCanvas';
import { ExportDialog } from './ExportDialog';
import { EmbedDialog } from './EmbedDialog';
import { BACKGROUNDS } from './canvasPref';
import { loadViewerScript } from '../io/viewerScript';
import { ImportTextDialog, type TextImportKind } from './ImportTextDialog';
import { TemplatesDialog, startFromTemplate } from './TemplatesDialog';
import type { AnimationSession } from './AnimationBar';
import { MenuButton, type MenuEntry } from './MenuButton';
import { RecoveryDialog } from './RecoveryDialog';
import { detectSpeedsFromLabels } from '../interop/detectSpeeds';
import { CONNECTOR_TYPES, toolbarConnectorType } from './properties';

const INSERT: { kind: ShapeKind; label: string; icon: IconName }[] = [
  { kind: 'rectangle', label: 'rectangle', icon: 'rectangle' },
  { kind: 'ellipse', label: 'ellipse', icon: 'ellipse' },
];

const ALIGN_ITEMS: { value: AlignMode; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'centerH', label: 'Centre horizontally' },
  { value: 'right', label: 'Right' },
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' },
];
const ARRANGE_ITEMS: { value: ArrangeDirection; label: string }[] = [
  { value: 'DOWN', label: 'Top to bottom' },
  { value: 'RIGHT', label: 'Left to right' },
  { value: 'UP', label: 'Bottom to top' },
  { value: 'LEFT', label: 'Right to left' },
];
const EDGE_PRESETS: { value: EdgePreset; label: string }[] = [
  { value: 'orthogonal', label: 'Orthogonal' },
  { value: 'straight', label: 'Straight' },
  { value: 'curved', label: 'Curved' },
  { value: 'avoid', label: 'Avoid obstacles' },
];
const EXPORT_ITEMS: MenuEntry[] = [
  { value: 'pdf', label: 'PDF (diagram + schedule)' },
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
  { value: 'vsdx', label: 'VSDX (Visio)' },
  { value: 'html', label: 'Web page (.html, works offline)' },
  { value: 'tf', label: 'Terraform scaffold (.tf, beta)' },
  { value: 'animation', label: 'Animation (WebM or GIF)…' },
  { separator: true },
  { value: 'copyPng', label: 'Copy as PNG image' },
  { value: 'copySvg', label: 'Copy as SVG text' },
];

/** Which part PNG, SVG, PDF and the copy actions cover (VSDX, web page and animation always take the whole diagram). */
const AREA_ITEMS: { value: ExportArea; label: string }[] = [
  { value: 'diagram', label: 'Area: whole diagram' },
  { value: 'view', label: 'Area: current view only' },
];

const TOOLS: { tool: Tool; label: string; icon: IconName; title: string }[] = [
  { tool: 'select', label: 'Select', icon: 'select', title: 'Select and move shapes (V when the canvas has focus)' },
  { tool: 'hand', label: 'Hand', icon: 'hand', title: 'Hand: drag to pan the canvas (H when the canvas has focus; hold Space with any tool)' },
  { tool: 'connect', label: 'Connect', icon: 'connect', title: 'Connect: drag from one shape to another (C when the canvas has focus)' },
  { tool: 'line', label: 'Line', icon: 'line', title: 'Line: drag to draw a free-standing line, Shift for 45 degrees (L when the canvas has focus)' },
  { tool: 'arrow', label: 'Arrow', icon: 'arrow', title: 'Arrow: drag to draw a free-standing arrow, Shift for 45 degrees (A when the canvas has focus)' },
  { tool: 'pen', label: 'Pen', icon: 'pen', title: 'Pen: drag to draw freehand (P when the canvas has focus)' },
];

/** One of the mutually exclusive tools: a radio with roving tabindex; Arrow keys move the choice. The checked tool is a solid accent pill. */
function ToolRadio({ checked, label, icon, title, onPick, onMove }: { checked: boolean; label: string; icon: IconName; title: string; onPick: () => void; onMove: (delta: 1 | -1) => void }) {
  return (
    <Button
      role="radio"
      aria-checked={checked}
      aria-pressed={undefined}
      aria-label={label}
      tabIndex={checked ? 0 : -1}
      title={title}
      className={`h-8 w-8 rounded-pill px-0 ${checked ? 'bg-accent text-accent-fg enabled:hover:bg-accent enabled:hover:brightness-110' : ''}`}
      onClick={onPick}
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          const group = e.currentTarget.closest('[role=radiogroup]');
          onMove(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
          // The newly checked radio has rendered its tabindex by the next frame; move focus to it.
          requestAnimationFrame(() => (group?.querySelector('[role=radio][aria-checked=true]') as HTMLElement | null)?.focus());
        }
      }}
    >
      <Icon name={icon} />
    </Button>
  );
}

const Sep = () => <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px shrink-0 bg-border" />;

/** A labelled cluster of controls. It stays on one line so wrapping happens between groups, not inside them. */
function Group({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`flex shrink-0 items-center gap-1 ${className}`}>
      {children}
    </div>
  );
}

/** State of the panels. Below md the left and right panels are overlay drawers; from md up they are floating cards that collapse. */
export interface PanelToggles {
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  /** md and up: the left rail. */
  railVisible?: boolean;
  onToggleRail?: () => void;
  /** md and up: the inspector card. */
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
  /** The animation card. */
  animationOpen?: boolean;
  onToggleAnimation?: () => void;
  /** View menu: draw the link speed badge on connectors (a per-user preference, not saved in the file). */
  speedBadges?: boolean;
  onToggleSpeedBadges?: () => void;
  /** View menu: the canvas pattern and snapping to the grid (per-user preferences). */
  background?: CanvasBackground;
  onBackground?: (style: CanvasBackground) => void;
  snap?: boolean;
  onToggleSnap?: () => void;
  /** View menu: keep animations on although the system asks for reduced motion. */
  keepMotion?: boolean;
  onToggleKeepMotion?: () => void;
  /** Edges menu: new connectors start with an animated flow. */
  defaultFlow?: boolean;
  onToggleDefaultFlow?: () => void;
  /** View menu: the minimap in the bottom-right corner (md and up). */
  minimap?: boolean;
  onToggleMinimap?: () => void;
  /** View menu: full-screen presentation of the diagram's scenes. */
  onPresent?: () => void;
}

const IN_DESKTOP_SHELL = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function Toolbar({
  engine,
  controller,
  panels,
  anim,
  onHelp,
}: {
  engine: DiagramEngine;
  controller: EditorController;
  panels?: PanelToggles;
  /** Opens the Help and shortcuts dialog; the File menu offers it only when given. */
  onHelp?: () => void;
  /** The animation clock and overlay; without it the animation export is not offered. */
  anim?: AnimationSession;
}) {
  const s = useStore(controller.store);
  const [importText, setImportText] = useState<TextImportKind | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  // Phone: the tool row scrolls sideways; fade the edge that still has hidden controls so the overflow is visible.
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((m) => (m.start === start && m.end === end ? m : { start, end }));
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(scroller.current!);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [measure]);
  // Recomputed on every render; `revision` in the store state re-renders us after each edit.
  const cells = engine.getCells();
  const connectorType = toolbarConnectorType(cells, s.selectedIds, s.connectorType);
  const canAlign = engine.canAlignSelection();
  const canDistribute = engine.canDistributeSelection();
  const hasSelection = s.selectionCount > 0;
  /** Confirms a menu action in the notice region, unless the action already left its own notice. */
  const announce = (text: string) => {
    if (!controller.store.getState().notice) controller.announce(text);
  };

  const loadRecovery = useCallback(() => controller.listRecovery(), [controller]);

  const fileItems: MenuEntry[] = [
    { value: 'new', label: 'New' },
    { value: 'templates', label: 'New from template…' },
    { value: 'open', label: 'Open…', shortcut: 'Ctrl+O' },
    { value: 'save', label: 'Save', shortcut: 'Ctrl+S' },
    { value: 'saveAs', label: 'Save as…', shortcut: 'Ctrl+Shift+S' },
    { separator: true },
    { value: 'importFile', label: 'Import file (Mermaid, Terraform, CDP/LLDP, Visio, Lucidchart CSV, HAR/OpenTelemetry trace)…' },
    { value: 'importMermaid', label: 'Import Mermaid text…' },
    { value: 'importTerraform', label: 'Import Terraform JSON text…' },
    { value: 'importNeighbors', label: 'Import CDP/LLDP text…' },
    { separator: true },
    // A desktop (Tauri) window has no web address a recipient could open, so there a link would be useless.
    { value: 'shareLink', label: 'Copy share link', disabled: IN_DESKTOP_SHELL },
    { value: 'embed', label: 'Copy embed code…', disabled: IN_DESKTOP_SHELL },
    ...(s.autosavePaused ? [{ value: 'resumeAutosave', label: 'Resume autosave here' } as MenuEntry] : []),
    { value: 'recover', label: s.recoveryCount > 0 ? `Recover earlier copy… (${s.recoveryCount})` : 'Recover earlier copy…', disabled: s.recoveryCount === 0 },
    ...(onHelp ? [{ separator: true } as MenuEntry, { value: 'help', label: 'Help and shortcuts', shortcut: '?' } as MenuEntry] : []),
  ];
  const onFile = (v: string) => {
    if (v === 'new') confirmDiscard(controller) && controller.newFile();
    else if (v === 'templates') setTemplatesOpen(true);
    else if (v === 'open') confirmDiscard(controller) && void controller.open();
    else if (v === 'save') void controller.save();
    else if (v === 'saveAs') void controller.saveAs();
    else if (v === 'shareLink') void controller.copyShareLink(location.origin + location.pathname + location.search, (t) => navigator.clipboard.writeText(t));
    else if (v === 'embed') setEmbedOpen(true);
    else if (v === 'resumeAutosave') void controller.resumeAutosave();
    else if (v === 'recover') setRecoveryOpen(true);
    else if (v === 'help') onHelp?.();
    else if (confirmDiscard(controller)) {
      if (v === 'importFile') void controller.importFile();
      else setImportText(v === 'importMermaid' ? 'mermaid' : v === 'importTerraform' ? 'terraform' : 'neighbors');
    }
  };

  const why = (ok: boolean, reason: string) => (ok ? '' : ` (${reason})`);
  const arrangeItems: MenuEntry[] = [
    { value: 'group', label: 'Group', shortcut: 'Ctrl+G', disabled: !hasSelection },
    { value: 'ungroup', label: 'Ungroup', shortcut: 'Ctrl+Shift+G', disabled: !engine.canUngroupSelection() },
    { separator: true },
    ...ALIGN_ITEMS.map((i) => ({ value: `align:${i.value}`, label: `Align ${i.label.toLowerCase()}${why(canAlign, 'select two or more shapes')}`, disabled: !canAlign })),
    { separator: true },
    { value: 'space:h', label: `Space evenly, left to right${why(canDistribute, 'select three or more shapes')}`, disabled: !canDistribute },
    { value: 'space:v', label: `Space evenly, top to bottom${why(canDistribute, 'select three or more shapes')}`, disabled: !canDistribute },
    { separator: true },
    ...ARRANGE_ITEMS.map((i) => ({ value: `arrange:${i.value}`, label: `Auto-arrange ${i.label.toLowerCase()}`, disabled: s.arranging })),
    { separator: true },
    { value: 'delete', label: 'Delete selection', shortcut: 'Del', disabled: !hasSelection },
  ];
  const onArrange = (v: string) => {
    const [kind, arg] = v.split(':') as [string, string];
    if (kind === 'group') engine.groupSelection();
    else if (kind === 'ungroup') engine.ungroupSelection();
    else if (kind === 'delete') engine.deleteSelection();
    else if (kind === 'align') {
      controller.alignSelection(arg as AlignMode);
      announce(`Aligned ${ALIGN_ITEMS.find((i) => i.value === arg)?.label.toLowerCase()}.`);
    } else if (kind === 'space') {
      controller.distributeSelection(arg as 'h' | 'v');
      announce(arg === 'h' ? 'Spaced evenly, left to right.' : 'Spaced evenly, top to bottom.');
    } else if (kind === 'arrange') {
      void controller.arrange(arg as ArrangeDirection).then(() => announce(`Arranged ${ARRANGE_ITEMS.find((i) => i.value === arg)?.label.toLowerCase()}.`));
    }
  };

  const edgeItems: MenuEntry[] = [
    ...EDGE_PRESETS.map((p) => ({ value: `preset:${p.value}`, label: p.label, checked: s.edgePreset === p.value })),
    { separator: true },
    { value: 'ctype:', label: 'No connector type', checked: connectorType === '' },
    ...CONNECTOR_TYPES.map((t) => ({ value: `ctype:${t.value}`, label: t.label, checked: connectorType === t.value })),
    { separator: true },
    { value: 'jumps', label: 'Hop over crossing edges', checked: s.lineJumps },
    { value: 'reroute', label: 'Unpin waypoints and re-route', disabled: !s.hasPinnedSelection },
    { separator: true },
    { value: 'detectSpeeds', label: 'Detect speeds from labels' },
    ...(panels?.onToggleDefaultFlow ? [{ value: 'defaultFlow', label: 'Animate new connectors', checked: !!panels.defaultFlow } as MenuEntry] : []),
  ];
  const onEdge = (v: string) => {
    if (v.startsWith('preset:')) controller.setEdgePreset(v.slice(7) as EdgePreset);
    else if (v.startsWith('ctype:')) controller.setConnectorType((v.slice(6) || null) as ConnectorType | null);
    else if (v === 'jumps') controller.setLineJumps(!s.lineJumps);
    else if (v === 'reroute') controller.unpinSelection();
    else if (v === 'defaultFlow') panels?.onToggleDefaultFlow?.();
    else if (v === 'detectSpeeds') {
      const n = detectSpeedsFromLabels(engine);
      controller.announce(n === 0 ? 'No connector labels with a single clear speed were found.' : `Set the link speed on ${n} ${n === 1 ? 'connector' : 'connectors'} from their labels.`);
    }
  };

  return (
    <>
    <header className="relative z-40 border-b border-border bg-raised md:pointer-events-none md:absolute md:inset-x-3 md:top-3 md:border-0 md:bg-transparent">
      <h1 className="sr-only">Graph diagram editor</h1>
      <div
        ref={scroller}
        onScroll={measure}
        role="group"
        aria-label="Diagram tools"
        className="flex scroll-px-10 items-center gap-1 overflow-x-auto px-2 py-1 md:grid md:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] md:gap-2 xl:gap-3 md:overflow-visible md:p-0"
      >
        {panels && (
          <div className="flex shrink-0 items-center gap-1 md:hidden">
            <Button aria-expanded={panels.leftOpen} aria-pressed={undefined} active={panels.leftOpen} aria-controls="panel-left" aria-label="Shapes and icons" onClick={panels.onToggleLeft}>
              Shapes
            </Button>
            <Button aria-expanded={panels.rightOpen} aria-pressed={undefined} active={panels.rightOpen} aria-controls="panel-right" onClick={panels.onToggleRight}>
              Properties
            </Button>
            <Button
              active={s.scheduleOpen}
              aria-pressed={undefined}
              aria-expanded={s.scheduleOpen}
              aria-controls={s.scheduleOpen ? 'schedule-card' : undefined}
              onClick={() => controller.toggleSchedule()}
              title="Cable schedule"
            >
              Schedule
            </Button>
            <Button
              active={s.reviewOpen}
              aria-pressed={undefined}
              aria-expanded={s.reviewOpen}
              aria-controls={s.reviewOpen ? 'review-card' : undefined}
              onClick={() => controller.toggleReview()}
              title="Design check"
            >
              Check
            </Button>
            <Sep />
          </div>
        )}

        {/* Top-left card: app mark, file name, File menu, history */}
        <FloatingCard flatBelowMd zone="top" role="group" aria-label="File and history" className="flex shrink-0 items-center gap-1 md:h-11 md:min-w-0 md:justify-self-start md:px-2">
          <span aria-hidden className="hidden h-7 w-7 shrink-0 place-items-center rounded-control bg-accent text-accent-fg xl:grid">
            <Icon name="connect" size={16} />
          </span>
          <span className="whitespace-nowrap text-body font-medium max-xl:sr-only md:max-w-48 md:truncate xl:px-1" data-testid="file-name">
            {s.fileName}
            {s.dirty && (
              <>
                <span aria-hidden> •</span>
                <span className="sr-only"> (unsaved changes)</span>
              </>
            )}
          </span>
          {panels?.onToggleRail && (
            <div className="hidden md:flex">
              <IconButton
                label="Tools panel"
                icon="panel-left"
                aria-expanded={panels.railVisible}
                aria-controls={panels.railVisible ? 'tool-rail' : undefined}
                title="Show or hide the tools panel"
                onClick={panels.onToggleRail}
              />
            </div>
          )}
          <MenuButton label="File" title="File" variant="ghost" items={fileItems} onSelect={onFile}>
            File
          </MenuButton>
          <Sep />
          <Group label="History">
            <IconButton label="Undo" icon="undo" onClick={() => engine.undo()} disabled={!s.canUndo} title="Undo (Ctrl+Z)" />
            <IconButton label="Redo" icon="redo" onClick={() => engine.redo()} disabled={!s.canRedo} title="Redo (Ctrl+Y)" />
            {/* Below lg the same action is in the Arrange menu, to keep the row on one line. */}
            <div className="hidden xl:flex">
              <IconButton label="Delete selection" icon="trash" variant="danger" onClick={() => engine.deleteSelection()} disabled={!hasSelection} title="Delete selection (Delete when the canvas has focus)" />
            </div>
          </Group>
        </FloatingCard>

        {/* Top-centre pill: tool radio, insert, edge routing */}
        <FloatingCard flatBelowMd pill zone="top" role="group" aria-label="Drawing tools" className="flex shrink-0 items-center gap-1 md:h-11 md:px-2">
          <Group label="Tools">
            <div role="radiogroup" aria-label="Tool" className="flex items-center gap-1">
              {TOOLS.map((t, i) => (
                <ToolRadio
                  key={t.tool}
                  checked={s.tool === t.tool}
                  label={t.label}
                  icon={t.icon}
                  title={t.title}
                  onPick={() => controller.setTool(t.tool)}
                  onMove={(d) => controller.setTool(TOOLS[(i + d + TOOLS.length) % TOOLS.length]!.tool)}
                />
              ))}
            </div>
          </Group>
          <Sep />
          <Group label="Add shape">
            {INSERT.map(({ kind, label, icon }) => (
              <IconButton key={kind} label={`Add ${label}`} icon={icon} className="h-8 w-8 rounded-pill" onClick={() => (controller.addShape(kind), focusCanvas())} title={`Add ${label}`} />
            ))}
          </Group>
          <Sep />
          <MenuButton
            label="Edges"
            icon="route"
            variant="ghost"
            className="rounded-pill"
            title="Edge style, connector type and line hops. On an Avoid obstacles edge selected on the canvas, shift-click the edge to add a waypoint and shift-click a waypoint to remove it"
            items={edgeItems}
            onSelect={onEdge}
          >
            <span className="max-xl:hidden">Edges</span>
          </MenuButton>
        </FloatingCard>

        {/* Top-right card: arrange, animate, theme, inspector, export */}
        <FloatingCard flatBelowMd zone="top" role="group" aria-label="View and export" className="flex shrink-0 items-center gap-1 md:h-11 md:justify-self-end md:px-2">
          <MenuButton label="Arrange" icon="arrange" variant="ghost" title="Group, align, space and auto-arrange shapes" items={arrangeItems} onSelect={onArrange}>
            <span className="max-xl:hidden">Arrange</span>
          </MenuButton>
          {panels?.onToggleSpeedBadges && (
            <MenuButton
              label="View"
              icon="eye"
              variant="ghost"
              title="View options"
              items={[
                { value: 'speedBadges', label: 'Show link speed', checked: !!panels.speedBadges },
                ...(panels.onToggleMinimap ? [{ value: 'minimap', label: 'Show minimap', checked: !!panels.minimap }] : []),
                ...(panels.onToggleKeepMotion ? [{ value: 'keepMotion', label: 'Keep animations on', checked: !!panels.keepMotion }] : []),
                ...(panels.onToggleSnap ? [{ value: 'snap', label: 'Snap to grid', checked: !!panels.snap }] : []),
                ...(panels.onBackground ? [{ separator: true } as const, ...BACKGROUNDS.map((b) => ({ value: `bg:${b.value}`, label: `Background: ${b.label.toLowerCase()}`, checked: panels.background === b.value }))] : []),
                ...(panels.onPresent ? [{ separator: true } as const, { value: 'present', label: 'Present scenes (full screen)' }] : []),
              ]}
              onSelect={(v) =>
                v === 'present'
                  ? panels.onPresent?.()
                  : v === 'minimap'
                    ? panels.onToggleMinimap?.()
                    : v === 'keepMotion'
                      ? panels.onToggleKeepMotion?.()
                      : v === 'snap'
                      ? panels.onToggleSnap?.()
                      : v.startsWith('bg:')
                        ? panels.onBackground?.(v.slice(3) as CanvasBackground)
                        : panels.onToggleSpeedBadges?.()
              }
            >
              <span className="max-xl:hidden">View</span>
            </MenuButton>
          )}
          {panels?.onToggleAnimation && (
            <Button
              active={panels.animationOpen}
              aria-controls={panels.animationOpen ? 'animation-card' : undefined}
              aria-label="Animate"
              title="Animate: show the animation controls"
              onClick={panels.onToggleAnimation}
            >
              <Icon name="play" />
              <span className="max-xl:hidden">Animate</span>
            </Button>
          )}
          <IconButton
            label={s.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            icon={s.theme === 'dark' ? 'sun' : 'moon'}
            onClick={() => controller.setTheme(s.theme === 'dark' ? 'light' : 'dark')}
          />
          {panels?.onToggleInspector && (
            <div className="hidden md:flex">
              <IconButton
                label="Properties panel"
                icon="panel-right"
                aria-expanded={panels.inspectorOpen}
                aria-controls="panel-right"
                title="Show or hide the properties panel"
                onClick={panels.onToggleInspector}
              />
            </div>
          )}
          <MenuButton
            label="Export"
            icon="download"
            variant="primary"
            items={[
              ...(anim ? EXPORT_ITEMS : EXPORT_ITEMS.filter((i) => 'separator' in i || i.value !== 'animation')),
              { separator: true },
              { value: 'record', label: s.recording ? 'Stop recording and save' : 'Record screen…' },
              { separator: true },
              ...AREA_ITEMS.map((a) => ({ value: `area:${a.value}`, label: a.label, checked: s.exportArea === a.value })),
            ]}
            onSelect={(v) => {
              if (v === 'animation') return setExportOpen(true);
              if (v === 'record') return void controller.toggleScreenRecording(browserScreenApi());
              if (v.startsWith('area:')) return controller.setExportArea(v.slice(5) as ExportArea);
              if (v === 'copyPng' || v === 'copySvg') {
                return void controller.copyDiagram(v === 'copyPng' ? 'png' : 'svg', {
                  writeText: (t) => navigator.clipboard.writeText(t),
                  writeImage: (png) => navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]), // a promise: see copyDiagram
                });
              }
              if (v === 'tf') return void controller.exportTerraform();
              if (v === 'html') return void controller.exportPortableHtml(loadViewerScript).then((ok) => ok && announce('Exported web page.'));
              const kind = v as 'svg' | 'png' | 'pdf' | 'vsdx';
              void controller.exportDiagram(kind).then(() => announce(`Exported ${kind.toUpperCase()}.`));
            }}
          >
            Export
          </MenuButton>
        </FloatingCard>
      </div>
      {more.start && <span aria-hidden data-testid="toolbar-fade-start" className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-raised to-transparent md:hidden" />}
      {more.end && <span aria-hidden data-testid="toolbar-fade-end" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-raised to-transparent md:hidden" />}
    </header>
      {recoveryOpen && (
        <RecoveryDialog
          load={loadRecovery}
          onOpen={async (savedAt) => {
            if (!confirmDiscard(controller)) return false;
            await controller.openRecovery(savedAt);
            return true;
          }}
          onClose={() => setRecoveryOpen(false)}
        />
      )}
      {exportOpen && anim && <ExportDialog engine={engine} controller={controller} anim={anim} onClose={() => setExportOpen(false)} />}
      {embedOpen && <EmbedDialog source={() => controller.embedSource()} onClose={() => setEmbedOpen(false)} />}
      {templatesOpen && <TemplatesDialog onPick={(t) => startFromTemplate(controller, t)} onClose={() => setTemplatesOpen(false)} />}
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
    </>
  );
}
