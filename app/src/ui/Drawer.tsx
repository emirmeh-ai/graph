import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * A side panel that is an overlay drawer below the md breakpoint and a static column from md up. While the drawer is open
 * (the state only changes through its toggle button, which is hidden from md up) it:
 *  - closes on Escape (unless the key belongs to a field, menu or dialog) and on a click on the scrim,
 *  - moves focus into the drawer on open and back to the element that opened it on close,
 *  - keeps Tab inside the drawer while it is an overlay (below md). From md up it is a static column and Tab flows on.
 */
export function Drawer({
  id,
  side,
  open,
  onClose,
  className,
  children,
}: {
  id: string;
  side: 'left' | 'right';
  open: boolean;
  onClose: () => void;
  className: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open && !wasOpen.current) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      (panel.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.current)?.focus();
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
      if (t instanceof Element && (t.closest('[role=menu],[role=dialog]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const trapTab = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !open || window.matchMedia?.('(min-width: 768px)').matches) return;
    const list = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const first = list[0];
    const last = list[list.length - 1];
    if (!first || !last) {
      e.preventDefault();
      return;
    }
    const a = document.activeElement;
    if (e.shiftKey && (a === first || a === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && a === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      {open && <div data-testid={`${id}-scrim`} aria-hidden className="absolute inset-0 z-20 bg-black/40 md:hidden" onMouseDown={onClose} />}
      <div ref={panel} id={id} tabIndex={-1} data-side={side} className={className} onKeyDown={trapTab}>
        {children}
      </div>
    </>
  );
}
