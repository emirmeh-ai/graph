import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon, isIconName, type IconName } from './Icon';
import { shouldCommit } from './properties';
import { composing } from './scheduleKeys';
import { Tooltip, splitTitle } from './Tooltip';

/**
 * One size scale for every control: at least 28 high and 24 wide CSS px (WCAG 2.5.8), 44 x 44 on touch (coarse pointer).
 * Colors come only from the semantic tokens in index.css. `accent` is a fill (with accent-fg text); an accent outline or
 * indicator uses accent-text. Input boundaries use border-strong (3:1).
 */
const TARGET = 'min-h-7 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11';
const FIELD = `${TARGET} rounded-field border border-border-strong bg-panel px-2 py-0.5 text-body text-text placeholder:text-text-muted disabled:opacity-50 disabled:cursor-not-allowed`;

/**
 * Variant looks. Hover and active apply only to enabled buttons (enabled:). `pressed` is the toggle-on look (active prop):
 * accent-soft fill carries accent-text AND an inset accent outline, so selection is never a fill difference alone.
 */
// Danger tints are limited to /10 and /15: text-danger on /20 fails 4.5:1 in light on canvas and panel and in dark on raised
// (docs/decisions/2026-10-01-ui-tokens-contrast.md).
const VARIANTS = {
  ghost: {
    rest: 'text-text enabled:hover:bg-panel enabled:active:bg-border',
    pressed: 'bg-accent-soft text-accent-text ring-1 ring-inset ring-accent-text enabled:hover:bg-accent-soft',
  },
  outline: {
    rest: 'border border-border-strong text-text enabled:hover:bg-panel enabled:active:bg-border',
    pressed: 'border border-accent-text bg-accent-soft text-accent-text ring-1 ring-inset ring-accent-text enabled:hover:bg-accent-soft',
  },
  primary: {
    rest: 'bg-accent text-accent-fg enabled:hover:brightness-110 enabled:active:brightness-90',
    pressed: 'bg-accent text-accent-fg ring-2 ring-inset ring-accent-fg enabled:hover:brightness-110',
  },
  danger: {
    rest: 'text-danger enabled:hover:bg-danger/10 enabled:active:bg-danger/15',
    pressed: 'bg-danger/15 text-danger ring-1 ring-inset ring-danger',
  },
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Toggle state: sets aria-pressed and the pressed look. */
  active?: boolean;
  /** Busy: shows a spinner, sets aria-busy, ignores clicks, keeps keyboard focus (unlike disabled). */
  loading?: boolean;
  /** Shortcut hint shown in the tooltip. A trailing "(Ctrl+Z)" in `title` is taken as the hint when this is not given. */
  shortcut?: string;
  /** Class for the inline-flex span that wraps every button (it hosts the tooltip), for example to make it fill a row. */
  wrapperClassName?: string;
  /** Why the button is disabled; read by screen readers (sr-only text through aria-describedby), not only by the tooltip. */
  disabledReason?: string;
  /** Hold the tooltip back, for example right after a menu pick returned focus to the trigger. */
  suppressTooltip?: boolean;
  /** Where the tooltip goes relative to the button; the left rail uses 'right' so it does not cover the next button. */
  tooltipSide?: 'bottom' | 'right';
}

/** Display chord ("Ctrl+Z", "Del") to the ARIA aria-keyshortcuts vocabulary ("Control+Z", "Delete"). */
export function ariaChord(s: string): string {
  const map: Record<string, string> = { Ctrl: 'Control', Cmd: 'Meta', Del: 'Delete', Esc: 'Escape' };
  return s
    .split('+')
    .map((k) => map[k] ?? k)
    .join('+');
}

export function Button({
  variant = 'ghost',
  active,
  loading,
  shortcut,
  wrapperClassName = '',
  disabledReason,
  suppressTooltip,
  tooltipSide,
  title,
  className = '',
  type = 'button',
  children,
  onClick,
  ...rest
}: ButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  const look = VARIANTS[variant];
  const reasonId = useId();
  const tip = title ? splitTitle(title) : undefined;
  const tipShortcut = tip ? (shortcut ?? tip.shortcut) : shortcut;
  const showReason = !!rest.disabled && !!disabledReason;
  // A tooltip that only repeats the accessible name adds nothing to a screen reader: no description link then.
  const redundant = !!tip && tip.label === rest['aria-label'] && !tipShortcut;
  const ownDescribedBy = rest['aria-describedby'];
  const button = (describedBy?: string) => (
    <>
      <button
        type={type}
        aria-pressed={active}
        aria-keyshortcuts={tipShortcut ? ariaChord(tipShortcut) : undefined}
        {...rest}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        aria-describedby={[ownDescribedBy, showReason ? reasonId : undefined, redundant ? undefined : describedBy].filter(Boolean).join(' ') || undefined}
        onClick={loading ? undefined : onClick}
        className={`${TARGET} inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-2 py-1 text-body font-medium transition-colors duration-150 motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-40 ${
          active ? look.pressed : look.rest
        } ${loading ? 'cursor-progress' : ''} ${className}`}
      >
        {loading && <Icon name="loader" className="animate-spin motion-reduce:animate-none" />}
        {children}
      </button>
      {showReason && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </>
  );
  // Always the same wrapper, so a title that appears or disappears never remounts the button (focus and state survive).
  // The tooltip is suppressed while the button's popup (a menu) is open so it never covers it. Panel toggles also carry
  // aria-expanded but open no popup over themselves, so only a button with aria-haspopup counts.
  const expanded = !!rest['aria-haspopup'] && rest['aria-haspopup'] !== 'false' && (rest['aria-expanded'] === true || rest['aria-expanded'] === 'true');
  return (
    <Tooltip label={tip?.label ?? ''} shortcut={tipShortcut} disabled={!tip || expanded || !!suppressTooltip} className={wrapperClassName} side={tooltipSide}>
      {button}
    </Tooltip>
  );
}

/**
 * A button that shows only an icon. The accessible name is required and doubles as the tooltip unless `title` is given.
 * `icon` is an IconName (see Icon.tsx) or any node.
 */
export function IconButton({
  label,
  icon,
  title,
  className = '',
  ...rest
}: Omit<ButtonProps, 'children' | 'aria-label'> & { label: string; icon: IconName | ReactNode }) {
  return (
    <Button aria-label={label} title={title ?? label} className={`px-1 ${className}`} {...rest}>
      {isIconName(icon) ? (
        <Icon name={icon} />
      ) : (
        <span aria-hidden className="inline-flex h-4 w-4 items-center justify-center">
          {icon}
        </span>
      )}
    </Button>
  );
}

export function Select({ className = '', ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`${FIELD} ${className}`} />;
}

export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={`${FIELD} ${className}`} />;
}

export interface ComboboxOption {
  /** What is committed (and shown in the field) when the option is picked. */
  value: string;
  /** What the row shows; defaults to `value`. */
  label?: string;
  /** Extra strings the typed text is matched against by prefix (for example the parsed bits per second). */
  keywords?: string[];
}

export interface ComboboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'onKeyDown' | 'role' | 'list'> {
  /** The stored value. The draft resets to it whenever it changes. */
  value: string;
  options: ComboboxOption[];
  /** Called with the typed text on Enter, Tab or blur (only when it differs from `value`, see shouldCommit), and with the value of a picked option. */
  onCommit: (text: string) => void;
  /** Visible text under the field, tied to the input by aria-describedby. It sits in a persistent polite live region, so a hint that appears after a commit is announced. */
  hint?: ReactNode;
  /** Class of the hint text; a dense host (a table cell) passes 'sr-only' so the hint never grows its row (pair it with a title). */
  hintClassName?: string;
  /** Canonical form of a typed text. A commit whose canonical form equals the stored value writes nothing, and the draft shows the canonical form afterwards. */
  normalize?: (text: string) => string;
  /** Extra ids for aria-describedby. */
  describedBy?: string;
  /** Option filter while the user has typed. Default: prefix match (case-insensitive) on label, value and keywords. */
  filter?: (option: ComboboxOption, typed: string) => boolean;
  /** Render the list in a fixed-position portal (for a scroll container): it flips above when low on room and closes on scroll and resize. */
  portal?: boolean;
  /** False: ArrowUp/ArrowDown on a closed list are not taken (they reach `onKeyDown`), and the list opens with Alt+ArrowDown, a click or typing. Default true. */
  openOnArrow?: boolean;
  /** Reports the popup opening and closing, so a host (the schedule cell) can leave ArrowUp/ArrowDown/Enter to the list while it is open. */
  onOpenChange?: (open: boolean) => void;
  /**
   * Keys the combobox did not consume. ArrowUp/ArrowDown/Enter/Home/End while the list is open, and the Escape that closed it,
   * are consumed (preventDefault and stopPropagation). Enter on a closed list commits first and is then passed on. Composing (IME) keys are never touched.
   */
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
  /** Called after the second Escape reverted the draft. Without it the field blurs, like the panel's text fields. */
  onCancel?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

const defaultFilter = (o: ComboboxOption, typed: string) => {
  const t = typed.trim().toLowerCase();
  if (!t) return true;
  return [o.label ?? o.value, o.value, ...(o.keywords ?? [])].some((s) => s.toLowerCase().startsWith(t));
};

const LIST_MAX = 240;

/**
 * ARIA 1.2 editable combobox with list autocomplete: free text is always allowed, presets are offered in a listbox.
 * The text commits like the panel's text fields (Enter, Tab or blur). The first Escape closes the list, the second reverts the draft.
 */
export function Combobox({
  value,
  options,
  onCommit,
  hint,
  hintClassName = 'mt-0.5 text-small text-text-muted',
  normalize,
  describedBy,
  filter = defaultFilter,
  portal = false,
  openOnArrow = true,
  onOpenChange,
  onKeyDown,
  onCancel,
  inputRef,
  className = '',
  id: idProp,
  disabled,
  onBlur,
  onFocus,
  ...rest
}: ComboboxProps) {
  const auto = useId();
  const id = idProp ?? auto;
  const listId = `${id}-list`;
  const hintId = `${id}-hint`;
  const [draft, setDraft] = useState(value);
  const [typed, setTyped] = useState(false);
  const [open, setOpenState] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const [status, setStatus] = useState('');
  const cancelled = useRef(false);
  const committed = useRef<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setDraft(value);
    committed.current = null;
  }, [value]);

  const shown = useMemo(() => (typed ? options.filter((o) => filter(o, draft)) : options), [options, typed, draft, filter]);
  const isOpen = open && shown.length > 0 && !disabled;

  // Suggestion count for screen readers: debounced, cleared as soon as the list closes. Opening by click, arrow or typing
  // announces it; focusing the field does not open the list, so nothing is announced on first focus.
  const wantsList = open && !disabled;
  useEffect(() => {
    if (!wantsList) {
      setStatus('');
      return;
    }
    const n = shown.length;
    const t = setTimeout(() => setStatus(n === 0 ? 'No suggestions' : `${n} ${n === 1 ? 'suggestion' : 'suggestions'}`), 300);
    return () => clearTimeout(t);
  }, [wantsList, shown.length]);

  const lastOpen = useRef(false);
  const openCb = useRef(onOpenChange);
  openCb.current = onOpenChange;
  useEffect(() => {
    if (lastOpen.current !== isOpen) {
      lastOpen.current = isOpen;
      openCb.current?.(isOpen);
    }
  });
  useEffect(
    () => () => {
      if (lastOpen.current) openCb.current?.(false);
    },
    [],
  );

  const setOpen = (o: boolean) => {
    setOpenState(o);
    if (!o) setActive(-1);
  };

  // Fixed-position placement: below the input, or above when there is not room; recomputed when the list opens or narrows.
  useLayoutEffect(() => {
    if (!portal || !isOpen || !input.current) return;
    const r = input.current.getBoundingClientRect();
    const h = Math.min(LIST_MAX, list.current?.scrollHeight ?? LIST_MAX);
    const below = window.innerHeight - r.bottom;
    setPos(
      below < h + 4 && r.top > below
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 2 }
        : { left: r.left, width: r.width, top: r.bottom + 2 },
    );
  }, [portal, isOpen, shown.length]);

  useEffect(() => {
    if (!portal || !isOpen) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && list.current?.contains(e.target)) return; // scrolling the list itself
      setOpen(false);
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [portal, isOpen]);

  // Keep the active row in view.
  useEffect(() => {
    if (isOpen && active >= 0) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, active, id]);

  const commit = (text: string) => {
    if (committed.current === text) return;
    const canonical = normalize ? normalize(text) : text;
    if (canonical === value) {
      setDraft(value); // "10g" for a stored "10 Gbps": no write, no undo step, and the field shows the stored form
      return;
    }
    if (shouldCommit(text, value, false)) {
      committed.current = text;
      setDraft(canonical);
      onCommit(text);
    }
  };
  const pick = (i: number) => {
    const o = shown[i];
    if (!o) return;
    setDraft(o.value);
    setTyped(false);
    setOpen(false);
    commit(o.value);
  };

  const handleKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (composing({ isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return; // the IME owns the keys
    const n = shown.length;
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const down = e.key === 'ArrowDown';
        if (!isOpen) {
          if (!openOnArrow && !(down && e.altKey)) break;
          if (n === 0) break;
          take();
          setOpen(true);
          const sel = shown.findIndex((o) => o.value === value);
          setActive(sel >= 0 ? sel : down ? 0 : n - 1);
          return;
        }
        take();
        setActive((a) => (a < 0 ? (down ? 0 : n - 1) : (a + (down ? 1 : -1) + n) % n));
        return;
      }
      case 'Home':
      case 'End':
        if (isOpen) {
          take();
          setActive(e.key === 'Home' ? 0 : n - 1);
          return;
        }
        break;
      case 'Enter':
        if (isOpen && active >= 0) {
          take();
          pick(active);
          return;
        }
        if (isOpen) setOpen(false);
        commit(draft);
        break; // passed on: a host may move to the next row
      case 'Escape':
        if (!isOpen && draft === value) break; // nothing to close or revert: Escape belongs to the host
        take();
        if (isOpen) {
          setOpen(false);
          return;
        }
        cancelled.current = true;
        setDraft(value);
        setTyped(false);
        if (onCancel) onCancel();
        else e.currentTarget.blur();
        return;
      case 'Tab':
        setOpen(false); // the blur that follows commits
        break;
    }
    onKeyDown?.(e);
  };

  const listbox = isOpen && (
    <ul
      ref={list}
      id={listId}
      role="listbox"
      aria-label={rest['aria-label']}
      aria-labelledby={rest['aria-label'] ? undefined : (rest['aria-labelledby'] ?? id)}
      onMouseDown={(e) => e.preventDefault()} // keep focus in the input: a click on a row must not blur and commit the draft
      style={
        portal
          ? { position: 'fixed', left: pos?.left, width: pos?.width, top: pos?.top, bottom: pos?.bottom, maxHeight: LIST_MAX, visibility: pos ? 'visible' : 'hidden' }
          : { maxHeight: LIST_MAX }
      }
      className={`z-50 overflow-auto rounded-field border border-border-strong bg-raised py-1 text-body text-text shadow-lg ${portal ? '' : 'absolute inset-x-0 top-full mt-0.5'}`}
    >
      {shown.map((o, i) => {
        const selected = o.value === value;
        return (
          <li
            key={o.value}
            id={`${id}-opt-${i}`}
            role="option"
            aria-selected={selected}
            onClick={() => pick(i)}
            onMouseMove={() => active !== i && setActive(i)}
            className={`flex min-h-7 cursor-pointer items-center px-2 pointer-coarse:min-h-11 ${
              i === active ? 'bg-accent-soft text-accent-text outline-2 -outline-offset-2 outline-accent-text' : 'hover:bg-panel'
            } ${selected ? "font-semibold before:content-['✓']" : "before:content-['']"} before:inline-block before:w-4 before:shrink-0`}
          >
            {o.label ?? o.value}
          </li>
        );
      })}
    </ul>
  );

  const described = [describedBy, hint ? hintId : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <div className="relative">
      <input
        {...rest}
        id={id}
        ref={(el) => {
          input.current = el;
          if (typeof inputRef === 'function') inputRef(el);
          else if (inputRef) (inputRef as { current: HTMLInputElement | null }).current = el;
        }}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && active >= 0 ? `${id}-opt-${active}` : undefined}
        aria-describedby={described}
        disabled={disabled}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setTyped(true);
          committed.current = null;
          setActive(-1);
          cancelled.current = false;
          setOpen(true);
        }}
        onFocus={(e) => {
          cancelled.current = false;
          onFocus?.(e);
        }}
        onClick={() => !disabled && setOpen(true)}
        onBlur={(e) => {
          setOpen(false);
          setTyped(false);
          if (!cancelled.current) commit(draft);
          cancelled.current = false;
          onBlur?.(e);
        }}
        onKeyDown={handleKey}
        className={`${FIELD} w-full ${className}`}
      />
      {portal && listbox ? createPortal(listbox, document.body) : listbox}
      <span role="status" aria-live="polite" className="sr-only">
        {status}
      </span>
      <div role="status" aria-live="polite">
        {hint && (
          <p id={hintId} className={hintClassName}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
