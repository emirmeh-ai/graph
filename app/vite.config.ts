import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Node tests would otherwise pick svg2pdf's UMD build, which expects a global jsPDF.
    alias: [{ find: /^svg2pdf.js$/, replacement: 'svg2pdf.js/dist/svg2pdf.es.min.js' }],
  },
  test: {
    include: ['test/**/*.test.ts'],
    // jsdom globals are installed by hand: vitest's own jsdom environment blocks node:fs.
    setupFiles: ['../packages/drawio/test/setup-dom.ts'],
  },
});
