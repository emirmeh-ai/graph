import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input } from './controls';
import type { ImportKind } from '../interop/registry';

/** Longest text the box takes; the importers apply their own, stricter, caps. */
const MAX_CHARS = 1_000_000;

export type TextImportKind = Extract<ImportKind, 'mermaid' | 'neighbors' | 'terraform'>;

const COPY: Record<TextImportKind, { title: string; hint: string; placeholder: string }> = {
  mermaid: {
    title: 'Import Mermaid flowchart',
    hint: 'Paste a flowchart or graph. Other diagram types are not supported.',
    placeholder: 'flowchart LR\n  A[Client] --> B[Gateway]\n  B --> C[(Database)]',
  },
  terraform: {
    title: 'Import Terraform plan or state',
    hint: 'Paste the JSON from "terraform show -json" (a plan file or the state). Raw .tf files are not supported.',
    placeholder: '{\n  "format_version": "1.2",\n  "terraform_version": "1.9.0",\n  ...\n}',
  },
  neighbors: {
    title: 'Import CDP/LLDP neighbours',
    hint: 'Paste "show cdp neighbors detail" or "show lldp neighbors detail" output from one or more devices (Cisco IOS/NX-OS, Arista EOS, Juniper Junos).',
    placeholder: 'switch1#show cdp neighbors detail\n-------------------------\nDevice ID: switch2\n...',
  },
};

/** A modal for importers that take pasted text. It only collects the text; the caller runs the import. */
export function ImportTextDialog({
  kind,
  onImport,
  onClose,
}: {
  kind: TextImportKind;
  /** May return a promise of an error message (or null on success); the dialog then stays open and shows it. */
  onImport: (kind: TextImportKind, text: string, options?: Record<string, string>) => void | null | string | Promise<void | null | string>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [device, setDevice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const copy = COPY[kind];

  // Focus the textarea on open and hand focus back to whatever opened the dialog (the Import select) on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    area.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  /** Keeps Tab and Shift+Tab cycling inside the dialog. */
  const trapTab = (e: React.KeyboardEvent) => {
    const nodes = panel.current?.querySelectorAll<HTMLElement>('textarea, input, button:not(:disabled)');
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

  const submit = async () => {
    if (!text.trim() || busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await onImport(kind, text, kind === 'neighbors' && device.trim() ? { hostname: device.trim() } : undefined);
      if (typeof result === 'string') setError(result);
    } finally {
      setBusy(false);
    }
  };

  /** Escape must not silently throw away pasted text: ask first when there is some. */
  const requestClose = () => {
    if (!text.trim() || window.confirm('Discard the pasted text?')) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4"
      onMouseDown={(e) => {
        // A stray click outside must not lose pasted text, so the backdrop only closes an empty dialog.
        if (e.target === e.currentTarget && !text.trim()) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { if (!e.defaultPrevented) requestClose(); } // else a tooltip or menu inside consumed it
        else if (e.key === 'Tab') trapTab(e);
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-full max-w-2xl flex-col gap-2 rounded-card border border-border bg-raised p-4 text-text shadow-float">
        <h2 id={titleId} className="text-title font-semibold">{copy.title}</h2>
        <p className="text-body text-text-muted">{copy.hint} The result opens as a new untitled document.</p>
        <textarea
          ref={area}
          value={text}
          maxLength={MAX_CHARS}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          aria-describedby={`${titleId}-count${error ? ` ${titleId}-error` : ''}`}
          aria-invalid={error ? true : undefined}
          placeholder={copy.placeholder}
          spellCheck={false}
          aria-label="Text to import"
          className="h-64 w-full resize-y rounded-field border border-border-strong bg-panel p-2 font-mono text-body text-text placeholder:text-text-muted"
        />
        <p id={`${titleId}-count`} className={`text-right font-mono text-small tabular-nums ${text.length >= MAX_CHARS * 0.9 ? 'text-danger' : 'text-text-muted'}`}>
          {text.length.toLocaleString('en-US')} / {MAX_CHARS.toLocaleString('en-US')} characters
        </p>
        {error && (
          <p id={`${titleId}-error`} role="alert" className="rounded-field border border-danger bg-danger/10 px-2 py-1 text-body text-danger">
            {error}
          </p>
        )}
        {kind === 'neighbors' && (
          <label className="flex items-center gap-2 text-body text-text">
            This device is called
            <Input
              value={device}
              onChange={(e) => setDevice(e.target.value)}
              placeholder="only if the output has no prompt line"
              className="min-w-0 flex-1"
            />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!text.trim() || busy} title="Import (Ctrl+Enter)">
            {busy ? 'Importing…' : 'Import'}
          </Button>
        </div>
      </div>
    </div>
  );
}
