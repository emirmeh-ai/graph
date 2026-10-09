import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Builds the viewer (both passes of vite.viewer.config.ts) into a temp directory and checks the result: the size budget, what
 * is left out, and that the service worker precaches everything the iframe page needs to open with no network.
 *
 * SIZE BUDGET. Measured on 2026-10-09 (gzip level 9 of the minified IIFE `graph-viewer.js`): 163,462 bytes. The budget is that
 * plus about 15 percent, rounded: 188,000 bytes. Raise it only on purpose and record the new measurement in
 * docs/decisions/p3-status.md. The router worker (about 18 KB gzip) and libavoid.wasm (about 184 KB gzip) are fetched only when a
 * diagram has edges without stored waypoints, so they are not in the budget.
 */
const BUDGET_GZIP_BYTES = 188_000;

const out = mkdtempSync(join(tmpdir(), 'graph-viewer-build-'));
const gz = (p: string) => gzipSync(readFileSync(join(out, p)), { level: 9 }).length;
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name]));

beforeAll(async () => {
  const common = { configFile: join(import.meta.dirname, '..', 'vite.viewer.config.ts'), root: join(import.meta.dirname, '..'), logLevel: 'silent' as const };
  await build({ ...common, mode: 'lib', build: { outDir: out, emptyOutDir: true } });
  await build({ ...common, mode: 'page', build: { outDir: out, emptyOutDir: false } });
}, 180_000);

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('viewer build: size', () => {
  it('the IIFE bundle is within the gzip budget', () => {
    const size = gz('graph-viewer.js');
    console.log(`graph-viewer.js gzip: ${size} bytes (budget ${BUDGET_GZIP_BYTES})`);
    expect(size).toBeGreaterThan(20_000); // a near-empty bundle means the build is broken, not small
    expect(size).toBeLessThanOrEqual(BUDGET_GZIP_BYTES);
  });

  it('the iframe page entry script is within the same budget', () => {
    const entry = readdirSync(join(out, 'assets')).find((f) => /^viewer-.*\.js$/.test(f));
    expect(entry).toBeTruthy();
    expect(gz(`assets/${entry}`)).toBeLessThanOrEqual(BUDGET_GZIP_BYTES);
  });

  it('leaves out the editor, ELK, mermaid and PDF code', () => {
    const files = walk(out);
    const js = files.filter((f) => f.endsWith('.js') && !f.startsWith('workbox') && !f.includes('workbox-'));
    for (const f of js) {
      const text = readFileSync(join(out, f), 'utf8');
      expect(text, f).not.toMatch(/org\.eclipse\.elk|mermaid|jsPDF|react-dom/);
    }
    expect(files.some((f) => /^assets\/elk-.*\.js$/.test(f) && gz(f) > 1000)).toBe(false);
  });
});

describe('viewer build: output', () => {
  it('writes the library bundle and the page into one directory, not into dist/', () => {
    expect(existsSync(join(out, 'graph-viewer.js'))).toBe(true);
    expect(existsSync(join(out, 'viewer.html'))).toBe(true);
    expect(existsSync(join(out, 'sw.js'))).toBe(true);
    expect(readFileSync(join(import.meta.dirname, '..', 'vite.viewer.config.ts'), 'utf8')).toContain("outDir: 'dist-viewer'");
  });

  it('the IIFE registers the element and takes no part in the global scope beyond its name', () => {
    const text = readFileSync(join(out, 'graph-viewer.js'), 'utf8');
    expect(text).toContain('graph-viewer');
    expect(text.startsWith('var GraphViewer=') || text.startsWith('(function')).toBe(true);
  });

  it('the page carries a CSP that allows only its own scripts and no inline script', () => {
    const html = readFileSync(join(out, 'viewer.html'), 'utf8');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1]?.replaceAll('&#39;', "'") ?? '';
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>\s*\S/);
  });
});

describe('viewer build: offline after the first load', () => {
  // The generated worker keeps its precache manifest inside an escaped JSON string.
  const readSw = () => readFileSync(join(out, 'sw.js'), 'utf8').replaceAll('\\"', '"');
  const precached = () => [...readSw().matchAll(/"url":\s*"([^"]+)"/g)].map((m) => m[1]!);

  it('precaches the page, its scripts, the router worker and the wasm', () => {
    const urls = precached();
    for (const needle of [/^viewer\.html$/, /^graph-viewer\.js$/, /^assets\/viewer-.*\.js$/, /^assets\/router\.worker\.js$/, /^assets\/libavoid\.wasm$/]) {
      expect(urls.some((u) => needle.test(u)), String(needle)).toBe(true);
    }
  });

  it('every precached file exists in the build', () => {
    for (const u of precached()) expect(existsSync(join(out, u)), u).toBe(true);
  });

  it('falls back to the viewer page, has no runtime caching and names no other origin', () => {
    const sw = readSw();
    expect(sw).toContain('viewer.html');
    expect(sw).not.toMatch(/registerRoute\([^)]*https?:/);
    expect(sw.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/https?:\/\/(?!www\.w3\.org)[a-z0-9-]+\.[a-z]{2,}/i);
  });

  it('only answers viewer.html navigations, so other pages in its folder are left alone', () => {
    const sw = readSw();
    const m = sw.match(/allowlist:\s*\[\s*(\/.+?\/)\s*\]/);
    expect(m, 'navigation allowlist missing from sw.js').not.toBeNull();
    const re = new RegExp(m![1].slice(1, -1));
    expect(re.test('/viewer.html')).toBe(true);
    expect(re.test('/viewer.html?src=a.drawio&page=2')).toBe(true);
    expect(re.test('/host.html')).toBe(false);
    expect(re.test('/diagram.drawio')).toBe(false);
    expect(re.test('/viewer.html.evil')).toBe(false);
  });

  it('the router worker has a stable name beside graph-viewer.js (the element finds it there) and a content revision', () => {
    expect(existsSync(join(out, 'assets', 'router.worker.js'))).toBe(true);
    expect(readSw()).toMatch(/"url":\s*"assets\/router\.worker\.js",\s*"revision":\s*"[0-9a-f]{32}"/);
  });

  it('the wasm keeps a content revision so a replaced file is picked up (LGPL: see p5-wasm-replace.md)', () => {
    const sw = readSw();
    expect(sw).toMatch(/"url":\s*"assets\/libavoid\.wasm",\s*"revision":\s*"[0-9a-f]{32}"/);
  });
});
