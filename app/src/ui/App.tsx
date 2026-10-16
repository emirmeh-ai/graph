import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { useStore } from 'zustand';
import { TimelineClock } from '../anim/clock';
import { AnimationOverlay } from '../anim/overlay';
import { SCENES_ATTR, parseScenes, type Scene } from '../anim/scenes';
import { MaxGraphEngine } from '../engine/MaxGraphEngine';
import type { DiagramEngine, Tool } from '../engine/DiagramEngine';
import { indexedDbAutosave } from '../io/autosave';
import { idbStencilStore } from '../io/stencils';
import { browserFiles } from '../io/files';
import { isShareHash } from '../io/share';
import { EditorController, createEditorStore } from '../state/editor';
import { applyTheme, initialTheme } from '../theme';
import { AnimationBar, type AnimationSession } from './AnimationBar';
import { confirmDiscard } from './confirm';
import { Drawer, MD_QUERY, useBelowMd } from './Drawer';
import { FloatingCard } from './FloatingCard';
import { ICON_DRAG_TYPE, IconPalette } from './IconPalette';
import { STENCIL_DRAG_TYPE } from './StencilsSection';
import { InspectorBody, type InspectorTab } from './Inspector';
import { LeftRail, ShapesPanel, type FlyoutPanel } from './LeftRail';
import { SchedulePanel } from './SchedulePanel';
import { ReviewPanel } from './ReviewPanel';
import { focusCanvas } from './focusCanvas';
import { SegmentedTabs, tabId, tabPanelId } from './SegmentedTabs';
import { EmptyState } from './EmptyState';
import { TemplatesDialog, startFromTemplate } from './TemplatesDialog';
import { StatusPill } from './StatusPill';
import { Presentation } from './Presentation';
import { Notices } from './Toast';
import { useSpeedBadgesPref } from './speedBadgesPref';
import { useCanvasPrefs } from './canvasPref';
import { PagePickerDialog, type PagePickRequest } from './PagePickerDialog';
import { shouldReduceMotion, useKeepMotionPref } from './motionPref';
import { useMinimapPref } from './minimapPref';
import { MINIMAP_INSET, Minimap } from './Minimap';
import { Toolbar, type PanelToggles } from './Toolbar';
import { HelpDialog } from './HelpDialog';
import { UpdatePrompt } from './UpdatePrompt';
import { WelcomeNote } from './WelcomeNote';
import { inspectorMeetsStack, useFreeArea, type Insets } from './useFreeArea';

interface Session {
  engine: DiagramEngine;
  controller: EditorController;
  anim: AnimationSession;
}

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Single-character shortcuts (V, C, Delete, Backspace) fire only while focus is on the canvas or on the page body, never on a
 * button, tab, menu or field (WCAG 2.1.4): a stray keypress there must not delete the selection or switch tools.
 */
export const onCanvasOrBody = (t: EventTarget | null): boolean =>
  t === document.body || t === document.documentElement || (t instanceof Element && !!t.closest('#diagram-canvas'));

/** Tracks a media query (for example the pointer type); false where matchMedia does not exist. */
function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [query]);
  return matches;
}

/** Layout of the floating chrome (md and up), in px: card margin, the toolbar row below which the side cards start, and the stack offsets. */
const RAIL_ONLY_INSET = 68;
const FLYOUT_INSET = 308;
const INSPECTOR_INSET = 288;
const CARD_MARGIN = 12;
/** The rail is this much wider on a coarse pointer (44px buttons); the flyout and the bottom stack move over by the same amount. */
const COARSE_RAIL_EXTRA = 12;

/**
 * From md up the bottom cards leave room for the inspector column only when the inspector actually reaches into the stack's
 * vertical range; a short inspector (Design tab with nothing selected) must not narrow the schedule over its whole width.
 */
function useStackReservesRight(stack: RefObject<HTMLElement | null>, deps: ReadonlyArray<unknown>): boolean {
  const [reserve, setReserve] = useState(false);
  useLayoutEffect(() => {
    const el = stack.current;
    const insp = document.getElementById('panel-right');
    if (!el || !insp) return;
    const measure = () => {
      const i = insp.getBoundingClientRect();
      // The wide cards only: the status pill is centred and narrow, so it never meets the inspector column.
      let top = Infinity;
      for (const card of el.querySelectorAll<HTMLElement>('[data-stack-wide]')) {
        const r = card.getBoundingClientRect();
        if (r.height > 0) top = Math.min(top, r.top);
      }
      // A hidden inspector (display:none) has no box; below md the stack is in flow and the inspector is a drawer.
      setReserve(inspectorMeetsStack(i, top, CARD_MARGIN));
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    ro?.observe(el);
    ro?.observe(insp);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
    // The inspector is found by id because Drawer owns its panel ref; `deps` (spread, so not statically checkable) carries every
    // state change that mounts, unmounts or resizes the inspector or the cards, which is when the lookup and measurement must rerun.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack, ...deps]);
  return reserve;
}

/** Bare keys that pick a tool while the canvas (or the page body) has focus. */
const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', c: 'connect', l: 'line', a: 'arrow', p: 'pen' };

/**
 * Opens the diagram in a share link (`#d=v1....`) as a new untitled document, then drops the fragment from the address bar so a
 * reload does not open it again over later edits. Unsaved work is kept as a recovery copy, but the user is asked first.
 */
async function openShareLink(controller: EditorController): Promise<void> {
  const hash = location.hash;
  if (!isShareHash(hash)) return;
  // The address bar is cleaned once the user has answered; a link that fails to open says why in a notice.
  const accepted = !controller.store.getState().dirty || window.confirm('This link opens a shared diagram in a new untitled document. Your unsaved changes are kept under File > Recover earlier copy. Open it?');
  history.replaceState(null, '', location.pathname + location.search);
  if (accepted) await controller.openShared(hash);
}

export function App() {
  const canvasRef = useRef<HTMLElement>(null);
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
  const [reviewOpen, setReviewOpen] = useState(false);
  // The scenes being shown full screen; null while editing. The editor chrome is not rendered during a show.
  const [presenting, setPresenting] = useState<Scene[] | null>(null);
  const [updateShown, setUpdateShown] = useState(false);
  const [welcomeShown, setWelcomeShown] = useState(false);
  const below = useBelowMd();
  const [speedBadges, setSpeedBadges] = useSpeedBadgesPref(session?.engine);
  const canvasPrefs = useCanvasPrefs(session?.engine);
  const [keepMotion, setKeepMotion] = useKeepMotionPref();
  const [minimap, setMinimap] = useMinimapPref();
  const coarse = useMedia('(pointer: coarse)');
  // The icon palette is mounted on first visit and then kept (hidden when the other tab shows), so its search and scroll survive tab switches.
  const [iconsSeen, setIconsSeen] = useState(false);

  useEffect(() => {
    if (!session) return;
    const store = session.controller.store;
    setScheduleOpen(store.getState().scheduleOpen);
    setReviewOpen(store.getState().reviewOpen);
    return store.subscribe((s) => {
      setScheduleOpen(s.scheduleOpen);
      setReviewOpen(s.reviewOpen);
    });
  }, [session]);

  // Opening the schedule on a phone replaces the animation card (the toolbar's Animate button does the reverse).
  useEffect(() => {
    if (below && (scheduleOpen || reviewOpen)) setAnimationOpen(false);
  }, [below, scheduleOpen, reviewOpen]);

  const insets = useFreeArea(canvasRef, [!!session, railVisible, flyout, inspectorOpen, scheduleOpen, reviewOpen, animationOpen, updateShown, welcomeShown, minimap]);
  // The canvas is full-bleed; the engine aims Fit and insert-at-centre at the area the cards leave free.
  useEffect(() => {
    session?.engine.setViewInsets?.(insets);
  }, [session, insets]);
  const stackRef = useRef<HTMLDivElement>(null);
  const reserveRight = useStackReservesRight(stackRef, [!!session, inspectorOpen, tab, scheduleOpen, reviewOpen, animationOpen, updateShown, welcomeShown, minimap, rightOpen]);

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
    speedBadges,
    onToggleSpeedBadges: () => setSpeedBadges(!speedBadges),
    background: canvasPrefs.background,
    onBackground: canvasPrefs.setBackground,
    snap: canvasPrefs.snap,
    onToggleSnap: () => canvasPrefs.setSnap(!canvasPrefs.snap),
    keepMotion,
    onToggleKeepMotion: () => {
      setKeepMotion(!keepMotion);
      // Turning it on while the animation is paused only because of the system setting starts it; turning it off follows the system again.
      // Only a system that asks for reduced motion paused the animation, so only then does the switch start or stop it.
      if (session && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) (!keepMotion ? session.anim.clock.play() : session.anim.clock.pause());
    },
    defaultFlow: canvasPrefs.defaultFlow,
    onToggleDefaultFlow: () => canvasPrefs.setDefaultFlow(!canvasPrefs.defaultFlow),
    minimap,
    onToggleMinimap: () => setMinimap(!minimap),
    animationOpen,
    onToggleAnimation: () => {
      // Below md the bottom cards are in flow and share a short screen: one at a time.
      if (!animationOpen && below) session?.controller.toggleSchedule(false);
      setAnimationOpen(!animationOpen);
    },
    onPresent: () => session && setPresenting(parseScenes(session.engine.documentAttr(SCENES_ATTR))),
  };
  const flyoutShown = railVisible && flyout !== null;
  const leftPanel: FlyoutPanel = flyout ?? 'shapes';
  useEffect(() => {
    if (leftPanel === 'icons') setIconsSeen(true);
  }, [leftPanel]);
  // The bottom cards sit between the left and right cards, never under them (md and up).
  const stackStyle = {
    '--stack-l': `${!railVisible ? CARD_MARGIN : (flyoutShown ? FLYOUT_INSET : RAIL_ONLY_INSET) + (coarse ? COARSE_RAIL_EXTRA : 0)}px`,
    // The bottom cards stop short of the inspector (when it reaches down to them) and of the minimap in the corner.
    '--stack-r': `${Math.max(inspectorOpen && reserveRight ? INSPECTOR_INSET : CARD_MARGIN, minimap ? MINIMAP_INSET : CARD_MARGIN)}px`,
  } as CSSProperties;

  useEffect(() => {
    const theme = initialTheme();
    applyTheme(theme);
    const engine = new MaxGraphEngine({ container: canvasRef.current! });
    const controller = new EditorController(engine, browserFiles, indexedDbAutosave(), createEditorStore(theme), undefined, idbStencilStore());
    const clock = new TimelineClock();
    // Non-production builds only: lets browser checks and the perf bench drive the editor.
    const overlay = new AnimationOverlay(engine, clock, () => engine.currentTheme());
    if (import.meta.env.MODE !== 'production') (window as unknown as { __graph?: unknown }).__graph = { engine, clock, overlay };
    // A connector whose speed text rides on its dots does not also draw the static badge.
    engine.setBadgeSuppressor((id) => overlay.isLabelled(id));
    overlay.onLabelledChange = () => engine.refreshSpeedBadges();
    let disposed = false;
    // restore() reports its own failure as a notice (shown as a toast); the editor opens on an empty diagram either way.
    controller
      .restore()
      .catch(() => controller.store.setState({ notice: { kind: 'error', text: 'Could not restore the autosaved diagram.' } }))
      .then(() => openShareLink(controller))
      .then(() => {
        // Only now: a link handled while restore() was still reading could be overwritten by the old autosave.
        if (!disposed) window.addEventListener('hashchange', onHash);
      })
      .then(() => !disposed && setSession({ engine, controller, anim: { clock, overlay } }));
    // A link pasted into the address bar of the open tab only changes the hash; handle it like a link the page started with.
    const onHash = () => void openShareLink(controller);

    // Users who ask for reduced motion get a paused animation; they can still press Play on purpose. View > Keep animations on opts out.
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReduce = () => shouldReduceMotion() && clock.pause();
    onReduce();
    reduce?.addEventListener?.('change', onReduce);

    const flush = () => void controller.flushAutosave();
    const onHide = () => (document.visibilityState === 'hidden' ? flush() : void controller.recheckAutosave());
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    const unsaved = (e: BeforeUnloadEvent) => controller.store.getState().dirty && e.preventDefault();
    window.addEventListener('beforeunload', unsaved);

    return () => {
      delete (window as unknown as { __graph?: unknown }).__graph;
      disposed = true;
      reduce?.removeEventListener?.('change', onReduce);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', unsaved);
      overlay.dispose();
      engine.setBadgeSuppressor(undefined);
      controller.dispose();
      engine.destroy();
    };
  }, []);

  return (
    // Canvas fills the window from md up and every card floats over it; the canvas element itself is full-bleed, so clicks, drags,
    // drops and the wheel work in the bands beside the cards. The wrapper passes pointer events through, cards take them back.
    // Below md nothing floats: toolbar, canvas and status are stacked in normal flow and the panels are drawers.
    <div data-shell className="relative flex h-full flex-col overflow-hidden">
      <a
        href="#diagram-canvas"
        className="sr-only z-50 rounded-control bg-raised px-3 py-2 text-body font-medium text-accent-text focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
        onClick={(e) => {
          e.preventDefault();
          canvasRef.current?.focus();
        }}
      >
        Skip to diagram canvas
      </a>
      {/* The h1 lives in the toolbar's <header> (the page's one banner); the placeholder stands in until the session exists. */}
      {session && !presenting ? (
        <Loaded session={session} panels={panels} />
      ) : (
        <header className="h-10 border-b border-border md:hidden">
          <h1 className="sr-only">Graph diagram editor</h1>
        </header>
      )}
      <div className="relative min-h-40 flex-1 md:absolute md:inset-0">
        <main
          ref={canvasRef}
          id="diagram-canvas"
          aria-label="Diagram canvas"
          aria-busy={!session}
          tabIndex={0}
          className="absolute inset-0 min-w-0 overflow-auto outline-none"
          data-testid="canvas"
          onDragOver={(e) => {
            if (!session || !(e.dataTransfer.types.includes(ICON_DRAG_TYPE) || e.dataTransfer.types.includes(STENCIL_DRAG_TYPE) || e.dataTransfer.types.includes('Files'))) return;
            e.preventDefault(); // accept the drop
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            const file = session ? [...e.dataTransfer.files].find((f) => /^image\/(png|jpeg|svg\+xml)$/.test(f.type) || /\.(png|jpe?g|svg)$/i.test(f.name)) : undefined;
            if (session && file) {
              e.preventDefault();
              const at = { x: e.clientX, y: e.clientY };
              void session.controller.insertImageFile(file, at);
              return;
            }
            const stencil = e.dataTransfer.getData(STENCIL_DRAG_TYPE);
            if (session && stencil) {
              e.preventDefault();
              void session.controller.insertStencil(stencil, { x: e.clientX, y: e.clientY });
              return;
            }
            const id = e.dataTransfer.getData(ICON_DRAG_TYPE);
            if (!session || !id) return;
            e.preventDefault();
            void session.controller.dropIcon(id, { x: e.clientX, y: e.clientY });
          }}
        />
        {/* Persistent live region: it exists before the restore finishes, so the change of its text is announced. */}
        <div role="status" className="sr-only">
          {session ? 'Diagram ready.' : 'Restoring your diagram…'}
        </div>
        {session ? (
          presenting ? null : <EmptyHint
            engine={session.engine}
            controller={session.controller}
            insets={insets}
            onOpenIcons={() => {
              setRailVisible(true); // the flyout hangs off the rail; with the rail hidden there would be nothing to show
              setFlyout('icons');
              // Below md the panel is a drawer; from md up it is the flyout and leftOpen would only leave a stale drawer state.
              if (!window.matchMedia?.(MD_QUERY).matches) setLeftOpen(true);
            }}
          />
        ) : (
          <LoadingHint />
        )}
        {session && presenting && <Presentation engine={session.engine} anim={session.anim} scenes={presenting} onExit={() => setPresenting(null)} />}
        {session && !presenting && (
          <>
            {railVisible && (
              <LeftRail
                flyout={flyout}
                layersOpen={inspectorOpen && tab === 'layers'}
                scheduleOpen={scheduleOpen}
                reviewOpen={reviewOpen}
                onFlyout={(p) => setFlyout((f) => (f === p ? null : p))}
                onLayers={() => {
                  if (inspectorOpen && tab === 'layers') setInspectorOpen(false);
                  else {
                    setTab('layers');
                    setInspectorOpen(true);
                  }
                }}
                onSchedule={() => session.controller.toggleSchedule()}
                onReview={() => session.controller.toggleReview()}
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
              } ${leftPanel === 'shapes' ? 'max-md:bottom-auto max-md:max-h-full' : ''} absolute inset-y-0 left-0 z-30 min-h-0 w-64 max-w-[85%] flex-col overflow-y-auto overflow-x-hidden border-r border-border bg-raised text-text shadow-float outline-none md:pointer-events-auto md:inset-y-auto md:left-[64px] pointer-coarse:md:left-[76px] md:top-[68px] md:max-h-[calc(100%-132px)] md:w-[232px] md:max-w-none md:rounded-card md:border`}
            >
              <SegmentedTabs
                base="left-panel"
                label="Left panel"
                value={leftPanel}
                onChange={(v) => setFlyout(v as FlyoutPanel)}
                tabs={[
                  { id: 'shapes', label: 'Shapes' },
                  { id: 'icons', label: 'Icons' },
                ]}
                className="m-2 mb-0 shrink-0 md:hidden"
              />
              <h2 className="hidden px-3 pt-2.5 text-title font-semibold md:block">{leftPanel === 'shapes' ? 'Shapes' : 'Icons'}</h2>
              {(['shapes', 'icons'] as const).map((p) =>
                p === 'icons' && !iconsSeen && leftPanel !== 'icons' ? null : (
                  <div
                    key={p}
                    id={tabPanelId('left-panel', p)}
                    role={below ? 'tabpanel' : undefined}
                    aria-labelledby={below ? tabId('left-panel', p) : undefined}
                    hidden={leftPanel !== p}
                    className="flex min-h-0 flex-col"
                    // On a phone the drawer covers the canvas: close it once a shape is added so the new shape is visible.
                    onClick={p === 'shapes' && below ? (e) => e.target instanceof Element && e.target.closest('button') && setLeftOpen(false) : undefined}
                  >
                    {p === 'shapes' ? <ShapesPanel controller={session.controller} /> : <IconPalette controller={session.controller} hideHeader />}
                  </div>
                ),
              )}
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
              <InspectorBody engine={session.engine} controller={session.controller} tab={tab} onTab={setTab} onPresent={panels.onPresent} />
            </Drawer>
          </>
        )}
      </div>
      {session && !presenting && (
        <div
          ref={stackRef}
          style={stackStyle}
          className="relative z-20 flex shrink-0 flex-col items-center gap-2 md:pointer-events-none md:absolute md:bottom-3 md:left-[var(--stack-l)] md:right-[var(--stack-r)]"
        >
          <div className="pointer-events-auto empty:hidden max-md:w-full">
            <UpdatePrompt onShownChange={setUpdateShown} />
          </div>
          <div className="pointer-events-auto empty:hidden max-md:w-full">
            <WelcomeNote onShownChange={setWelcomeShown} />
          </div>
          {scheduleOpen && (
            <FloatingCard
              id="schedule-card"
              data-stack-wide
              zone="bottom"
              className="w-full max-w-5xl overflow-hidden max-md:rounded-none max-md:border-x-0 max-md:shadow-none [&>section]:border-t-0 [&>section]:bg-transparent"
            >
              <SchedulePanel engine={session.engine} controller={session.controller} />
            </FloatingCard>
          )}
          {reviewOpen && (
            <FloatingCard
              id="review-card"
              role="region"
              aria-label="Design check"
              data-stack-wide
              zone="bottom"
              className="max-h-[45vh] w-full max-w-5xl overflow-auto max-md:rounded-none max-md:border-x-0 max-md:shadow-none"
            >
              <ReviewPanel engine={session.engine} controller={session.controller} />
            </FloatingCard>
          )}
          {animationOpen && (
            <FloatingCard
              id="animation-card"
              role="region"
              aria-label="Animation"
              data-stack-wide
              zone="bottom"
              className="max-h-[40vh] w-full max-w-5xl overflow-auto max-md:rounded-none max-md:border-x-0 max-md:shadow-none [&>div]:border-t-0"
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
      {session && !presenting && minimap && !below && <Minimap engine={session.engine} />}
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
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const empty = useMemo(() => {
    void revision;
    return engine.getCells().length === 0;
  }, [engine, revision]);
  if (!empty) return null;
  return (
    <>
    {templatesOpen && <TemplatesDialog onPick={(t) => startFromTemplate(controller, t)} onClose={() => setTemplatesOpen(false)} />}
    <EmptyState
      onUseTemplate={() => setTemplatesOpen(true)}
      style={{ paddingTop: insets.top, paddingRight: insets.right, paddingBottom: insets.bottom, paddingLeft: insets.left }}
      // The card unmounts as soon as the canvas has content, taking focus with it: park focus on the canvas first.
      onAddShape={() => {
        focusCanvas();
        controller.addShape('rectangle');
      }}
      onImport={() => {
        focusCanvas();
        void controller.open();
      }}
      onOpenIcons={onOpenIcons}
    />
    </>
  );
}

export function Loaded({ session: { engine, controller, anim }, panels }: { session: Session; panels: PanelToggles }) {
  const theme = useStore(controller.store, (s) => s.theme);
  useEffect(() => applyTheme(theme), [theme]);
  const [helpOpen, setHelpOpen] = useState(false);
  // A multi-page import asks which pages to keep; the answer is sent back through this request.
  const [pickRequest, setPickRequest] = useState<PagePickRequest | null>(null);
  const pending = useRef<PagePickRequest | null>(null);
  useEffect(() => {
    controller.pagePicker = (names) =>
      new Promise((resolve) => {
        const request: PagePickRequest = { names, resolve: (picked) => ((pending.current = null), resolve(picked)) };
        pending.current = request;
        setPickRequest(request);
      });
    return () => {
      controller.pagePicker = undefined;
      // Leaving this screen (the presentation) must not leave an import waiting for an answer for ever.
      pending.current?.resolve(null);
    };
  }, [controller]);

  useEffect(() => {
    // Ctrl+C / Ctrl+X / Ctrl+V: an in-app clipboard of the selected cells (same piece format as stencils).
    let clip: { xml: string; w: number; h: number } | null = null;
    const copy = (): boolean => {
      const piece = engine.exportSelectionFragment();
      if (!piece) return false;
      clip = piece;
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      // A modal dialog owns the keyboard: no diagram shortcuts while it is open.
      if (e.target instanceof Element && e.target.closest('[role=dialog]')) return;
      // A modal dialog owns the keyboard even when a click inside it left focus on the body.
      if (document.querySelector('[role=dialog][aria-modal=true]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        void (e.shiftKey ? controller.saveAs() : controller.save());
      } else if (mod && key === 'o') {
        e.preventDefault();
        if (confirmDiscard(controller)) void controller.open();
      } else if (isTextTarget(e.target)) return;
      else if (mod && !e.altKey && (key === 'c' || key === 'x') && onCanvasOrBody(e.target)) {
        if (window.getSelection()?.toString()) return; // real text selected: keep the browser's copy
        e.preventDefault();
        if (copy() && key === 'x') engine.deleteSelection();
      } else if (mod && !e.altKey && key === 'v' && onCanvasOrBody(e.target)) {
        if (!clip) return;
        e.preventDefault();
        try {
          engine.insertFragment(clip.xml, clip);
        } catch (err) {
          console.error('paste failed', err);
        }
      } else if (mod && key === 'z') {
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
      } else if (mod && !e.altKey && !e.shiftKey && key === 'd') {
        e.preventDefault(); // the browser's bookmark-page
        if (onCanvasOrBody(e.target)) engine.duplicateSelection();
      } else if (mod && !e.altKey && !e.shiftKey && key === 'a') {
        if (!onCanvasOrBody(e.target)) return; // elsewhere the browser's select-all stays
        e.preventDefault();
        engine.selectAll();
      } else if (!mod && !e.altKey && e.key === '?') {
        if (!onCanvasOrBody(e.target) || document.querySelector('[role=dialog]')) return;
        e.preventDefault();
        setHelpOpen(true);
      } else if (!mod && !e.altKey && !e.shiftKey && key === 'f') {
        if (!onCanvasOrBody(e.target)) return;
        e.preventDefault();
        engine.zoomFit();
      } else if (!mod && !e.altKey && !e.shiftKey && key === 'escape') {
        if (e.defaultPrevented || !onCanvasOrBody(e.target) || controller.store.getState().tool === 'select') return;
        controller.setTool('select');
      } else if (!mod && !e.altKey && !e.shiftKey && Object.hasOwn(TOOL_KEYS, key)) {
        if (!onCanvasOrBody(e.target)) return; // WCAG 2.1.4: a bare letter must not act while focus is on a control or in a menu
        controller.setTool(TOOL_KEYS[key]!);
      } else if (key === 'delete' || key === 'backspace') {
        if (!onCanvasOrBody(e.target)) return; // on a button or tab, Backspace/Delete keep their own meaning
        e.preventDefault();
        engine.deleteSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, controller]);

  return (
    <>
      <Toolbar engine={engine} controller={controller} panels={panels} anim={anim} onHelp={() => setHelpOpen(true)} />
      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
      {pickRequest && <PagePickerDialog request={pickRequest} onDone={() => setPickRequest(null)} />}
    </>
  );
}
