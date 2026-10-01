import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { TimelineClock } from '../anim/clock';
import { AnimationOverlay } from '../anim/overlay';
import { MaxGraphEngine } from '../engine/MaxGraphEngine';
import type { DiagramEngine } from '../engine/DiagramEngine';
import { indexedDbAutosave } from '../io/autosave';
import { browserFiles } from '../io/files';
import { EditorController, createEditorStore } from '../state/editor';
import { applyTheme, initialTheme } from '../theme';
import { AnimationBar, type AnimationSession } from './AnimationBar';
import { confirmDiscard } from './confirm';
import { Drawer } from './Drawer';
import { FloatingCard } from './FloatingCard';
import { ICON_DRAG_TYPE, IconPalette } from './IconPalette';
import { InspectorBody, type InspectorTab } from './Inspector';
import { LeftRail, ShapesPanel, type FlyoutPanel } from './LeftRail';
import { SchedulePanel } from './SchedulePanel';
import { EmptyState } from './EmptyState';
import { StatusPill } from './StatusPill';
import { Notices } from './Toast';
import { Toolbar, type PanelToggles } from './Toolbar';
import { UpdatePrompt } from './UpdatePrompt';
import { useFreeArea, type Insets } from './useFreeArea';

interface Session {
  engine: DiagramEngine;
  controller: EditorController;
  anim: AnimationSession;
}

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Layout of the floating chrome (md and up), in px: card margin, the toolbar row below which the side cards start, and the stack offsets. */
const RAIL_ONLY_INSET = 68;
const FLYOUT_INSET = 308;
const INSPECTOR_INSET = 288;
const CARD_MARGIN = 12;

export function App() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<Session | null>(null);
  // Below the md breakpoint the side panels are overlay drawers; from md up they are floating cards that can collapse.
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [railVisible, setRailVisible] = useState(true);
  const [flyout, setFlyout] = useState<FlyoutPanel | null>(() => (window.innerWidth >= 1280 ? 'shapes' : null));
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1024);
  const [tab, setTab] = useState<InspectorTab>('design');
  const [animationOpen, setAnimationOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  useEffect(() => {
    if (!session) return;
    const store = session.controller.store;
    setScheduleOpen(store.getState().scheduleOpen);
    return store.subscribe((s) => setScheduleOpen(s.scheduleOpen));
  }, [session]);

  const insets = useFreeArea(canvasRef, [!!session, railVisible, flyout, inspectorOpen, scheduleOpen, animationOpen]);

  const panels: PanelToggles = {
    leftOpen,
    rightOpen,
    onToggleLeft: () => {
      setLeftOpen((o) => !o);
      setRightOpen(false);
    },
    onToggleRight: () => {
      setRightOpen((o) => !o);
      setLeftOpen(false);
    },
    railVisible,
    onToggleRail: () => setRailVisible((v) => !v),
    inspectorOpen,
    onToggleInspector: () => setInspectorOpen((v) => !v),
    animationOpen,
    onToggleAnimation: () => setAnimationOpen((v) => !v),
  };
  const flyoutShown = railVisible && flyout !== null;
  const leftPanel: FlyoutPanel = flyout ?? 'shapes';
  // The bottom cards sit between the left and right cards, never under them (md and up).
  const stackStyle = {
    '--stack-l': `${!railVisible ? CARD_MARGIN : flyoutShown ? FLYOUT_INSET : RAIL_ONLY_INSET}px`,
    '--stack-r': `${inspectorOpen ? INSPECTOR_INSET : CARD_MARGIN}px`,
  } as CSSProperties;

  useEffect(() => {
    const theme = initialTheme();
    applyTheme(theme);
    const engine = new MaxGraphEngine({ container: canvasRef.current! });
    const controller = new EditorController(engine, browserFiles, indexedDbAutosave(), createEditorStore(theme));
    const clock = new TimelineClock();
    // Non-production builds only: lets browser checks and the perf bench drive the editor.
    if (import.meta.env.MODE !== 'production') (window as unknown as { __graph?: unknown }).__graph = { engine, clock };
    const overlay = new AnimationOverlay(engine, clock);
    let disposed = false;
    // restore() reports its own failure as a notice (shown as a toast); the editor opens on an empty diagram either way.
    controller
      .restore()
      .catch(() => controller.store.setState({ notice: { kind: 'error', text: 'Could not restore the autosaved diagram.' } }))
      .then(() => !disposed && setSession({ engine, controller, anim: { clock, overlay } }));

    // Users who ask for reduced motion get a paused animation; they can still press Play on purpose.
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReduce = () => reduce?.matches && clock.pause();
    onReduce();
    reduce?.addEventListener?.('change', onReduce);

    const flush = () => void controller.flushAutosave();
    const onHide = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    const unsaved = (e: BeforeUnloadEvent) => controller.store.getState().dirty && e.preventDefault();
    window.addEventListener('beforeunload', unsaved);

    return () => {
      delete (window as unknown as { __graph?: unknown }).__graph;
      disposed = true;
      reduce?.removeEventListener?.('change', onReduce);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', unsaved);
      overlay.dispose();
      controller.dispose();
      engine.destroy();
    };
  }, []);

  return (
    // Canvas fills the window from md up and every card floats over it; the wrapper passes pointer events through, cards take them back.
    // Below md nothing floats: toolbar, canvas and status are stacked in normal flow and the panels are drawers.
    <div data-shell className="relative flex h-full flex-col overflow-hidden">
      {session ? <Loaded session={session} panels={panels} /> : <div className="h-10 border-b border-border md:hidden" />}
      <div className="relative min-h-40 flex-1 md:absolute md:inset-0">
        <div
          ref={canvasRef}
          className="absolute inset-0 min-w-0 overflow-auto"
          data-testid="canvas"
          onDragOver={(e) => {
            if (!session || !e.dataTransfer.types.includes(ICON_DRAG_TYPE)) return;
            e.preventDefault(); // accept the drop
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            const id = e.dataTransfer.getData(ICON_DRAG_TYPE);
            if (!session || !id) return;
            e.preventDefault();
            // The canvas pads itself so Fit avoids the cards; the engine's client-to-diagram mapping does not include that padding.
            void session.controller.dropIcon(id, { x: e.clientX - insets.left, y: e.clientY - insets.top });
          }}
        />
        {session ? (
          <EmptyHint
            engine={session.engine}
            controller={session.controller}
            insets={insets}
            onOpenIcons={() => {
              setFlyout('icons');
              setLeftOpen(true);
            }}
          />
        ) : (
          <LoadingHint />
        )}
        {session && (
          <>
            {railVisible && (
              <LeftRail
                flyout={flyout}
                layersOpen={inspectorOpen && tab === 'layers'}
                scheduleOpen={scheduleOpen}
                onFlyout={(p) => setFlyout((f) => (f === p ? null : p))}
                onLayers={() => {
                  if (inspectorOpen && tab === 'layers') setInspectorOpen(false);
                  else {
                    setTab('layers');
                    setInspectorOpen(true);
                  }
                }}
                onSchedule={() => session.controller.toggleSchedule()}
              />
            )}
            <Drawer
              id="panel-left"
              side="left"
              label="Shapes and icons"
              zone="left"
              open={leftOpen}
              onClose={() => setLeftOpen(false)}
              className={`${leftOpen ? 'flex' : 'hidden'} ${
                flyoutShown ? 'md:flex' : 'md:hidden'
              } absolute inset-y-0 left-0 z-30 min-h-0 w-64 max-w-[85%] flex-col overflow-y-auto overflow-x-hidden border-r border-border bg-raised text-text shadow-float outline-none md:pointer-events-auto md:inset-y-auto md:left-[64px] md:top-[68px] md:max-h-[calc(100%-132px)] md:w-[232px] md:max-w-none md:rounded-card md:border`}
            >
              <div role="tablist" aria-label="Left panel" className="m-2 mb-0 flex shrink-0 gap-0.5 rounded-field bg-panel p-0.5 md:hidden">
                {(['shapes', 'icons'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={leftPanel === p}
                    onClick={() => setFlyout(p)}
                    className={`min-h-11 flex-1 rounded-control px-2 text-body font-medium ${leftPanel === p ? 'bg-raised text-text ring-1 ring-inset ring-border' : 'text-text-muted'}`}
                  >
                    {p === 'shapes' ? 'Shapes' : 'Icons'}
                  </button>
                ))}
              </div>
              <h2 className="hidden px-3 pt-2.5 text-title font-semibold md:block">{leftPanel === 'shapes' ? 'Shapes' : 'Icons'}</h2>
              {leftPanel === 'shapes' ? <ShapesPanel controller={session.controller} /> : <IconPalette controller={session.controller} hideHeader />}
            </Drawer>
            <Drawer
              id="panel-right"
              side="right"
              label="Properties"
              zone="right"
              open={rightOpen}
              onClose={() => setRightOpen(false)}
              className={`${rightOpen ? 'flex' : 'hidden'} ${
                inspectorOpen ? 'md:flex' : 'md:hidden'
              } absolute inset-y-0 right-0 z-30 min-h-0 w-72 max-w-[90%] flex-col overflow-hidden border-l border-border bg-raised text-text shadow-float outline-none md:pointer-events-auto md:inset-y-auto md:right-3 md:top-[68px] md:max-h-[calc(100%-132px)] md:w-[264px] md:max-w-none md:rounded-card md:border`}
            >
              <InspectorBody engine={session.engine} controller={session.controller} tab={tab} onTab={setTab} />
            </Drawer>
          </>
        )}
      </div>
      {session && (
        <div
          style={stackStyle}
          className="relative z-20 flex shrink-0 flex-col items-center gap-2 md:pointer-events-none md:absolute md:bottom-3 md:left-[var(--stack-l)] md:right-[var(--stack-r)]"
        >
          <div className="pointer-events-auto empty:hidden max-md:w-full">
            <UpdatePrompt />
          </div>
          {scheduleOpen && (
            <FloatingCard
              zone="bottom"
              className="w-full max-w-5xl overflow-hidden max-md:rounded-none max-md:border-x-0 max-md:shadow-none [&>section]:border-t-0 [&>section]:bg-transparent"
            >
              <SchedulePanel engine={session.engine} controller={session.controller} />
            </FloatingCard>
          )}
          {animationOpen && (
            <FloatingCard
              id="animation-card"
              zone="bottom"
              className="max-h-[40vh] w-full max-w-3xl overflow-auto max-md:rounded-none max-md:border-x-0 max-md:shadow-none [&>div]:border-t-0"
            >
              <AnimationBar engine={session.engine} controller={session.controller} anim={session.anim} />
            </FloatingCard>
          )}
          {/* Toasts float above the status pill and never take layout space; on phones they float over the canvas bottom edge. */}
          <div className="pointer-events-none z-40 flex w-full justify-center empty:hidden max-md:fixed max-md:inset-x-3 max-md:bottom-14 max-md:w-auto">
            <Notices controller={session.controller} />
          </div>
          <StatusPill engine={session.engine} controller={session.controller} canvas={canvasRef} />
        </div>
      )}
    </div>
  );
}

function LoadingHint() {
  return (
    <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-body text-text-muted">
      <span className="flex items-center gap-2">
        <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-text-muted border-t-transparent motion-reduce:animate-none" />
        Restoring your diagram…
      </span>
    </div>
  );
}

/** Shown over an empty canvas, centred in the free area between the cards; it never takes pointer events, so drawing and dropping still reach the canvas. */
function EmptyHint({
  engine,
  controller,
  insets,
  onOpenIcons,
}: {
  engine: DiagramEngine;
  controller: EditorController;
  insets: Insets;
  onOpenIcons: () => void;
}) {
  const revision = useStore(controller.store, (s) => s.revision);
  const empty = useMemo(() => {
    void revision;
    return engine.getCells().length === 0;
  }, [engine, revision]);
  if (!empty) return null;
  return (
    <EmptyState
      style={{ paddingTop: insets.top, paddingRight: insets.right, paddingBottom: insets.bottom, paddingLeft: insets.left }}
      onAddShape={() => controller.addShape('rectangle')}
      onImport={() => {
        void controller.open();
      }}
      onOpenIcons={onOpenIcons}
    />
  );
}

function Loaded({ session: { engine, controller }, panels }: { session: Session; panels: PanelToggles }) {
  const theme = useStore(controller.store, (s) => s.theme);
  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A modal dialog owns the keyboard: no diagram shortcuts while it is open.
      if (e.target instanceof Element && e.target.closest('[role=dialog]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        void (e.shiftKey ? controller.saveAs() : controller.save());
      } else if (mod && key === 'o') {
        e.preventDefault();
        if (confirmDiscard(controller)) void controller.open();
      } else if (isTextTarget(e.target)) return;
      else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) engine.redo();
        else engine.undo();
      } else if (mod && key === 'g') {
        e.preventDefault(); // the browser's find-next
        if (e.shiftKey) engine.ungroupSelection();
        else engine.groupSelection();
      } else if (mod && key === 'y') {
        e.preventDefault();
        engine.redo();
      } else if (!mod && !e.altKey && !e.shiftKey && (key === 'v' || key === 'c')) {
        if (e.target instanceof Element && e.target.closest('[role=menu]')) return; // typing in a menu searches it
        controller.setTool(key === 'v' ? 'select' : 'connect');
      } else if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        engine.deleteSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, controller]);

  return <Toolbar engine={engine} controller={controller} panels={panels} />;
}
