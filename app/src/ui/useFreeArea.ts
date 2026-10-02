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
 * True when the inspector column reaches down into the bottom cards' vertical range (so the cards must stop short of it).
 * `stackTop` is the top of the highest bottom card, Infinity when there is none; a hidden inspector has no box.
 */
export function inspectorMeetsStack(inspector: { width: number; height: number; bottom: number }, stackTop: number, margin: number): boolean {
  return inspector.width > 0 && inspector.height > 0 && inspector.bottom + margin > stackTop;
}

/**
 * Finds the area of the canvas that no floating card covers. Every card carries data-chrome="top|left|right|bottom"; each side's
 * inset is how far the cards on that side reach into the canvas element. The canvas element itself stays full-bleed (it is never
 * resized or padded): click-to-deselect, rubber band, icon drops and wheel scrolling must work in the bands beside the cards, and
 * maxGraph's mouse mapping assumes the container's content box starts at its border box. The insets are returned; App hands them
 * to the engine so it can aim Fit and insert-at-centre at the free area,.
 * Below md nothing floats, so the insets are zero.
 *
 * `deps` are the layout flags (which cards are open); the insets are re-measured when they change, on resize, and when a card resizes.
 */
export function useFreeArea(canvas: RefObject<HTMLElement | null>, deps: ReadonlyArray<unknown>): Insets {
  const [insets, setInsets] = useState<Insets>(NONE);
  // A ref, not an effect-local: the effect re-runs when `deps` change and must still know the last applied insets.
  const last = useRef<Insets | null>(null);

  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const root = c.closest<HTMLElement>('[data-shell]') ?? document.body;
    const mq = window.matchMedia?.(MD_QUERY);

    const measure = () => {
      const next = { ...NONE };
      if (!mq || mq.matches) {
        // Even with no card on a side, the diagram keeps off the window edge.
        next.top = next.left = next.right = next.bottom = GAP;
        // Measure against the client box (inside borders and scrollbars), the same area zoomFit uses (clientWidth/Height),
        // so a classic scrollbar does not overstate the free area on the right or bottom. Zero client sizes (jsdom) fall back to the border box.
        const bb = c.getBoundingClientRect();
        const cw = c.clientWidth || bb.width;
        const ch = c.clientHeight || bb.height;
        const box = { top: bb.top + c.clientTop, left: bb.left + c.clientLeft, right: bb.left + c.clientLeft + cw, bottom: bb.top + c.clientTop + ch };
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
      if (!p || next.top !== p.top || next.left !== p.left || next.right !== p.right || next.bottom !== p.bottom) {
        last.current = next;
        setInsets(next);
      }
    };

    measure();
    // Not every engine has ResizeObserver (old WebViews, tests): the window resize listener and the layout flags still re-measure.
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (ro) {
      root.querySelectorAll('[data-chrome]').forEach((el) => ro.observe(el));
      ro.observe(c);
    }
    window.addEventListener('resize', measure);
    mq?.addEventListener?.('change', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      mq?.removeEventListener?.('change', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, ...deps]);

  return insets;
}
