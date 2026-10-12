import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { pwaOptions, stableWasmPlugin } from './pwa.config.ts';

const require = createRequire(import.meta.url);
// libavoid-js's package.json "exports" only maps ".", so the bare deep import
// 'libavoid-js/dist/libavoid.wasm' is blocked by Node/Vite's exports-field
// resolution. Resolve the package's exported entry point instead (which IS
// covered by "exports") and derive the wasm path from its directory, then
// alias the deep specifier to that resolved absolute path.
const libavoidWasmPath = path.join(path.dirname(require.resolve('libavoid-js')), 'libavoid.wasm');

// Content-Security-Policy for the built app. Build only: the dev server needs inline scripts and a websocket for HMR.
// 'wasm-unsafe-eval' is for libavoid's wasm; style-src allows inline styles because maxGraph and React set style attributes;
// the router worker is a same-origin module worker. Nothing may load from or connect to another origin.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
// Tauri CLI sets TAURI_ENV_PLATFORM for beforeDevCommand/beforeBuildCommand. The desktop shell has no service worker
// (the bundle is embedded in the binary), and Tauri's IPC needs `ipc:` / `http://ipc.localhost` in connect-src.
const desktop = Boolean(process.env.TAURI_ENV_PLATFORM);
const CSP_FINAL = desktop ? CSP.replace("connect-src 'self'", "connect-src 'self' ipc: http://ipc.localhost") : CSP;
const cspPlugin = {
  name: 'inject-csp',
  apply: 'build' as const,
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP_FINAL }, injectTo: 'head-prepend' as const }],
};

export default defineConfig({
  // The router runs in a module worker, which is bundled by a separate build that needs its own plugin instance.
  worker: { plugins: () => [stableWasmPlugin(process.env.LIBAVOID_WASM ?? libavoidWasmPath, readFileSync)] },
  plugins: [stableWasmPlugin(process.env.LIBAVOID_WASM ?? libavoidWasmPath, readFileSync), react(), tailwindcss(), cspPlugin, VitePWA({ ...pwaOptions, disable: desktop })],
  resolve: {
    alias: [
      // Node tests would otherwise pick svg2pdf's UMD build, which expects a global jsPDF.
      { find: /^svg2pdf.js$/, replacement: 'svg2pdf.js/dist/svg2pdf.es.min.js' },
      // See comment above: bypass libavoid-js's restrictive "exports" field for its wasm asset.
      // A RegExp (not a plain string) is required so this still matches when Vite
      // appends the '?url' query suffix to the specifier.
      { find: /^libavoid-js\/dist\/libavoid\.wasm/, replacement: libavoidWasmPath },
    ],
  },
  test: {
    include: ['test/**/*.test.ts'],
    // React's production build has no `act`; a shell with NODE_ENV=production would fail every UI test.
    env: { NODE_ENV: 'test' },
    // jsdom globals are installed by hand: vitest's own jsdom environment blocks node:fs.
    setupFiles: ['../packages/drawio/test/setup-dom.ts'],
  },
});
