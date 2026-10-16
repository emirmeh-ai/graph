import type { Plugin } from 'vite';
import type { VitePWAOptions } from 'vite-plugin-pwa';

/**
 * Stable, unhashed dist path of the libavoid wasm. libavoid is LGPL-2.1: a user must be able to drop a rebuilt wasm over
 * this file in any distribution (see docs/decisions/p5-wasm-replace.md). The service worker precaches it by content
 * revision (not by filename), so a replaced file is picked up on the next SW update.
 */
export const WASM_DIST_PATH = 'assets/libavoid.wasm';

/** Workbox: files matching this are precached without a revision (their name is already a content hash). Everything under
 * assets/ is Vite-hashed except the libavoid wasm, which must get a content revision. */
export const NO_REVISION_PATTERN = /^assets\/(?!libavoid\.wasm$)/;

const VIRTUAL_ID = '\u0000stable-libavoid-wasm';
const GLUE_FALLBACK = 'new URL("libavoid.wasm",import.meta.url)';

/**
 * Build-only plugin: Vite hashes every imported asset and gives no hook to opt one out, so the libavoid wasm
 * (`import ... from 'libavoid-js/dist/libavoid.wasm?url'`) is emitted here under its stable name instead. The module's
 * default export is a URL resolved against the importing chunk, so it works from the router worker.
 * Dev keeps Vite's own ?url handling.
 */
export function stableWasmPlugin(wasmPath: string, readFile: (p: string) => Uint8Array): Plugin {
  return {
    name: 'stable-libavoid-wasm',
    apply: 'build',
    enforce: 'pre',
    resolveId(source) {
      return /libavoid\.wasm\?url$/.test(source.replaceAll('\\', '/')) ? VIRTUAL_ID : null;
    },
    // libavoid-js's glue has a dead-code fallback `new URL("libavoid.wasm", import.meta.url)` that Vite would turn into a
    // second, hashed copy of the wasm. Splitting the literal keeps Vite from emitting it; at runtime it resolves to the
    // same stable file.
    transform(code, id) {
      if (!/libavoid-js[\\/]dist[\\/]index\.js$/.test(id) || !code.includes(GLUE_FALLBACK)) return null;
      return code.replaceAll(GLUE_FALLBACK, 'new URL("libavoid"+".wasm",import.meta.url)');
    },
    load(id) {
      if (id !== VIRTUAL_ID) return null;
      this.emitFile({ type: 'asset', fileName: WASM_DIST_PATH, source: readFile(wasmPath) });
      return `export default new URL(${JSON.stringify(WASM_DIST_PATH.split('/').pop())}, import.meta.url).href;`;
    },
  };
}

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  // Registration is done by src/ui/UpdatePrompt.tsx through virtual:pwa-register (no auto-injected script).
  injectRegister: false,
  manifest: {
    name: 'Graph',
    short_name: 'Graph',
    description: 'Offline-first diagram editor with orthogonal routing and animated flows',
    start_url: '.',
    scope: '.',
    display: 'standalone',
    background_color: '#0c1413',
    theme_color: '#0c1413',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  },
  workbox: {
    // Everything the build emits: app chunks, lazy chunks (mermaid, ...), the router worker, css, wasm, icons.
    globPatterns: ['**/*.{js,css,html,wasm,svg,png,ico,json,woff,woff2,webmanifest}'],
    // The embed viewer (dist/viewer/) is a second app with its own service worker; the editor must not precache or answer for it.
    globIgnores: ['viewer/**'],
    maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
    navigateFallback: 'index.html',
    navigateFallbackDenylist: [/^\/licenses\//, /^\/healthz$/, /^\/viewer\//],
    cleanupOutdatedCaches: true,
    // Take control on first activation so the very first session is already offline-capable. skipWaiting stays off (prompt mode):
    // an updated worker waits until the user clicks Reload.
    clientsClaim: true,
    dontCacheBustURLsMatching: NO_REVISION_PATTERN,
    // No runtime caching rules on purpose: the app makes no cross-origin requests.
  },
  devOptions: { enabled: false },
};
