import { useEffect, useState } from 'react';

/**
 * PWA update prompt: registers the service worker (production builds only) and shows a small non-blocking banner when a new
 * version has been downloaded. The user decides when to reload, so unsaved work is never discarded behind their back.
 * Inert in dev and under vitest: import.meta.env.PROD is false there, so the virtual module is never loaded.
 */
export function UpdatePrompt() {
  const [apply, setApply] = useState<null | (() => void)>(null);
  const [dismissed, setDismissed] = useState(false);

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
    <div
      role="status"
      className="fixed bottom-3 right-3 z-50 flex items-center gap-2 rounded border border-slate-300 bg-white px-3 py-2 text-sm shadow-lg dark:border-slate-600 dark:bg-slate-800"
    >
      <span>New version available</span>
      <button type="button" onClick={apply} className="rounded bg-blue-600 px-3 py-1 text-sm text-white">
        Reload
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss"
        className="rounded px-2 py-1 text-sm hover:bg-slate-200 dark:hover:bg-slate-700"
      >
        Later
      </button>
    </div>
  );
}
