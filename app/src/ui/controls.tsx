import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from 'react';

/** One size scale for every control. Every target is at least 24 x 24 CSS px (WCAG 2.5.8). */
const TARGET = 'min-h-6 min-w-6';
const FIELD = `${TARGET} rounded border border-slate-300 bg-transparent px-1.5 py-0.5 text-sm disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900`;

const VARIANTS = {
  ghost: 'hover:bg-slate-200 disabled:hover:bg-transparent dark:hover:bg-slate-700',
  outline: 'border border-slate-300 hover:bg-slate-100 disabled:hover:bg-transparent dark:border-slate-600 dark:hover:bg-slate-800',
  primary: 'bg-blue-600 text-white hover:bg-blue-700 disabled:hover:bg-blue-600',
  danger: 'text-red-700 hover:bg-red-100 disabled:hover:bg-transparent dark:text-red-400 dark:hover:bg-red-950',
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Toggle state: sets aria-pressed and the pressed look. */
  active?: boolean;
}

export function Button({ variant = 'ghost', active, className = '', type = 'button', children, ...rest }: ButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type={type}
      aria-pressed={active}
      {...rest}
      className={`${TARGET} inline-flex items-center justify-center whitespace-nowrap rounded px-2 py-1 text-sm disabled:opacity-40 ${VARIANTS[variant]} ${
        active ? 'bg-slate-200 dark:bg-slate-700' : ''
      } ${className}`}
    >
      {children}
    </button>
  );
}

/** A button that shows only an icon. The accessible name is required, and doubles as the tooltip unless `title` is given. */
export function IconButton({
  label,
  icon,
  title,
  className = '',
  ...rest
}: Omit<ButtonProps, 'children' | 'aria-label'> & { label: string; icon: ReactNode }) {
  return (
    <Button aria-label={label} title={title ?? label} className={`px-1 ${className}`} {...rest}>
      <span aria-hidden className="inline-flex h-4 w-4 items-center justify-center">
        {icon}
      </span>
    </Button>
  );
}

export function Select({ className = '', ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`${FIELD} ${className}`} />;
}

export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={`${FIELD} ${className}`} />;
}
