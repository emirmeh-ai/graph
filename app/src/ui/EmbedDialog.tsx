import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from './controls';
import { embedSnippet, viewerBase, type EmbedKind } from '../io/embed';

const KINDS: { value: EmbedKind; label: string; hint: string }[] = [
  { value: 'element', label: 'Web component', hint: 'The whole diagram is inside the code, so nothing else needs hosting. Works for diagrams up to 1 MB (the code itself comes out a little longer).' },
  { value: 'iframe', label: 'iframe', hint: 'Points at a .drawio file you host yourself. Replace the example address in the code; that server must allow it by CORS.' },
];

/** Shows embed code for the open diagram and copies it. The viewer is read from the folder next to this editor. */
export function EmbedDialog({ source, onClose }: { source: () => { text: string; page: number }; onClose: () => void }) {
  const [kind, setKind] = useState<EmbedKind>('element');
  const [status, setStatus] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Read once on open: it serialises the whole diagram, which must not repeat on every render.
  const [diagram] = useState(source);
  const result = useMemo(() => {
    try {
      const base = viewerBase(document.baseURI);
      return { base, code: embedSnippet(kind, { base, text: diagram.text, page: diagram.page }), error: null };
    } catch (e) {
      return { base: '', code: '', error: e instanceof Error ? e.message : 'could not build the code' };
    }
  }, [kind, diagram]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const trapTab = (e: React.KeyboardEvent) => {
    // Only the checked radio of a group is a tab stop.
    const nodes = Array.from(panel.current?.querySelectorAll<HTMLElement>('textarea, input, button:not(:disabled)') ?? []).filter((n) => !(n instanceof HTMLInputElement && n.type === 'radio' && !n.checked));
    if (nodes.length === 0) return;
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

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.code);
      setStatus({ kind: 'info', text: 'Copied.' });
    } catch {
      setStatus({ kind: 'error', text: 'The browser did not allow copying. Select the code and copy it by hand.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { if (!e.defaultPrevented) onClose(); }
        else if (e.key === 'Tab') trapTab(e);
      }}
    >
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-full max-w-2xl flex-col gap-2 rounded-card border border-border bg-raised p-4 text-text shadow-float outline-none">
        <h2 id={titleId} className="text-title font-semibold">Embed code</h2>
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Kind of embed</legend>
          {KINDS.map((k) => (
            <label key={k.value} className="flex items-start gap-2 text-body">
              <input type="radio" name={`${titleId}-kind`} checked={kind === k.value} onChange={() => { setKind(k.value); setStatus(null); }} className="mt-1" />
              <span>
                <span className="font-medium">{k.label}</span>
                <span className="block text-text-muted">{k.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {result.error ? (
          <p role="alert" className="rounded-field border border-danger bg-danger/10 px-2 py-1 text-body text-danger">Cannot embed this diagram: {result.error}.</p>
        ) : (
          <textarea
            readOnly
            value={result.code}
            aria-label="Embed code"
            spellCheck={false}
            onFocus={(e) => e.currentTarget.select()}
            className="h-40 w-full resize-y rounded-field border border-border-strong bg-panel p-2 font-mono text-small text-text"
          />
        )}
        <p className="text-small text-text-muted">{result.base && `The viewer is loaded from ${result.base}. `}The diagram is read-only there.</p>
        <p role="status" className={`min-h-5 text-body ${status?.kind === 'error' ? 'text-danger' : 'text-text-muted'}`}>{status?.text}</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => void copy()} disabled={!!result.error}>Copy code</Button>
        </div>
      </div>
    </div>
  );
}
