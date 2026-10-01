import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Hover delay before a tooltip appears. Keyboard focus shows it at once. */
export const TOOLTIP_DELAY_MS = 400;
/** Grace period between leaving the control and hiding, so the pointer can travel onto the chip (WCAG 1.4.13: hoverable). */
export const TOOLTIP_GRACE_MS = 100;

/** Hide callback of the tooltip that is showing now, so a new one replaces it at once instead of waiting for the grace timer. */
let current: (() => void) | null = null;

/**
 * Splits a legacy title such as "Undo (Ctrl+Z)" into label and shortcut so existing call sites keep working.
 * Only a trailing parenthesis that looks like a key chord is taken (a "(V)" or "(Ctrl+Shift+G)", not "(it must be empty)").
 */
export function splitTitle(title: string): { label: string; shortcut?: string } {
  const m = /^(.*?)\s*\(((?:(?:Ctrl|Cmd|Alt|Shift|Meta)\+)*[A-Za-z0-9]{1,6}|Del|Esc|Enter|Space)\)$/.exec(title);
  return m && m[1] ? { label: m[1], shortcut: m[2] } : { label: title };
}

/**
 * Tooltip with a label and an optional mono shortcut hint. Appears after 400 ms of hover, or at once on keyboard focus;
 * disappears on leave, blur or Escape (WCAG 1.4.13: dismissable; Escape does not also close a surrounding drawer or dialog
 * because the key is consumed only while the tooltip is visible). While visible the trigger is described by it
 * (`aria-describedby`); the render prop receives that id and the caller puts it on the control.
 *
 * Wraps the control in an inline-flex span so a disabled control (which swallows pointer events) still triggers it.
 * Hoverable (WCAG 1.4.13): leaving the control starts a short grace timer that entering the chip cancels, so the pointer can
 * reach the chip without it vanishing. Touch pointers never open it (a tap is not a hover); tooltip text must not be the only
 * place information lives. It hides on scroll and resize.
 */
export function Tooltip({
  label,
  shortcut,
  disabled,
  className = '',
  side = 'bottom',
  children,
}: {
  label: string;
  shortcut?: string;
  /** Suppress the tooltip, for example while the control's menu is open. */
  disabled?: boolean;
  /** Extra classes for the wrapping span. */
  className?: string;
  /** Placement: below the control (default), or to its right (for a vertical rail). Flips when there is no room. */
  side?: 'bottom' | 'right';
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const host = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  // Focus that follows a pointer press (mouse, pen or touch) is not keyboard focus: no tooltip then (hover handles the mouse).
  // Cleared on mouseup (touch emits its compatibility mousedown, which moves focus, after pointerup), on a mouse leaving, and on keydown or blur.
  const mouseFocus = useRef(false);

  const clear = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const hide = useCallback(() => {
    clear();
    setVisible(false);
    setPos(null);
  }, []);
  const hideAfterGrace = () => {
    clear();
    timer.current = setTimeout(hide, TOOLTIP_GRACE_MS);
  };
  const showAfter = (ms: number) => {
    clear();
    if (ms <= 0) setVisible(true);
    else timer.current = setTimeout(() => setVisible(true), ms);
  };

  useEffect(
    () => () => {
      clear();
      if (current === hide) current = null;
    },
    [hide],
  );
  // Becoming visible dismisses any other visible tooltip (a stale one kept alive by its grace timer).
  useEffect(() => {
    if (!visible) {
      if (current === hide) current = null;
      return;
    }
    if (current && current !== hide) current();
    current = hide;
  }, [visible, hide]);
  useEffect(() => {
    if (disabled) hide();
  }, [disabled, hide]);

  // Escape dismisses. Capture phase, so it runs before a Drawer's bubble-phase listener, which then sees defaultPrevented.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      hide();
      e.preventDefault(); // a Drawer or dialog behind checks defaultPrevented and stays open
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [visible, hide]);

  // A tooltip anchored to a control that scrolled or resized away would point at nothing.
  useEffect(() => {
    if (!visible) return;
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [visible, hide]);

  // Place the chip below the control (or to its right), centred, clamped to the viewport; flip above when there is no room.
  useLayoutEffect(() => {
    if (!visible || !host.current || !chip.current) return;
    const a = host.current.getBoundingClientRect();
    const w = chip.current.offsetWidth;
    const h = chip.current.offsetHeight;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    if (side === 'right') {
      const rightLeft = a.right + 8;
      const left = rightLeft + w > vw - 4 && a.left - 8 - w >= 4 ? a.left - 8 - w : rightLeft;
      const top = Math.min(Math.max(4, a.top + a.height / 2 - h / 2), Math.max(4, vh - h - 4));
      setPos({ left, top });
      return;
    }
    const left = Math.min(Math.max(4, a.left + a.width / 2 - w / 2), Math.max(4, vw - w - 4));
    const below = a.bottom + 6;
    const top = below + h > vh - 4 && a.top - 6 - h >= 4 ? a.top - 6 - h : below;
    setPos({ left, top });
  }, [visible, label, shortcut, side]);

  return (
    <span
      ref={host}
      className={`inline-flex ${className}`}
      onPointerEnter={(e) => {
        if (disabled || e.pointerType === 'touch') return;
        if (visible) clear(); // back from the chip or the gap: keep it
        else showAfter(TOOLTIP_DELAY_MS);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        if (e.pointerType === 'mouse') mouseFocus.current = false;
        if (visible) hideAfterGrace();
        else hide();
      }}
      onPointerDown={(e) => {
        mouseFocus.current = true;
        if (!chip.current?.contains(e.target as Node)) hide();
      }}
      onMouseDown={(e) => {
        mouseFocus.current = true;
        if (!chip.current?.contains(e.target as Node)) hide();
      }}
      onMouseUp={() => {
        mouseFocus.current = false;
      }}
      onKeyDown={() => {
        mouseFocus.current = false;
      }}
      onFocus={() => {
        if (!disabled && !mouseFocus.current) showAfter(0);
      }}
      onBlur={() => {
        mouseFocus.current = false;
        hide();
      }}
    >
      {children(visible ? id : undefined)}
      {visible && (
        <span
          ref={chip}
          id={id}
          role="tooltip"
          onPointerEnter={clear}
          style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
          className="fixed z-[60] flex max-w-72 items-center gap-2 rounded-control bg-text px-2 py-1 text-small text-canvas shadow-float transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none"
        >
          <span>{label}</span>
          {shortcut && <kbd className="font-mono text-micro font-medium opacity-80">{shortcut}</kbd>}
        </span>
      )}
    </span>
  );
}
