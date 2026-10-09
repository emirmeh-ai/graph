import { Viewer, VIEWER_CSS } from './viewer';
import { allowedOrigins, parseMessage } from './input';

/**
 * The iframe page: `viewer.html?src=diagram.drawio` loads a file; a parent page can also send `postMessage` commands
 * (see parseMessage for the exact shapes). Messages are accepted only from the parent window and only from an allowed origin:
 * this page's own, plus each exact origin listed in `?origin=`. Other `?` options: `page`, `theme` (`light` or `dark`).
 */
export function startFrame(doc: Document = document, win: Window = window): Viewer {
  const style = doc.createElement('style');
  style.textContent = `${VIEWER_CSS}\nhtml, body { margin: 0; height: 100%; } body { position: relative; } .gv { position: fixed; }`;
  doc.head.appendChild(style);

  const params = new URLSearchParams(win.location.search);
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const viewer = new Viewer(doc.body, { theme, base: win.location.href });
  const page = Number.parseInt(params.get('page') ?? '0', 10) || 0;
  const origins = allowedOrigins(win.location.search, win.location.origin);

  const src = params.get('src');
  if (src !== null) void viewer.loadSrc(src, page);

  win.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== win.parent || e.source === win) return;
    if (!origins.includes(e.origin)) return;
    const msg = parseMessage(e.data);
    if (!msg) return;
    switch (msg.type) {
      case 'graph-viewer:load':
        if (msg.data !== undefined) void viewer.loadText(msg.data, msg.page ?? 0);
        else void viewer.loadSrc(msg.src, msg.page ?? 0);
        break;
      case 'graph-viewer:scene':
        viewer.goTo(msg.index);
        break;
      case 'graph-viewer:play':
        viewer.play();
        break;
      case 'graph-viewer:pause':
        viewer.pause();
        break;
    }
  });

  // Tell the parent the page is ready, but only to origins the embedder named; never with a wildcard target.
  if (win.parent !== win) for (const o of origins) if (o !== win.location.origin) win.parent.postMessage({ type: 'graph-viewer:ready' }, o);
  return viewer;
}

if (typeof document !== 'undefined' && document.querySelector('meta[name="graph-viewer-frame"]')) {
  startFrame();
  // Offline after the first visit: the service worker precaches this page, its script and the router. Production builds only.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => undefined);
  }
}
