import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from 'react';
import { Icon, isIconName, type IconName } from './Icon';
import { Tooltip, splitTitle } from './Tooltip';

/**
 * One size scale for every control: at least 24 x 24 CSS px (WCAG 2.5.8), 44 x 44 on touch (coarse pointer).
 * Colors come only from the semantic tokens in index.css. `accent` is a fill (with accent-fg text); an accent outline or
 * indicator uses accent-text. Input boundaries use border-strong (3:1).
 */
const TARGET = 'min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11';
const FIELD = `${TARGET} rounded-field border border-border-strong bg-panel px-2 py-0.5 text-body text-text placeholder:text-text-muted disabled:opacity-50 disabled:cursor-not-allowed`;

/**
 * Variant looks. Hover and active apply only to enabled buttons (enabled:). `pressed` is the toggle-on look (active prop):
 * accent-soft fill carries accent-text AND an inset accent outline, so selection is never a fill difference alone.
 */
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
    rest: 'text-danger enabled:hover:bg-danger/10 enabled:active:bg-danger/20',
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
}

export function Button({
  variant = 'ghost',
  active,
  loading,
  shortcut,
  title,
  className = '',
  type = 'button',
  children,
  onClick,
  ...rest
}: ButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  const look = VARIANTS[variant];
  const tip = title ? splitTitle(title) : undefined;
  const ownDescribedBy = rest['aria-describedby'];
  const button = (describedBy?: string) => (
    <button
      type={type}
      aria-pressed={active}
      {...rest}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      aria-describedby={[ownDescribedBy, describedBy].filter(Boolean).join(' ') || undefined}
      onClick={loading ? undefined : onClick}
      className={`${TARGET} inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-2 py-1 text-body font-medium transition-colors duration-150 motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-40 ${
        active ? look.pressed : look.rest
      } ${loading ? 'cursor-progress' : ''} ${className}`}
    >
      {loading && <Icon name="loader" className="animate-spin motion-reduce:animate-none" />}
      {children}
    </button>
  );
  if (!tip) return button();
  // The tooltip is suppressed while the button's popup (a menu) is open so it never covers it.
  return (
    <Tooltip label={tip.label} shortcut={shortcut ?? tip.shortcut} disabled={rest['aria-expanded'] === true || rest['aria-expanded'] === 'true'}>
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
