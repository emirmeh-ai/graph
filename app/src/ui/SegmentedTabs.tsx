import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabDef {
  id: string;
  label: ReactNode;
  /** Accessible name when `label` is not text. */
  ariaLabel?: string;
}

/** DOM ids that tie a tab to its panel; `base` must be unique on the page (for example from useId). */
export const tabId = (base: string, id: string) => `${base}-tab-${id}`;
export const tabPanelId = (base: string, id: string) => `${base}-panel-${id}`;

/**
 * Segmented control with the ARIA tabs pattern: role=tablist, one tab in the Tab order (roving tabindex), Left/Right/Home/End
 * move and select. The selected segment is a raised chip with accent-text and an inset accent outline, so selection is never
 * a fill difference alone. The caller renders the one panel that exists with id=tabPanelId(base, value) role=tabpanel
 * aria-labelledby=tabId(base, value); only the selected tab points at it (aria-controls must name an element that exists).
 */
export function SegmentedTabs({
  tabs,
  value,
  onChange,
  base,
  label,
  className = '',
}: {
  tabs: TabDef[];
  value: string;
  onChange: (id: string) => void;
  base: string;
  label: string;
  className?: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    refs.current[tabs[next].id]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={`flex gap-0.5 rounded-field bg-panel p-0.5 ${className}`}>
      {tabs.map((t) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={tabId(base, t.id)}
            aria-selected={selected}
            aria-controls={selected ? tabPanelId(base, t.id) : undefined}
            aria-label={t.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={`min-h-6 flex-1 rounded-control px-2 py-0.5 text-small font-medium transition-colors duration-150 motion-reduce:transition-none pointer-coarse:min-h-11 ${
              selected ? 'bg-raised text-accent-text ring-1 ring-inset ring-accent-text' : 'text-text-muted hover:text-text'
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
