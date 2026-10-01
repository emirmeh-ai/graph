import { useEffect, useRef, useState, type ReactNode } from 'react';

/** The md breakpoint of the layout (Tailwind md): from here up the drawers are static columns. Keep in sync with the md: classes in App. */
export const MD_QUERY = '(min-width: 768px)';

const FOCUSABLE =
  'a[href], button, input:not([type=hidden]), select, textarea, summary, [contenteditable]:not([contenteditable=false]), [tabindex]';

/** Tabbable: natively focusable or tabindex >= 0, enabled, and actually rendered (not display:none, hidden or visibility:hidden). */
function tabbable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if (el.matches(':disabled')) return false;
    const ti = el.getAttribute('tabindex');
    if (ti !== null && Number(ti) < 0) return false;
    if (el.getClientRects().length === 0) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}

/** True below the md breakpoint, where a drawer is a modal overlay. Without matchMedia (very old engines, tests) the overlay case is assumed. */
export function useBelowMd(): boolean {
  const [below, setBelow] = useState(() => !window.matchMedia?.(MD_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(MD_QUERY);
    if (!mq) return;
    const on = () => setBelow(!mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return below;
}

/**
 * A side panel that is an overlay drawer below the md breakpoint and a static column from md up. While the drawer is open
 * (the state only changes through its toggle button, which is hidden from md up) it:
 *  - closes on Escape (unless the key belongs to a field, menu or dialog) and on a click on the scrim,
 *  - moves focus into the drawer on open and back to the element that opened it on close,
 *  - keeps Tab inside the drawer while it is an overlay (below md), also when focus has strayed outside it. From md up it is a
 *    static column and Tab flows on.
 * Below md, while open, the panel is a modal dialog (role=dialog, aria-modal, named by `label`) with a visible 44px Close button;
 * from md up it is a complementary landmark with the same name.
 */
export function Drawer({
  id,
  side,
  open,
  onClose,
  label,
  className,
  zone,
  children,
}: {
  id: string;
  side: 'left' | 'right';
  open: boolean;
  onClose: () => void;
  /** Accessible name of the panel when it is a dialog (below md). */
  label: string;
  className: string;
  /** Marks the panel as a floating card on that side (data-chrome) so the shell can measure the free canvas area. */
  zone?: 'top' | 'left' | 'right' | 'bottom';
  children: ReactNode;
}) {
  const below = useBelowMd();
  const modal = open && below;
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open && !wasOpen.current) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // Into the content, not onto the Close button (which stays first in the Tab order for Shift+Tab).
      ((panel.current && tabbable(panel.current).find((el) => !el.hasAttribute('data-drawer-close'))) ?? panel.current)?.focus();
    } else if (!open && wasOpen.current) {
      const back = opener.current;
      opener.current = null;
      // Only pull focus back if it would otherwise be lost: inside the closing drawer or on the page body.
      const a = document.activeElement;
      if (back?.isConnected && (!a || a === document.body || panel.current?.contains(a))) back.focus();
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target;
      // Escape in a field reverts that field, in a menu closes the menu, in a dialog closes the dialog.
      // The drawer's own panel is a dialog below md, so only another dialog counts.
      if (t instanceof Element) {
        const owner = t.closest('[role=menu],[role=dialog]');
        if ((owner && owner !== panel.current) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      }
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Tab trap while a modal overlay. On the document, so it also catches focus that has strayed outside the panel.
  useEffect(() => {
    if (!modal) return;
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || !panel.current) return;
      const t = e.target;
      // A menu or another dialog (for example the import dialog) has its own Tab handling.
      if (t instanceof Element) {
        const owner = t.closest('[role=menu],[role=dialog]');
        if (owner && owner !== panel.current) return;
      }
      const list = tabbable(panel.current);
      const first = list[0];
      const last = list[list.length - 1];
      if (!first || !last) {
        e.preventDefault();
        panel.current.focus();
        return;
      }
      const a = document.activeElement;
      const inside = !!a && panel.current.contains(a);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (a === first || a === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && a === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onTab);
    return () => document.removeEventListener('keydown', onTab);
  }, [modal]);

  return (
    <>
      {open && <div data-testid={`${id}-scrim`} aria-hidden className="absolute inset-0 z-20 bg-black/40 md:hidden" onClick={onClose} />}
      <div
        ref={panel}
        id={id}
        tabIndex={-1}
        data-side={side}
        data-chrome={zone}
        role={modal ? 'dialog' : 'complementary'}
        aria-modal={modal ? true : undefined}
        aria-label={label}
        className={className}
      >
        {modal && (
          <button
            type="button"
            data-drawer-close=""
            onClick={onClose}
            className="flex min-h-11 shrink-0 items-center justify-center gap-1 self-end rounded-control px-4 text-body font-medium text-text hover:bg-panel"
          >
            Close
            <span className="sr-only"> {label}</span>
          </button>
        )}
        {children}
      </div>
    </>
  );
}
