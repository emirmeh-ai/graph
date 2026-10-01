import { useId, useRef, useState } from 'react';
import { Input } from './controls';
import { composing } from './scheduleKeys';

/** Parses a plain decimal; empty, partial or non-finite input is not a number. */
export function parseNumber(text: string): number | null {
  const t = text.trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Numeric field in IBM Plex Mono. Commits on blur or Enter, reverts on Escape or when the text is not a number (aria-invalid
 * while it is not), clamps to min/max. One edit is one undo step, never per keystroke.
 */
export function NumberField({
  label,
  value,
  onCommit,
  unit,
  min,
  max,
  className = '',
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  className?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const cancelled = useRef(false);
  // While the field is not being edited, the draft follows the value (undo, a drag on the canvas, another selection).
  const [focused, setFocused] = useState(false);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (!focused) setDraft(String(value));
  }
  const parsed = parseNumber(draft);
  const invalid = draft !== String(value) && parsed === null;
  const finish = () => {
    if (!cancelled.current && parsed !== null) {
      const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
      if (clamped !== value) onCommit(clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(value));
    }
    cancelled.current = false;
    setFocused(false);
  };
  return (
    <div className={`text-small text-text-muted ${className}`}>
      <label htmlFor={id} className="block">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={draft}
          aria-invalid={invalid || undefined}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={finish}
          onKeyDown={(e) => {
            if (composing({ isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          className={`w-full font-mono ${unit ? 'pr-7' : ''} ${invalid ? 'border-danger' : ''}`}
        />
        {unit && (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-2 flex items-center font-mono text-micro text-text-muted">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}
