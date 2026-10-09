import { useEffect, useId, useRef, useState } from 'react';
import type { RecoveryRecord } from '../io/autosave';
import { Button } from './controls';

const when = (t: number) => new Date(t).toLocaleString();
const size = (text: string) => (text.length < 1024 ? `${text.length} B` : `${Math.round(text.length / 1024)} KB`);

/** Lists the kept earlier copies; picking one opens it as a new untitled document (the caller does that and closes the dialog). */
export function RecoveryDialog({
  load,
  onOpen,
  onClose,
}: {
  load: () => Promise<RecoveryRecord[]>;
  /** Resolves true when the copy was opened (the dialog then closes), false when the user backed out. */
  onOpen: (savedAt: number) => boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const [copies, setCopies] = useState<RecoveryRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    let alive = true;
    load().then(
      (c) => alive && setCopies(c),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [load]);

  // Focus the dialog on open and hand focus back to whatever opened it (the File menu button) on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const trapTab = (e: React.KeyboardEvent) => {
    const nodes = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled)');
    if (!nodes || nodes.length === 0) {
      e.preventDefault();
      return;
    }
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Tab') trapTab(e);
      }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full max-w-lg flex-col gap-2 rounded-card border border-border bg-raised p-4 text-text shadow-float outline-none"
      >
        <h2 id={titleId} className="text-title font-semibold">Recover earlier copy</h2>
        <p className="text-body text-text-muted">
          The app keeps the last three diagrams it could not open at start, or that a share link or a recovered copy replaced. A copy opens as a new untitled document and replaces the open one (unsaved changes are kept as a copy).
        </p>
        {failed && <p role="alert" className="text-body text-danger">The copies could not be read.</p>}
        {copies && copies.length === 0 && <p className="text-body text-text-muted">There are no earlier copies.</p>}
        {!copies && !failed && <p className="text-body text-text-muted" aria-busy="true">Loading…</p>}
        {copies && copies.length > 0 && (
          <ul className="flex flex-col gap-1.5" aria-label="Earlier copies">
            {copies.map((c) => (
              <li key={c.savedAt} className="flex items-center gap-2 rounded-field border border-border p-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium">{c.name}</p>
                  <p className="text-small text-text-muted">{when(c.savedAt)} · {size(c.text)} · {c.reason}</p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Open copy of ${c.name} from ${when(c.savedAt)}`}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      if (await onOpen(c.savedAt)) onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
