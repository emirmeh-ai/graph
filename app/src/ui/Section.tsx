import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/** localStorage can throw (private mode, quota, disabled storage); every access goes through here. */
function readFlags(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === 'boolean') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

function writeFlags(key: string, flags: Record<string, boolean>) {
  try {
    localStorage.setItem(key, JSON.stringify(flags));
  } catch {
    /* storage unavailable: the state still works for this session */
  }
}

/**
 * Open/closed state of a family of sections, remembered in localStorage under `storageKey` (one JSON object, id -> open).
 * `fallback(id)` is the state of a section never toggled before; it must be a stable function.
 */
export function useSectionState(storageKey: string, fallback: (id: string) => boolean) {
  const [flags, setFlags] = useState(() => readFlags(storageKey));
  const isOpen = useCallback((id: string) => flags[id] ?? fallback(id), [flags, fallback]);
  // The latest flags, so the toggle can compute the next state outside the setState updater (updaters must be pure:
  // StrictMode runs them twice) and write storage exactly once, from the event handler.
  const latest = useRef(flags);
  latest.current = flags;
  const toggle = useCallback(
    (id: string) => {
      const prev = latest.current;
      // Same lookup as isOpen, so the first toggle of a default-open section closes it.
      const next = { ...prev, [id]: !(prev[id] ?? fallback(id)) };
      latest.current = next;
      writeFlags(storageKey, next);
      setFlags(next);
    },
    [storageKey, fallback],
  );
  return { isOpen, toggle };
}

/**
 * Collapsible section: an 11px uppercase heading that is a real button (aria-expanded, aria-controls) with a chevron.
 * `collapsible={false}` renders the same heading as plain text with the body always shown (used while searching).
 * The body is not rendered while closed.
 */
export function Section({
  title,
  open,
  onToggle,
  collapsible = true,
  count,
  actions,
  headingLevel = 3,
  className = '',
  children,
}: {
  title: string;
  open: boolean;
  onToggle?: () => void;
  collapsible?: boolean;
  /** Small muted number after the title, for example the tile count. */
  count?: number;
  /** Controls at the right of the heading row (kept outside the toggle button). */
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  className?: string;
  children: ReactNode;
}) {
  const bodyId = useId();
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  const label = (
    <>
      <span className="truncate">{title}</span>
      {count !== undefined && <span className="font-mono font-normal normal-case tracking-normal">{count}</span>}
    </>
  );
  const headingClass = 'text-micro font-semibold uppercase tracking-[0.04em] text-text-muted';
  const shown = open || !collapsible;
  return (
    <section className={`border-t border-border first:border-t-0 ${className}`}>
      <div className="flex items-center gap-1">
        <Heading className="min-w-0 flex-1">
          {collapsible ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={shown ? bodyId : undefined}
              onClick={onToggle}
              className={`${headingClass} flex min-h-6 w-full items-center gap-1 rounded-control px-1 text-left hover:bg-panel pointer-coarse:min-h-11`}
            >
              <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
              {label}
            </button>
          ) : (
            <span className={`${headingClass} flex min-h-6 items-center gap-1 px-1`}>{label}</span>
          )}
        </Heading>
        {actions}
      </div>
      {shown && (
        <div id={bodyId} className="px-1 pb-2 pt-1">
          {children}
        </div>
      )}
    </section>
  );
}
