import { useId, useRef, useState } from 'react';
import { Input } from './controls';
import { composing } from './scheduleKeys';

/** "#abc", "abc", "#AABBCC" -> "#aabbcc"; anything else is null. */
export function normalizeHex(text: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
}

/** Default preset row: neutral and common diagram colors. These are content colors, never themed. */
export const DEFAULT_SWATCHES = ['#ffffff', '#f1f5f9', '#cbd5e1', '#64748b', '#0f172a', '#dbeafe', '#bbf7d0', '#fef08a', '#fecaca', '#e9d5ff'];

/**
 * Color field: inline swatch (also the native picker), hex text input, and an optional row of preset swatches.
 * The hex input commits on blur or Enter and reverts on Escape or invalid text (aria-invalid while invalid); the picker commits
 * when it loses focus and the swatches commit at once. The colors shown are diagram content and are never themed.
 */
export function ColorField({
  label,
  value,
  onCommit,
  swatches,
  className = '',
}: {
  label: string;
  /** Normalized "#rrggbb". */
  value: string;
  onCommit: (hex: string) => void;
  swatches?: string[];
  className?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  // While nothing in the field has focus, the draft follows the value (undo, another selection, a change elsewhere).
  const [focused, setFocused] = useState(false);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (!focused) setDraft(value);
  }
  const parsed = normalizeHex(draft);
  const invalid = draft !== value && parsed === null;
  const commit = (hex: string) => {
    setDraft(hex);
    if (hex !== value) onCommit(hex);
  };
  return (
    <div
      className={`text-small text-text-muted ${className}`}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <label htmlFor={id} className="block">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={parsed ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(normalizeHex(e.target.value) ?? value)}
          className="h-6 w-6 shrink-0 cursor-pointer rounded-control border border-border-strong bg-panel p-0 pointer-coarse:h-11 pointer-coarse:w-11"
        />
        <Input
          id={id}
          value={draft}
          spellCheck={false}
          aria-invalid={invalid || undefined}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (!cancelled.current && parsed) commit(parsed);
            else setDraft(value);
            cancelled.current = false;
          }}
          onKeyDown={(e) => {
            if (composing({ isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          className={`min-w-0 flex-1 font-mono ${invalid ? 'border-danger' : ''}`}
        />
      </div>
      {swatches && swatches.length > 0 && (
        <div role="group" aria-label={`${label} presets`} className="mt-1.5 flex flex-wrap gap-1">
          {swatches.map((s) => {
            const on = s.toLowerCase() === value.toLowerCase();
            return (
              <button
                key={s}
                type="button"
                aria-label={s}
                aria-pressed={on}
                onClick={() => {
                  // Always committed, even when it equals `value`: a field showing a fallback color has nothing stored yet.
                  setDraft(s);
                  onCommit(s);
                }}
                style={{ backgroundColor: s }}
                className={`h-6 w-6 rounded-control border border-border-strong pointer-coarse:h-11 pointer-coarse:w-11 ${on ? 'ring-2 ring-accent-text ring-offset-1 ring-offset-raised' : ''}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
