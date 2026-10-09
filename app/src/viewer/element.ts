import { resolveWorkerUrl } from './input';
import { Viewer, VIEWER_CSS } from './viewer';

/** Where this script came from, read while it loads (`document.currentScript` is empty afterwards). */
const SCRIPT_URL = typeof document !== 'undefined' && document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : '';

/**
 * `<graph-viewer src="diagram.drawio">` or `<graph-viewer data="<mxfile>...">`. Attributes: `src` (http, https or relative URL),
 * `data` (the diagram text, at most 1 MiB; wins over `src` when both are set), `page` (0-based), `theme` (`light` or `dark`).
 * Edges without stored waypoints are routed by a module worker, which must be same-origin with the host page: `worker-src` names it
 * (read when the element connects); without the attribute it is looked for beside this script (`assets/router.worker.js`). Cross-origin
 * or missing: those edges stay unrouted (the iframe page routes them). libavoid.wasm is found beside the worker file.
 * The viewer lives in a shadow root, so page styles do not reach it. Events: `graph-viewer-error` (detail.message).
 */
export class GraphViewerElement extends HTMLElement {
  static readonly observedAttributes = ['src', 'data', 'page', 'theme'];
  private viewer?: Viewer;

  get scene(): number {
    return this.viewer?.sceneIndex ?? 0;
  }

  set scene(index: number) {
    this.viewer?.goTo(Number(index));
  }

  play(): void {
    this.viewer?.play();
  }

  pause(): void {
    this.viewer?.pause();
  }

  next(): void {
    this.viewer?.next();
  }

  prev(): void {
    this.viewer?.prev();
  }

  connectedCallback(): void {
    if (this.viewer) return;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    // A constructed stylesheet is not blocked by a host page's style-src; the style element is the fallback.
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(VIEWER_CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = VIEWER_CSS;
      shadow.appendChild(style);
    }
    const workerUrl = resolveWorkerUrl(this.getAttribute('worker-src'), SCRIPT_URL, this.ownerDocument.baseURI, this.ownerDocument.location?.origin ?? '');
    this.viewer = new Viewer(shadow, {
      ...(workerUrl ? { workerUrl } : { routing: false }),
      theme: this.getAttribute('theme') === 'dark' ? 'dark' : 'light',
      onError: (message) => this.dispatchEvent(new (this.ownerDocument.defaultView ?? window).CustomEvent('graph-viewer-error', { detail: { message }, bubbles: true, composed: true })),
    });
    this.reload();
  }

  disconnectedCallback(): void {
    this.viewer?.destroy();
    this.viewer = undefined;
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    if (old === value || !this.viewer) return;
    if (name === 'theme') this.viewer.engine.setTheme(value === 'dark' ? 'dark' : 'light');
    else this.reload();
  }

  private reload(): void {
    const viewer = this.viewer;
    if (!viewer) return;
    const page = Number.parseInt(this.getAttribute('page') ?? '0', 10) || 0;
    const data = this.getAttribute('data');
    if (data !== null) void viewer.loadInline(data, page);
    else if (this.hasAttribute('src')) void viewer.loadSrc(this.getAttribute('src'), page);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('graph-viewer')) customElements.define('graph-viewer', GraphViewerElement);
