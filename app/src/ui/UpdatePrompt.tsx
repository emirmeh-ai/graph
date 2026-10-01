import { useEffect, useId, useState } from 'react';
import { Button } from './controls';

/**
 * PWA update prompt: registers the service worker (production builds only) and shows a small non-blocking banner when a new
 * version has been downloaded. The user decides when to reload, so unsaved work is never discarded behind their back.
 * Inert in dev and under vitest: import.meta.env.PROD is false there, so the virtual module is never loaded.
 */
export function UpdatePrompt() {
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

  if (!apply || dismissed) return null;
  return (
    // In normal flow above the toolbar, so it can never cover the animation bar or schedule controls. Not modal: no focus is taken.
    <div
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="flex items-center justify-center gap-2 border-b border-blue-300 bg-blue-50 px-3 py-1 text-sm dark:border-blue-800 dark:bg-blue-950"
    >
      <span id={titleId}>New version available</span>
      <Button variant="primary" onClick={apply}>
        Reload
      </Button>
      <Button onClick={() => setDismissed(true)}>Later</Button>
    </div>
  );
}
