import { useId } from 'react';
import { SPEED_PRESETS, parseSpeed } from '../engine/linkSpeed';
import { Combobox, type ComboboxOption, type ComboboxProps } from './controls';

export const SPEED_OPTIONS: ComboboxOption[] = SPEED_PRESETS.map((p) => ({ value: p.label, keywords: [String(p.bps)] }));

/** Prefix match on the label, plus any typed text that parses to the same speed ("10g", "10000 mbps" both offer 10 Gbps). */
export const speedFilter = (o: ComboboxOption, typed: string) => {
  const t = typed.trim().toLowerCase();
  if (!t) return true;
  if ([o.value, ...(o.keywords ?? [])].some((s) => s.toLowerCase().startsWith(t))) return true;
  const parsed = parseSpeed(typed);
  return !!parsed && o.value === SPEED_PRESETS.find((p) => p.bps === parsed.bps)?.label;
};

/** Canonical text of a typed speed ("10g" -> "10 Gbps"); other text is only trimmed. */
export const normalizeSpeed = (text: string) => parseSpeed(text)?.canonical ?? text.trim();

/** What the visible hint says about the stored text; empty when it is a recognised speed or blank. */
export function speedHint(text: string): string {
  if (!text.trim() || parseSpeed(text)) return '';
  return /^[\d.,\s]+$/.test(text)
    ? 'Kept as text. Add a unit such as Mbps or Gbps so animation can scale to it.'
    : 'Kept as text. Not recognised as a speed, so animation will not scale to it.';
}

export interface SpeedFieldProps
  extends Omit<ComboboxProps, 'options' | 'filter' | 'hint' | 'value' | 'onCommit' | 'placeholder'> {
  label: string;
  /** The stored `link_speed` text; ignored (field empty) when `mixed`. */
  value: string;
  onCommit: (text: string) => void;
  /** The selected connectors differ: the field is empty and shows a Mixed placeholder. */
  mixed?: boolean;
  /** Hide the visible label (a table cell uses aria-label instead). */
  hideLabel?: boolean;
}

/**
 * Link speed: presets or free text. A typed value is normalised on commit (the caller writes it through `speedChange`).
 * Text that is not a speed is kept, with a visible hint (not colour alone).
 */
export function SpeedField({ label, value, onCommit, mixed = false, hideLabel = false, id: idProp, ...rest }: SpeedFieldProps) {
  const auto = useId();
  const id = idProp ?? auto;
  const hint = mixed ? '' : speedHint(value);
  const descId = `${id}-desc`;
  return (
    <div className="text-small text-text-muted">
      {!hideLabel && (
        <label htmlFor={id} className="block">
          {label}
        </label>
      )}
      <Combobox
        {...rest}
        id={id}
        aria-label={label}
        value={mixed ? '' : value}
        options={SPEED_OPTIONS}
        filter={speedFilter}
        placeholder={mixed ? 'Mixed' : 'e.g. 10 Gbps'}
        onCommit={onCommit}
        normalize={normalizeSpeed}
        describedBy={descId}
        hint={hint || undefined}
      />
      <span id={descId} className="sr-only">
        {mixed ? 'Connectors have different speeds. ' : ''}Presets are suggestions. You can type any value.
      </span>
    </div>
  );
}
