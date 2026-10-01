import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './controls';

/**
 * PWA update prompt: registers the service worker (production builds only) and shows a small non-blocking banner when a new
 * version has been downloaded. The user decides when to reload, so unsaved work is never discarded behind their back.
 * Inert in dev and under vitest: import.meta.env.PROD is false there, so the virtual module is never loaded.
 */
export function UpdatePrompt({ onShownChange }: { onShownChange?: (shown: boolean) => void } = {}) {
  const [apply, setApply] = useState<null | (() => void)>(null);
  const [dismissed, setDismissed] = useState(false);
  const titleId = useId();

  useEffect(() => {
    // Under the Tauri desktop shell there is no service worker (the build disables the PWA plugin); skip registration.
    if (!import.meta.env.PROD || !('serviceWorker' in navigator) || '__TAURI_INTERNALS__' in window) return;
    let cancelled = false;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const update = registerSW({
          onNeedRefresh: () => !cancelled && setApply(() => () => void update(true)),
        });
      })
      .catch(() => undefined); // offline-capability is an enhancement; never break the editor
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = !!apply && !dismissed;
  const report = useRef(onShownChange);
  report.current = onShownChange;
  // Lets the shell re-measure the free canvas area: the prompt is a bottom card (data-chrome) while it shows.
  useEffect(() => {
    report.current?.(shown);
  }, [shown]);

  if (!shown) return null;
  return (
    // In normal flow above the toolbar, so it can never cover the animation bar or schedule controls. Not modal: no focus is taken.
    <div
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-chrome="bottom"
      className="flex items-center justify-center gap-2 border-b border-border bg-raised px-3 py-1 text-body text-text"
    >
      <span id={titleId}>New version available</span>
      <Button variant="primary" onClick={apply}>
        Reload
      </Button>
      <Button variant="outline" onClick={() => setDismissed(true)}>Later</Button>
    </div>
  );
}
