import { useId, type CSSProperties } from 'react';
import { Button } from './controls';

export interface EmptyStateProps {
  /** Add a first shape to the canvas. */
  onAddShape: () => void;
  /** Open the import flow (file picker or import dialog). */
  onImport: () => void;
  /** Open the icon palette. */
  onOpenIcons: () => void;
  /** Open the templates dialog. The button is left out when this is not given. */
  onUseTemplate?: () => void;
  /** Padding that keeps the card centred in the free area between floating cards. */
  style?: CSSProperties;
}

/**
 * Shown over an empty canvas. The wrapper lets pointer events through (drawing and dropping still reach the canvas);
 * only the card itself is interactive. One line of guidance, three starting actions.
 */
export function EmptyState({ onAddShape, onImport, onOpenIcons, onUseTemplate, style }: EmptyStateProps) {
  const headingId = useId();
  return (
    <div data-testid="empty-hint" style={style} className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
      <section
        aria-labelledby={headingId}
        className="pointer-events-auto mx-4 flex max-w-sm flex-col items-center gap-3 rounded-card border border-border bg-raised p-5 text-center shadow-float"
      >
        <h2 id={headingId} className="text-title font-semibold text-text">Start your diagram</h2>
        <p className="text-body text-text-muted">Add a shape, drag an icon onto the canvas, or import a diagram.</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" onClick={onAddShape}>
            Add a shape
          </Button>
          {onUseTemplate && (
            <Button variant="outline" onClick={onUseTemplate}>
              Use a template
            </Button>
          )}
          <Button variant="outline" onClick={onOpenIcons}>
            Open icons
          </Button>
          <Button variant="outline" onClick={onImport}>
            Import a diagram
          </Button>
        </div>
      </section>
    </div>
  );
}
