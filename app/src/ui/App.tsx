import { useEffect, useRef, useState } from 'react';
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
import { ICON_DRAG_TYPE, IconPalette } from './IconPalette';
import { LayersPanel } from './LayersPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { SchedulePanel } from './SchedulePanel';
import { Toolbar } from './Toolbar';
import { UpdatePrompt } from './UpdatePrompt';

interface Session {
  engine: DiagramEngine;
  controller: EditorController;
  anim: AnimationSession;
}

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export function App() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<Session | null>(null);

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
    controller.restore().then(() => !disposed && setSession({ engine, controller, anim: { clock, overlay } }));

    const flush = () => void controller.flushAutosave();
    const onHide = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    const unsaved = (e: BeforeUnloadEvent) => controller.store.getState().dirty && e.preventDefault();
    window.addEventListener('beforeunload', unsaved);

    return () => {
      delete (window as unknown as { __graph?: unknown }).__graph;
      disposed = true;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', unsaved);
      overlay.dispose();
      controller.dispose();
      engine.destroy();
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      {session ? <Loaded session={session} /> : <div className="h-10 border-b border-slate-200 dark:border-slate-700" />}
      <div className="flex min-h-40 flex-1">
        {session && (
          <div className="flex min-h-0 w-44 shrink-0 flex-col overflow-y-auto border-r border-slate-200 dark:border-slate-700">
            <IconPalette controller={session.controller} />
          </div>
        )}
        <div
          ref={canvasRef}
          className="relative min-w-0 flex-1 overflow-auto"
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
            void session.controller.dropIcon(id, { x: e.clientX, y: e.clientY });
          }}
        />
        {session && (
          <div className="flex min-h-0 w-56 shrink-0 flex-col">
            <PropertiesPanel engine={session.engine} controller={session.controller} />
            <LayersPanel engine={session.engine} controller={session.controller} />
          </div>
        )}
      </div>
      {session && <AnimationBar engine={session.engine} controller={session.controller} anim={session.anim} />}
      {session && <ScheduleSlot session={session} />}
      <UpdatePrompt />
    </div>
  );
}

function ScheduleSlot({ session: { engine, controller } }: { session: Session }) {
  const open = useStore(controller.store, (s) => s.scheduleOpen);
  return open ? <SchedulePanel engine={engine} controller={controller} /> : null;
}

function Loaded({ session: { engine, controller } }: { session: Session }) {
  const theme = useStore(controller.store, (s) => s.theme);
  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      } else if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        engine.deleteSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, controller]);

  return <Toolbar engine={engine} controller={controller} />;
}
