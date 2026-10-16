import { useEffect, useState, type RefObject } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, IconButton } from './controls';
import { FloatingCard } from './FloatingCard';
import { Icon } from './Icon';

/**
 * The current zoom in percent. The engine has no scale accessor, so it is read from the canvas mapping: two client points a known
 * distance apart land this many diagram units apart (clientToGraph is a pure mapping, so scroll cancels out).
 */
function useZoomPercent(engine: DiagramEngine, canvas: RefObject<HTMLElement | null>): number | null {
  const [percent, setPercent] = useState<number | null>(100);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const c = canvas.current;
      if (!c) return;
      const r = c.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const a = engine.clientToGraph({ x: x - 50, y });
      const b = engine.clientToGraph({ x: x + 50, y });
      if (!a || !b || b.x === a.x) return;
      setPercent(Math.round((100 / (b.x - a.x)) * 100));
    };
    // Geometry events arrive on every drag frame and most are moves, not zooms: read at most every ZOOM_READ_MS (trailing edge).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (frame || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        frame = requestAnimationFrame(read);
      }, ZOOM_READ_MS);
    };
    frame = requestAnimationFrame(read);
    const off = engine.subscribe((e) => (e.type === 'geometry' || e.type === 'load') && schedule());
    return () => {
      off();
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [engine, canvas]);
  return percent;
}

/** Minimum gap between zoom readings while the diagram is changing. */
const ZOOM_READ_MS = 150;

const Divider = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />;

/** How long the saved state and selection count must stay unchanged before they are announced. */
export const STATUS_DEBOUNCE_MS = 800;

/** The value after it has stayed the same for `ms`; the first value is returned at once. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** Bottom-centre pill: saved state, selection count, zoom out / value / zoom in, Fit. All as visible text. */
export function StatusPill({ engine, controller, canvas }: { engine: DiagramEngine; controller: EditorController; canvas: RefObject<HTMLElement | null> }) {
  const dirty = useStore(controller.store, (s) => s.dirty);
  const count = useStore(controller.store, (s) => s.selectionCount);
  const percent = useZoomPercent(engine, canvas);
  const paused = useStore(controller.store, (s) => s.autosavePaused);
  const status = useDebounced(`${paused ? 'Autosave paused, unsaved changes' : dirty ? 'Unsaved changes' : 'Saved'}${count > 0 ? `, ${count} selected` : ''}`, STATUS_DEBOUNCE_MS);
  return (
    <FloatingCard
      pill
      zone="bottom"
      role="region"
      aria-label="Document status and zoom"
      className="flex h-9 max-w-full items-center gap-0.5 whitespace-nowrap px-2 text-small text-text max-md:w-full max-md:justify-center max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:shadow-none"
    >
      {/* Announces saved / unsaved and the selection count, settled for a moment so a drag or a burst of edits is not read out. Zoom is not live. */}
      <span role="status" className="sr-only" data-testid="status-live">
        {status}
      </span>
      <span className="flex min-w-[4.75rem] items-center gap-1.5 px-1 sm:min-w-[7.5rem]" data-testid="save-state">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${paused ? 'bg-danger' : dirty ? 'bg-warning' : 'bg-success'}`} />
        <span>
          {paused ? (
            <>
              Autosave paused
            </>
          ) : dirty ? (
            <>
              Unsaved<span className="max-sm:hidden"> changes</span>
            </>
          ) : (
            'Saved'
          )}
        </span>
      </span>
      {/* The slot keeps its width when empty so the zoom and Fit buttons do not move as a selection appears. */}
      <span className="flex min-w-[5.5rem] items-center" data-testid="selection-slot">
        {count > 0 && (
          <>
            <Divider />
            <span className="px-1" data-testid="selection-count">
              {count} selected
            </span>
          </>
        )}
      </span>
      <Divider />
      <IconButton label="Zoom out" icon="minus" onClick={() => engine.zoomOut()} className="rounded-pill" />
      <Button onClick={() => engine.zoomReset()} title="Actual size (100%)" aria-label={percent === null ? 'Actual size' : `Zoom ${percent}%. Actual size`} className="min-w-12 px-1 font-mono text-small font-medium">
        {percent === null ? '' : `${percent}%`}
      </Button>
      <IconButton label="Zoom in" icon="plus" onClick={() => engine.zoomIn()} className="rounded-pill" />
      <Divider />
      <Button onClick={() => engine.zoomFit()} title="Fit to window" aria-label="Fit to window" className="rounded-pill px-2 text-small">
        <Icon name="fit" size={14} />
        Fit
      </Button>
    </FloatingCard>
  );
}
