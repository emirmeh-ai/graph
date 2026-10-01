import { useEffect, useState, type RefObject } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, IconButton } from './controls';
import { FloatingCard } from './FloatingCard';
import { Icon } from './Icon';

/**
 * The current zoom in percent. The engine has no scale accessor, so it is read from the canvas mapping: two client points a known
 * distance apart land this many diagram units apart (clientToGraph is a pure mapping, so padding and scroll cancel out).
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
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    schedule();
    const off = engine.subscribe((e) => (e.type === 'geometry' || e.type === 'load') && schedule());
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [engine, canvas]);
  return percent;
}

const Divider = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />;

/** Bottom-centre pill: saved state, selection count, zoom out / value / zoom in, Fit. All as visible text. */
export function StatusPill({ engine, controller, canvas }: { engine: DiagramEngine; controller: EditorController; canvas: RefObject<HTMLElement | null> }) {
  const dirty = useStore(controller.store, (s) => s.dirty);
  const count = useStore(controller.store, (s) => s.selectionCount);
  const percent = useZoomPercent(engine, canvas);
  return (
    <FloatingCard
      pill
      zone="bottom"
      role="group"
      aria-label="Document status and zoom"
      className="flex h-9 max-w-full items-center gap-0.5 whitespace-nowrap px-2 text-small text-text max-md:w-full max-md:justify-center max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:shadow-none"
    >
      <span className="flex items-center gap-1.5 px-1" data-testid="save-state">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dirty ? 'bg-warning' : 'bg-success'}`} />
        <span>
          {dirty ? (
            <>
              Unsaved<span className="max-sm:hidden"> changes</span>
            </>
          ) : (
            'Saved'
          )}
        </span>
      </span>
      {count > 0 && (
        <>
          <Divider />
          <span className="px-1" data-testid="selection-count">
            {count} selected
          </span>
        </>
      )}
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
