/**
 * Installs jsdom's browser globals into a Node-environment test run. Used instead of vitest's
 * `environment: 'jsdom'`, which runs tests through the browser transform and blocks `node:fs`
 * (needed to read fixtures).
 */
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const win = dom.window as unknown as Record<string, unknown>;

for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (key in globalThis && key !== 'navigator') continue;
  try {
    Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
  } catch {
    // Non-configurable globals (e.g. `undefined`) are skipped.
  }
}
Object.defineProperty(globalThis, 'window', { value: dom.window, configurable: true });
Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
