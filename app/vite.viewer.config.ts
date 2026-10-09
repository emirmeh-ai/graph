import { createRequire } from 'node:module';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { stableWasmPlugin } from './pwa.config.ts';

/**
 * Build of the embed viewer, separate from the editor (`vite.config.ts`). Output goes to `dist-viewer/`:
 *
 *   vite build -c vite.viewer.config.ts --mode lib    ->  graph-viewer.js   (IIFE, registers <graph-viewer>)
 *   vite build -c vite.viewer.config.ts --mode page   ->  viewer.html + assets + service worker (the iframe page)
 *
 * Run them in that order (`npm run build:viewer`): the lib pass empties the directory, the page pass adds to it.
 * Neither pass includes the editor UI, React, jsPDF, mermaid or the icon packs. ELK is replaced by a stub.
 */
const require = createRequire(import.meta.url);
const libavoidWasmPath = path.join(path.dirname(require.resolve('libavoid-js')), 'libavoid.wasm');

// The page may download a diagram from any http(s) origin (the server must allow it by CORS); nothing else leaves the origin.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  'connect-src https: http:',
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const elkStub = path.resolve(import.meta.dirname, 'src/viewer/stubs/elk.ts');
const wasm = () => stableWasmPlugin(process.env.LIBAVOID_WASM ?? libavoidWasmPath, readFileSync);

export default defineConfig(({ mode }) => {
  const lib = mode === 'lib';
  return {
    base: './',
    publicDir: lib ? false : 'public',
    resolve: {
      alias: [
        { find: /^elkjs\/lib\/elk\.bundled\.js$/, replacement: elkStub },
        { find: /^libavoid-js\/dist\/libavoid\.wasm/, replacement: libavoidWasmPath },
      ],
    },
    // A stable name for the routing worker: `<graph-viewer>` looks for it beside graph-viewer.js (the hashed name is not known to
    // the host page). The service worker still revisions it (see dontCacheBustURLsMatching).
    worker: { plugins: () => [wasm()], rollupOptions: { output: { entryFileNames: 'assets/router.worker.js' } } },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir: 'dist-viewer',
      emptyOutDir: lib,
      target: 'es2022',
      ...(lib
        ? { lib: { entry: path.resolve(import.meta.dirname, 'src/viewer/element.ts'), formats: ['iife' as const], name: 'GraphViewer', fileName: () => 'graph-viewer.js' } }
        : { rollupOptions: { input: path.resolve(import.meta.dirname, 'viewer.html') } }),
    },
    plugins: lib
      ? [wasm()]
      : [
          wasm(),
          {
            name: 'inject-viewer-csp',
            apply: 'build' as const,
            transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const }],
          },
          VitePWA({
            registerType: 'autoUpdate',
            injectRegister: false,
            manifest: false,
            workbox: {
              // The page, its script, the router worker and wasm, plus the IIFE bundle from the lib pass in the same directory.
              globPatterns: ['**/*.{js,css,html,wasm,svg}'],
              maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
              navigateFallback: 'viewer.html',
              // The worker's scope is its own folder. Without this, any other page served from that folder (a host page, a diagram link) would be answered with the viewer.
              navigateFallbackAllowlist: [/\/viewer\.html(?:[?#]|$)/],
              cleanupOutdatedCaches: true,
              clientsClaim: true,
              dontCacheBustURLsMatching: /^assets\/(?!libavoid\.wasm$|router\.worker\.js$)/,
            },
            devOptions: { enabled: false },
          }),
        ],
  };
});
