import { useEffect, useId, useRef, useState } from 'react';
import type { ImportKind } from '../interop/registry';

/** Longest text the box takes; the importers apply their own, stricter, caps. */
const MAX_CHARS = 1_000_000;

export type TextImportKind = Extract<ImportKind, 'mermaid' | 'neighbors'>;

const COPY: Record<TextImportKind, { title: string; hint: string; placeholder: string }> = {
  mermaid: {
    title: 'Import Mermaid flowchart',
    hint: 'Paste a flowchart or graph. Other diagram types are not supported.',
    placeholder: 'flowchart LR\n  A[Client] --> B[Gateway]\n  B --> C[(Database)]',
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
  onImport: (kind: TextImportKind, text: string, options?: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [device, setDevice] = useState('');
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

  const submit = () => {
    if (!text.trim()) return;
    onImport(kind, text, kind === 'neighbors' && device.trim() ? { hostname: device.trim() } : undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Tab') trapTab(e);
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-full max-w-2xl flex-col gap-2 rounded bg-white p-4 shadow-lg dark:bg-slate-800">
        <h2 id={titleId} className="text-base font-semibold">{copy.title}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">{copy.hint} The result opens as a new untitled document.</p>
        <textarea
          ref={area}
          value={text}
          maxLength={MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
          placeholder={copy.placeholder}
          spellCheck={false}
          aria-label="Text to import"
          className="h-64 w-full resize-y rounded border border-slate-300 bg-transparent p-2 font-mono text-sm dark:border-slate-600"
        />
        {kind === 'neighbors' && (
          <label className="flex items-center gap-2 text-sm">
            This device is called
            <input
              value={device}
              onChange={(e) => setDevice(e.target.value)}
              placeholder="only if the output has no prompt line"
              className="min-w-0 flex-1 rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
            />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded px-3 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim()}
            title="Import (Ctrl+Enter)"
            className="rounded bg-blue-600 px-3 py-1 text-sm text-white disabled:opacity-40"
          >
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
