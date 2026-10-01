import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MD_QUERY } from './Drawer';

export interface Insets {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

const NONE: Insets = { top: 0, left: 0, right: 0, bottom: 0 };
/** Breathing room between a card and the diagram that Fit places next to it. */
const GAP = 12;

/**
 * Finds the area of the canvas that no floating card covers. Every card carries data-chrome="top|left|right|bottom"; each side's
 * inset is how far the cards on that side reach into the canvas wrapper (the canvas element's parent). The canvas element itself is
 * then sized to that free area (inline top/left/right/bottom), never padded: maxGraph's mouse mapping (rubber band, connection
 * preview, handles) assumes the container's content box starts at its border box, so padding would offset every pointer
 * interaction. Sizing the container makes Fit, zoom, insert-at-centre and pointer input all aim at the free area natively, and the
 * scrollbars sit beside the cards instead of under them. Below md nothing floats, so the insets are zero and the canvas fills its wrapper.
 *
 * The wrapper paints the same 24px grid as the canvas (.graph-surface), kept in step with the canvas scroll, so the band around
 * the free area does not look bare.
 *
 * `deps` are the layout flags (which cards are open); the insets are re-measured when they change, on resize, and when a card resizes.
 */
export function useFreeArea(canvas: RefObject<HTMLElement | null>, deps: ReadonlyArray<unknown>): Insets {
  const [insets, setInsets] = useState<Insets>(NONE);
  // A ref, not an effect-local: the effect re-runs when `deps` change and must still know the last applied insets.
  const last = useRef<Insets>(NONE);

  useLayoutEffect(() => {
    const c = canvas.current;
    const wrap = c?.parentElement;
    if (!c || !wrap) return;
    const root = c.closest<HTMLElement>('[data-shell]') ?? document.body;
    const mq = window.matchMedia?.(MD_QUERY);

    const syncGrid = () => {
      wrap.style.backgroundPosition = `${c.offsetLeft - c.scrollLeft}px ${c.offsetTop - c.scrollTop}px`;
    };

    const measure = () => {
      const next = { ...NONE };
      if (!mq || mq.matches) {
        // Even with no card on a side, the diagram keeps off the window edge.
        next.top = next.left = next.right = next.bottom = GAP;
        const box = wrap.getBoundingClientRect();
        for (const el of root.querySelectorAll<HTMLElement>('[data-chrome]')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const side = el.dataset.chrome;
          if (side === 'top') next.top = Math.max(next.top, r.bottom - box.top + GAP);
          else if (side === 'left') next.left = Math.max(next.left, r.right - box.left + GAP);
          else if (side === 'right') next.right = Math.max(next.right, box.right - r.left + GAP);
          else if (side === 'bottom') next.bottom = Math.max(next.bottom, box.bottom - r.top + GAP);
        }
      }
      next.top = Math.round(next.top);
      next.left = Math.round(next.left);
      next.right = Math.round(next.right);
      next.bottom = Math.round(next.bottom);
      const p = last.current;
      if (next.top !== p.top || next.left !== p.left || next.right !== p.right || next.bottom !== p.bottom) {
        const zero = !next.top && !next.left && !next.right && !next.bottom;
        c.style.top = zero ? '' : `${next.top}px`;
        c.style.left = zero ? '' : `${next.left}px`;
        c.style.right = zero ? '' : `${next.right}px`;
        c.style.bottom = zero ? '' : `${next.bottom}px`;
        last.current = next;
        setInsets(next);
      }
      syncGrid();
    };

    measure();
    // Not every engine has ResizeObserver (old WebViews, tests): the window resize listener and the layout flags still re-measure.
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (ro) {
      root.querySelectorAll('[data-chrome]').forEach((el) => ro.observe(el));
      ro.observe(wrap);
    }
    c.addEventListener('scroll', syncGrid, { passive: true });
    window.addEventListener('resize', measure);
    mq?.addEventListener?.('change', measure);
    return () => {
      ro?.disconnect();
      c.removeEventListener('scroll', syncGrid);
      window.removeEventListener('resize', measure);
      mq?.removeEventListener?.('change', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, ...deps]);

  return insets;
}
