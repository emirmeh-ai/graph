import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_REVISION_PATTERN, WASM_DIST_PATH, pwaOptions, stableWasmPlugin } from '../pwa.config';

type Hooks = {
  resolveId: (s: string) => string | null;
  load: (this: { emitFile: (f: unknown) => void }, id: string) => string | null;
  transform: (code: string, id: string) => string | null;
};

describe('PWA / wasm distribution contract', () => {
  it('emits the libavoid wasm under the stable, unhashed documented path', () => {
    expect(WASM_DIST_PATH).toBe('assets/libavoid.wasm');
    const hooks = stableWasmPlugin('/x/libavoid.wasm', () => new Uint8Array([0, 97, 115, 109])) as unknown as Hooks;
    const id = hooks.resolveId(String.raw`C:\x\node_modules\libavoid-js\dist\libavoid.wasm?url`);
    expect(id).toBeTruthy();
    expect(hooks.resolveId('./other.wasm?url')).toBeNull();
    const emitted: Array<{ fileName: string; type: string }> = [];
    const code = hooks.load.call({ emitFile: (f) => emitted.push(f as never) }, id!);
    expect(emitted).toEqual([expect.objectContaining({ type: 'asset', fileName: WASM_DIST_PATH })]);
    expect(code).toContain('"libavoid.wasm"');
    expect(code).toContain('import.meta.url');
  });

  it('stops Vite from emitting a second, hashed copy from the libavoid-js glue fallback', () => {
    const hooks = stableWasmPlugin('/x', () => new Uint8Array()) as unknown as Hooks;
    const glue = 'a=new URL("libavoid.wasm",import.meta.url).href;';
    const out = hooks.transform(glue, '/n/node_modules/libavoid-js/dist/index.js')!;
    expect(out).not.toContain('"libavoid.wasm"');
    expect(hooks.transform(glue, '/n/other.js')).toBeNull();
  });

  it('precaches the wasm with a content revision, hashed assets without one', () => {
    expect(pwaOptions.workbox?.dontCacheBustURLsMatching).toBe(NO_REVISION_PATTERN);
    expect(NO_REVISION_PATTERN.test('assets/libavoid.wasm')).toBe(false);
    expect(NO_REVISION_PATTERN.test('assets/mermaid-DghZRn6r.js')).toBe(true);
    expect(pwaOptions.workbox?.globPatterns?.join()).toMatch(/wasm/);
    expect(pwaOptions.workbox?.maximumFileSizeToCacheInBytes).toBeGreaterThan(5 * 1024 * 1024);
  });

  it('is prompt-for-update, installable, and every manifest icon exists', () => {
    expect(pwaOptions.registerType).toBe('prompt');
    expect(pwaOptions.manifest && pwaOptions.manifest.display).toBe('standalone');
    const manifestIcons = pwaOptions.manifest ? pwaOptions.manifest.icons : undefined;
    const icons = manifestIcons || [];
    expect(icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512')).toBe(true);
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const i of icons) expect(existsSync(new URL(`../public/${i.src}`, import.meta.url)), i.src).toBe(true);
  });

  it('has no runtime caching of other origins (no cross-origin requests)', () => {
    expect(pwaOptions.workbox?.runtimeCaching).toBeUndefined();
    const sw = readFileSync(new URL('../pwa.config.ts', import.meta.url), 'utf8');
    expect(sw).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
});
