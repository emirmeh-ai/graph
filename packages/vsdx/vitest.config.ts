import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // jsdom globals are installed by hand (see the drawio package): the exporter reads pages with DOMParser.
    setupFiles: ['../drawio/test/setup-dom.ts'],
    passWithNoTests: true,
  },
});
