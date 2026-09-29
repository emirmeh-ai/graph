import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const require = createRequire(import.meta.url);
// libavoid-js's package.json "exports" only maps ".", so the bare deep import
// 'libavoid-js/dist/libavoid.wasm' is blocked by Node/Vite's exports-field
// resolution. Resolve the package's exported entry point instead (which IS
// covered by "exports") and derive the wasm path from its directory, then
// alias the deep specifier to that resolved absolute path.
const libavoidWasmPath = path.join(path.dirname(require.resolve('libavoid-js')), 'libavoid.wasm');

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
    // jsdom globals are installed by hand: vitest's own jsdom environment blocks node:fs.
    setupFiles: ['../packages/drawio/test/setup-dom.ts'],
  },
});
