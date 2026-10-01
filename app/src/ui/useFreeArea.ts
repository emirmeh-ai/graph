import { useLayoutEffect, useState, type RefObject } from 'react';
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
 * inset is how far the cards on that side reach into the canvas. The canvas applies the insets as CSS padding, which maxGraph's
 * Fit reads (getBorderSizes), so Fit and zoom-to-diagram aim at the free area. Below md nothing floats, so the insets are zero.
 *
 * `deps` are the layout flags (which cards are open); the insets are re-measured when they change, on resize, and when a card
 * resizes. When an inset changes, the scroll position moves by the same amount so the diagram does not jump on screen.
 */
export function useFreeArea(canvas: RefObject<HTMLElement | null>, deps: ReadonlyArray<unknown>): Insets {
  const [insets, setInsets] = useState<Insets>(NONE);

  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const root = c.closest<HTMLElement>('[data-shell]') ?? document.body;
    const mq = window.matchMedia?.(MD_QUERY);
    let last = NONE;

    const measure = () => {
      const next = { ...NONE };
      if (!mq || mq.matches) {
        // Even with no card on a side, Fit keeps the diagram off the window edge.
        next.top = next.left = next.right = next.bottom = GAP;
        const box = c.getBoundingClientRect();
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
      if (next.top === last.top && next.left === last.left && next.right === last.right && next.bottom === last.bottom) return;
      // Keep the diagram where it is on screen: the padding shifts the content origin by the change.
      c.style.padding = `${next.top}px ${next.right}px ${next.bottom}px ${next.left}px`;
      c.scrollLeft += next.left - last.left;
      c.scrollTop += next.top - last.top;
      last = next;
      setInsets(next);
    };

    measure();
    const ro = new ResizeObserver(measure);
    root.querySelectorAll('[data-chrome]').forEach((el) => ro.observe(el));
    ro.observe(c);
    window.addEventListener('resize', measure);
    mq?.addEventListener?.('change', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      mq?.removeEventListener?.('change', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, ...deps]);

  return insets;
}
