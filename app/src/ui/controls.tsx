import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';
import { Icon, isIconName, type IconName } from './Icon';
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
