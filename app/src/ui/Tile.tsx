import type { DragEvent, ReactNode } from 'react';
import { Tooltip } from './Tooltip';

/**
 * Palette tile: artwork above a one-line caption, for a 3-column grid. `selected` is accent-soft fill plus accent-text and an
 * inset accent outline (accent-soft alone is 1.13:1 against the card, so the outline carries the state). It is exposed as
 * aria-current, not aria-pressed, because a tile is an action, not a toggle.
 */
export function Tile({
  label,
  action,
  selected,
  onClick,
  children,
  ...drag
}: {
  label: string;
  /** Accessible name and tooltip, for example "Add router"; defaults to the label. */
  action?: string;
  selected?: boolean;
  onClick: () => void;
  children: ReactNode;
  draggable?: boolean;
  onDragStart?: (e: DragEvent<HTMLButtonElement>) => void;
}) {
  const name = action ?? label;
  return (
    <Tooltip label={name} className="flex min-w-0">
      {(describedBy) => (
        <button
          type="button"
          aria-label={name}
          aria-describedby={describedBy}
          aria-current={selected ? 'true' : undefined}
          onClick={onClick}
          {...drag}
          className={`flex min-h-12 w-full min-w-0 flex-col items-center gap-0.5 rounded-field p-1 text-text transition-colors duration-150 motion-reduce:transition-none pointer-coarse:min-h-11 ${
            selected ? 'bg-accent-soft text-accent-text ring-1 ring-inset ring-accent-text' : 'hover:bg-panel active:bg-border'
          }`}
        >
          {children}
          <span className="w-full truncate text-center text-micro">{label}</span>
        </button>
      )}
    </Tooltip>
  );
}
