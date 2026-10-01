import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Button, ariaChord, type ButtonVariant } from './controls';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  value: string;
  label: string;
  disabled?: boolean;
  /** Shortcut hint in the mono right-hand column. Display only: the app's key handler owns the binding. */
  shortcut?: string;
  /** Makes the item a checkable one (role menuitemcheckbox); true draws the check mark. */
  checked?: boolean;
}

/** A 9px separator row between groups of items. Not focusable. */
export interface MenuSeparator {
  separator: true;
}

export type MenuEntry = MenuItem | MenuSeparator;

/**
 * Menu button (WAI-ARIA menu-button pattern): the button has aria-haspopup="menu" and aria-expanded; the popup is a role=menu
 * of role=menuitem (or menuitemcheckbox) entries with roving focus, 28px rows, an optional mono shortcut column, 9px separator
 * rows and no submenus. Arrow keys, Home/End and first-letter typing move; Enter or Space picks;
 * Escape closes and returns focus to the button; Tab closes, returns focus to the button and then moves on from it; a click outside,
 * a resize or a scroll closes. The popup is clamped to the viewport and opens above the button when there is no room below. It is position:fixed so a scrolling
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
  variant = 'outline',
  icon,
  className,
}: {
  /** Accessible name of the button. */
  label: string;
  /** Visible content of the button (text, or text in a span that hides at some widths). */
  children?: ReactNode;
  /** Button look; the shell uses primary for Export and ghost inside floating cards. */
  variant?: ButtonVariant;
  /** Leading icon. */
  icon?: IconName;
  className?: string;
  items: ReadonlyArray<MenuEntry>;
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
  // True right after a pick or Tab returned focus to the trigger: that focus must not pop the tooltip. Cleared on blur or a key.
  const [quiet, setQuiet] = useState(false);

  // Disabled items stay in the roving set: focusable (so a screen reader user can find them and read why they are off), never activated.
  const entries = () => Array.from(menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? []);

  const show = (at: 'first' | 'last') => {
    const r = button.current?.getBoundingClientRect();
    if (r) setPos({ left: r.left, top: r.bottom + 2 });
    pendingFocus.current = at;
    setOpen(true);
  };
  const close = (refocus: boolean, silent = false) => {
    if (silent) setQuiet(true);
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  /** Closing without a keyboard or pick path (click outside, resize, scroll, disabled): refocus only if focus was inside the menu and would be lost. */
  const dismiss = () => {
    const keep = !!menu.current?.contains(document.activeElement);
    close(keep, keep);
  };

  // Keep the popup inside the viewport: shift left if it overflows, flip above the button if there is no room below.
  useLayoutEffect(() => {
    const r = button.current?.getBoundingClientRect();
    const m = menu.current;
    if (!open || !r || !m) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const left = Math.min(Math.max(4, r.left), Math.max(4, vw - w - 4));
    const below = r.bottom + 2;
    const top = below + h > vh - 4 && r.top - 2 - h >= 4 ? r.top - 2 - h : below;
    setPos({ left, top, maxHeight: Math.max(0, vh - 8), overflowY: 'auto' });
  }, [open]);

  // Move focus into the menu once it is rendered.
  useEffect(() => {
    if (!open) return;
    const list = entries();
    // Opening lands on the first (or last) item that can be used; when everything is disabled, on the first item.
    const usable = list.filter((el) => el.getAttribute('aria-disabled') !== 'true');
    const pool = usable.length ? usable : list;
    (pendingFocus.current === 'last' ? pool[pool.length - 1] : pool[0])?.focus();
  }, [open]);

  // Click outside closes without stealing focus from where the user clicked.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) dismiss();
    };
    const moved = (e: Event) => {
      if (e.type === 'scroll' && menu.current?.contains(e.target as Node)) return; // the menu's own overflow scroll
      dismiss();
    };
    document.addEventListener('mousedown', away);
    window.addEventListener('resize', moved);
    window.addEventListener('scroll', moved, true);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('resize', moved);
      window.removeEventListener('scroll', moved, true);
    };
  }, [open]);

  // A button that becomes disabled while open must not leave a menu behind.
  useEffect(() => {
    if (disabled && menu.current) dismiss();
  }, [disabled]);

  const pick = (value: string) => {
    close(true, true); // focus first, so a dialog opened by the pick remembers this button as its opener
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
    } else if (e.key === 'Tab') close(true, true); // focus to the trigger; the default Tab then moves on from it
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
        disabledReason={disabledReason}
        suppressTooltip={quiet}
        onBlur={() => setQuiet(false)}
        title={disabled && disabledReason ? disabledReason : title}
        disabled={disabled}
        variant={variant}
        className={className}
        onClick={() => (open ? close(false) : show('first'))}
        onKeyDown={(e) => {
          setQuiet(false);
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            show('first');
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            show('last');
          }
        }}
      >
        {icon && <Icon name={icon} />}
        {children}
        <Icon name="chevron-down" size={12} />
      </Button>
      {open && <MenuList ref={menu} id={menuId} label={label} items={items} style={pos} onKeyDown={onMenuKey} onPick={pick} className="fixed z-50" />}
    </>
  );
}

/** The popup: 28px rows, optional check column, mono shortcut column, 9px separator rows. Exported so the visual sheet can show it statically. */
export function MenuList({
  items,
  label,
  id,
  style,
  className = '',
  onKeyDown,
  onPick,
  ref,
}: {
  items: ReadonlyArray<MenuEntry>;
  label: string;
  id?: string;
  style?: CSSProperties;
  className?: string;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onPick: (value: string) => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const anyChecks = items.some((o) => 'value' in o && o.checked !== undefined);
  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label={label}
      style={style}
      onKeyDown={onKeyDown}
      className={`${className} flex min-w-44 max-w-[calc(100vw-8px)] flex-col rounded-field border border-border bg-raised p-1 text-body text-text shadow-float`}
    >
      {items.map((it, n) =>
        'separator' in it ? (
          <div key={`sep-${n}`} role="separator" className="flex h-[9px] items-center">
            <div className="h-px w-full bg-border" />
          </div>
        ) : (
          <button
            key={it.value}
            type="button"
            role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={it.checked === undefined ? undefined : it.checked}
            tabIndex={-1}
            aria-disabled={it.disabled || undefined}
            aria-keyshortcuts={it.shortcut ? ariaChord(it.shortcut) : undefined}
            onClick={() => !it.disabled && onPick(it.value)}
            // Only the content of a disabled item is dimmed (group-aria-disabled), never the row: the focus ring and fill stay at full strength.
            className="group flex min-h-7 w-full items-center gap-2 rounded-control px-2 py-0.5 text-left not-aria-disabled:hover:bg-accent-soft not-aria-disabled:hover:text-accent-text focus:bg-accent-soft focus:text-accent-text aria-disabled:cursor-not-allowed pointer-coarse:min-h-11"
          >
            {anyChecks && (
              <span aria-hidden className="inline-flex w-3.5 shrink-0 justify-center group-aria-disabled:opacity-40">
                {it.checked && <Icon name="check" size={14} />}
              </span>
            )}
            <span className="min-w-0 flex-1 group-aria-disabled:opacity-40">{it.label}</span>
            {it.shortcut && <kbd aria-hidden className="ml-6 shrink-0 font-mono text-micro text-text-muted group-aria-disabled:opacity-40">{it.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
