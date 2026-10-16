import { useEffect, useId, useRef } from 'react';
import { Button } from './controls';
import { SHORTCUT_GROUPS, formatKeys } from './shortcuts';

/** A modal with the keyboard shortcuts and a few plain facts about the app. Esc, the Close button or a click outside closes it. */
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Focus the Close button on open and hand focus back to whatever opened the dialog on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  /** Keeps Tab and Shift+Tab cycling inside the dialog. */
  const trapTab = (e: React.KeyboardEvent) => {
    const nodes = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
    if (!nodes || nodes.length === 0) return;
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !panel.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panel.current?.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (!e.defaultPrevented) onClose();
        } else if (e.key === 'Tab') trapTab(e);
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="outline-none flex max-h-full w-full max-w-2xl flex-col gap-3 rounded-card border border-border bg-raised p-4 text-text shadow-float">
        <h2 id={titleId} className="text-title font-semibold">Help and shortcuts</h2>
        <div tabIndex={0} aria-label="Help contents" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <section aria-labelledby={`${titleId}-about`} className="flex flex-col gap-1">
            <h3 id={`${titleId}-about`} className="text-body font-semibold">About</h3>
            <p className="text-body text-text-muted">
              Graph is a diagram editor that works offline. There is no login: your files stay on your device.
            </p>
          </section>
          <section aria-labelledby={`${titleId}-privacy`} className="flex flex-col gap-1">
            <h3 id={`${titleId}-privacy`} className="text-body font-semibold">Privacy</h3>
            <p className="text-body text-text-muted">
              There is no server behind the app. Nothing you draw or open is uploaded.
            </p>
          </section>
          <section aria-labelledby={`${titleId}-keys`} className="flex flex-col gap-3">
            <h3 id={`${titleId}-keys`} className="text-body font-semibold">Keyboard shortcuts</h3>
            <p className="text-small text-text-muted">Letter keys work while the canvas has focus, not while you type in a field.</p>
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} role="group" aria-label={group.title} className="flex flex-col gap-1">
                <h4 className="text-small font-semibold uppercase tracking-wide text-text-muted">{group.title}</h4>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
                  {group.items.map((s) => (
                    <div key={s.keys + s.label} className="col-span-2 grid grid-cols-subgrid items-center">
                      <dt className="text-body">{s.label}</dt>
                      <dd className="justify-self-end">
                        <kbd className="rounded-field border border-border-strong bg-panel px-1.5 py-0.5 font-mono text-small">{formatKeys(s.keys)}</kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </section>
          <section aria-labelledby={`${titleId}-feedback`} className="flex flex-col gap-1">
            <h3 id={`${titleId}-feedback`} className="text-body font-semibold">Feedback</h3>
            <p className="text-body text-text-muted">
              Found a problem or missing something? Tell the person who gave you this app.
            </p>
          </section>
        </div>
        <div className="flex justify-end">
          <Button ref={closeButton} variant="primary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
