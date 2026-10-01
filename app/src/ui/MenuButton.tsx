import { useEffect, useId, useRef, useState, type CSSProperties, type Ref } from 'react';
import { Button } from './controls';
import { Icon } from './Icon';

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
  const reasonId = useId();

  const entries = () => Array.from(menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])') ?? []);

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
        variant="outline"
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
        <Icon name="chevron-down" size={12} />
      </Button>
      {disabled && disabledReason && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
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
      className={`${className} flex min-w-44 flex-col rounded-field border border-border bg-raised p-1 text-body text-text shadow-float`}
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
            onClick={() => !it.disabled && onPick(it.value)}
            className="flex h-7 w-full items-center gap-2 whitespace-nowrap rounded-control px-2 text-left not-aria-disabled:hover:bg-accent-soft not-aria-disabled:hover:text-accent-text focus:bg-accent-soft focus:text-accent-text aria-disabled:cursor-not-allowed aria-disabled:opacity-40 pointer-coarse:h-11"
          >
            {anyChecks && (
              <span aria-hidden className="inline-flex w-3.5 justify-center">
                {it.checked && <Icon name="check" size={14} />}
              </span>
            )}
            <span className="flex-1">{it.label}</span>
            {it.shortcut && <kbd className="ml-6 font-mono text-micro text-text-muted">{it.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
