import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './controls';

/** What the controller asks for when an import has more than one page: the page names, and where to send the answer. */
export interface PagePickRequest {
  names: string[];
  /** The 0-based indexes to keep, in page order; null when the user cancels the import. */
  resolve: (picked: number[] | null) => void;
}

/** Lets the user choose which pages of a multi-page import to bring in. All are ticked at first. */
export function PagePickerDialog({ request, onDone }: { request: PagePickRequest; onDone: () => void }) {
  const [on, setOn] = useState<boolean[]>(() => request.names.map(() => true));
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const count = on.filter(Boolean).length;
  const finish = (picked: number[] | null) => {
    request.resolve(picked);
    onDone();
  };

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const trapTab = (e: React.KeyboardEvent) => {
    const nodes = panel.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled)');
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
      onKeyDown={(e) => {
        if (e.key === 'Escape') finish(null);
        else if (e.key === 'Tab') trapTab(e);
      }}
    >
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-full max-w-md flex-col gap-2 rounded-card border border-border bg-raised p-4 text-text shadow-float outline-none">
        <h2 id={titleId} className="text-title font-semibold">Choose pages to import</h2>
        <p className="text-body text-text-muted">This file has {request.names.length} pages. The ones you leave ticked open as pages of a new untitled document.</p>
        <ul className="max-h-72 space-y-0.5 overflow-auto">
          {request.names.map((name, i) => (
            <li key={i}>
              <label className="flex min-h-7 items-center gap-2 text-body pointer-coarse:min-h-11">
                <input type="checkbox" checked={on[i]} onChange={(e) => setOn((a) => a.map((v, k) => (k === i ? e.target.checked : v)))} className="size-4 accent-accent" />
                <span className="truncate">{name || `Page ${i + 1}`}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="flex justify-between gap-2">
          <Button variant="outline" onClick={() => setOn((a) => a.map(() => count < a.length))}>
            {count < on.length ? 'Select all' : 'Select none'}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => finish(null)}>Cancel</Button>
            <Button variant="primary" disabled={count === 0} onClick={() => finish(on.flatMap((v, i) => (v ? [i] : [])))}>
              {count === 1 ? 'Import 1 page' : `Import ${count} pages`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
