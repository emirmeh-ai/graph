import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Button } from './controls';

export interface MenuItem {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * Menu button (WAI-ARIA menu-button pattern): the button has aria-haspopup="menu" and aria-expanded; the popup is a role=menu
 * of role=menuitem entries with roving focus. Arrow keys, Home/End and first-letter typing move; Enter or Space picks;
 * Escape closes and returns focus to the button; Tab or a click outside closes. The popup is position:fixed so a scrolling
 * toolbar does not clip it. Callers announce what a pick did through the notice region.
 */
export function MenuButton({
  label,
  children,
  items,
  onSelect,
  disabled,
  disabledReason,
  title,
}: {
  /** Accessible name of the button. */
  label: string;
  /** Visible text of the button. */
  children: string;
  items: MenuItem[];
  onSelect: (value: string) => void;
  disabled?: boolean;
  /** Why the button is disabled; read by screen readers through aria-describedby, not only the tooltip. */
  disabledReason?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<'first' | 'last'>('first');
  const menuId = useId();
  const reasonId = useId();

  const entries = () => Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([aria-disabled=true])') ?? []);

  const show = (at: 'first' | 'last') => {
    const r = button.current?.getBoundingClientRect();
    if (r) setPos({ left: r.left, top: r.bottom + 2 });
    pendingFocus.current = at;
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  // Move focus into the menu once it is rendered.
  useEffect(() => {
    if (!open) return;
    const list = entries();
    (pendingFocus.current === 'last' ? list[list.length - 1] : list[0])?.focus();
  }, [open]);

  // Click outside closes without stealing focus from where the user clicked.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  // A button that becomes disabled while open must not leave a menu behind.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const pick = (value: string) => {
    close(true); // focus first, so a dialog opened by the pick remembers this button as its opener
    onSelect(value);
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = entries();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // do not also close a surrounding drawer or dialog
      close(true);
    } else if (e.key === 'Tab') close(false);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const n = list.findIndex((el, k) => k > i && el.textContent?.trim().toLowerCase().startsWith(ch));
      const m = n >= 0 ? n : list.findIndex((el) => el.textContent?.trim().toLowerCase().startsWith(ch));
      if (m >= 0) list[m]!.focus();
    }
  };

  return (
    <>
      <Button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        aria-describedby={disabled && disabledReason ? reasonId : undefined}
        title={disabled && disabledReason ? disabledReason : title}
        disabled={disabled}
        className="border border-slate-300 dark:border-slate-600"
        onClick={() => (open ? close(false) : show('first'))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            show('first');
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            show('last');
          }
        }}
      >
        {children}
        <span aria-hidden className="ml-1 text-xs">
          ▾
        </span>
      </Button>
      {disabled && disabledReason && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          style={pos}
          onKeyDown={onMenuKey}
          className="fixed z-50 flex min-w-40 flex-col rounded border border-slate-300 bg-white py-1 text-sm shadow-lg dark:border-slate-600 dark:bg-slate-800"
        >
          {items.map((it) => (
            <button
              key={it.value}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={it.disabled || undefined}
              onClick={() => !it.disabled && pick(it.value)}
              className="min-h-6 whitespace-nowrap px-3 py-1 text-left hover:bg-slate-200 focus:bg-slate-200 aria-disabled:opacity-40 dark:hover:bg-slate-700 dark:focus:bg-slate-700"
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
