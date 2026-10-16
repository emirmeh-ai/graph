import { useEffect, useId, useRef } from 'react';
import { Button } from './controls';
import { BLANK_TEMPLATE_ID, TEMPLATES, type DiagramTemplate } from '../io/templates';
import type { EditorController } from '../state/editor';
import { confirmDiscard } from './confirm';

/** Opens `template` as a new untitled document (the blank canvas is the same as File > New). Asks first when there are unsaved changes. */
export function startFromTemplate(controller: EditorController, template: DiagramTemplate): boolean {
  if (!confirmDiscard(controller)) return false;
  if (template.id === BLANK_TEMPLATE_ID) controller.newFile();
  else controller.newFromTemplate(template.modelXml);
  return true;
}

/** A modal grid of starting diagrams. It only reports the pick; the caller starts the document. */
export function TemplatesDialog({
  templates = TEMPLATES,
  onPick,
  onClose,
}: {
  templates?: readonly DiagramTemplate[];
  /** Return false to keep the dialog open (for example when the user declined to discard changes). */
  onPick: (template: DiagramTemplate) => boolean | void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Focus the first tile on open and hand focus back to whatever opened the dialog on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    first.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  /** Keeps Tab and Shift+Tab cycling inside the dialog. */
  const trapTab = (e: React.KeyboardEvent) => {
    const nodes = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled)');
    if (!nodes || nodes.length === 0) return;
    const firstNode = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === firstNode || !panel.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panel.current?.contains(active))) {
      e.preventDefault();
      firstNode.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { if (!e.defaultPrevented) onClose(); } // else a tooltip or menu inside consumed it
        else if (e.key === 'Tab') trapTab(e);
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="outline-none flex max-h-full w-full max-w-3xl flex-col gap-2 overflow-y-auto rounded-card border border-border bg-raised p-4 text-text shadow-float">
        <h2 id={titleId} className="text-title font-semibold">Start from a template</h2>
        <p className="text-body text-text-muted">Pick a starting diagram. It opens as a new untitled document, and the links already animate in Present.</p>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {templates.map((t, i) => (
            <li key={t.id} className="flex min-w-0">
              <button
                ref={i === 0 ? first : undefined}
                type="button"
                onClick={() => {
                  if (onPick(t) !== false) onClose();
                }}
                className="flex min-h-16 w-full min-w-0 flex-col items-start gap-0.5 rounded-field border border-border bg-panel p-3 text-left text-text transition-colors duration-150 hover:bg-border active:bg-border motion-reduce:transition-none pointer-coarse:min-h-11"
              >
                <span className="text-body font-semibold">{t.title}</span>
                <span className="text-small text-text-muted">{t.description}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
