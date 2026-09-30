import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectImporter, importerById } from '../src/interop/registry';
import { sanitizeSvg } from '../src/interop/vsdx';
import { assertUsableTopology } from './interop-quality';

const fixtures = join(import.meta.dirname, '..', '..', 'fixtures', 'interop');
const golden = new Uint8Array(readFileSync(join(fixtures, 'vsdx', 'nested-groups.vsdx')));

describe('vsdx importer in the registry', { timeout: 60_000 }, () => {
  it('is found by content and by extension, and loads lazily', async () => {
    const head = String.fromCharCode(...golden.subarray(0, 64));
    expect(detectImporter('x.vsdx', head)?.id).toBe('vsdx');
    expect(importerById('vsdx').binary).toBe(true);
    const importer = await importerById('vsdx').load();
    expect(typeof importer.import).toBe('function');
  });

  it('imports our own export as two pages that are usable topologies', async () => {
    const importer = await importerById('vsdx').load();
    const out = await importer.import({ name: 'nested-groups.vsdx', bytes: golden });
    expect(out.pages.map((p) => p.name)).toEqual(['Nested', 'Second']);
    // The engine writes a newline inside an attribute as a raw LF (pre-existing), which the diff cannot compare with the entity.
    const first = out.pages[0].modelXml.replace(/&#xa;/g, " ");
    const count = (re: RegExp) => (first.match(re) ?? []).length;
    const r = await assertUsableTopology(first, { expected: { vertices: count(/vertex="1"/g), edges: count(/edge="1"/g) }, allowOverlap: true });
    expect(r.vertices).toBe(6);
    expect(r.edges).toBe(2);
  });

  it('needs bytes', async () => {
    const importer = await importerById('vsdx').load();
    await expect(importer.import({ name: 'x.vsdx', text: 'PK' })).rejects.toThrow(/contents/);
  });

  it('rejects a file that is not a Visio package with a message, not a crash', async () => {
    const importer = await importerById('vsdx').load();
    await expect(importer.import({ name: 'x.vsdx', bytes: new TextEncoder().encode('hello') })).rejects.toThrow(/not a \.vsdx/i);
  });
});

describe('SVG sanitiser', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><path d="M0 0L10 10" fill="#FF0000" stroke="none" stroke-width="1"/></svg>';

  it('keeps a plain path drawing', () => {
    const out = sanitizeSvg(ok);
    expect(out).toContain('<path');
    expect(out).toContain('d="M0 0L10 10"');
    expect(out).toContain('xmlns=');
  });

  it.each([
    ['script', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><path d="M0 0"/></svg>', /script|alert/i],
    ['event handler', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M0 0" onclick="alert(1)"/></svg>', /onload|onclick|alert/i],
    ['foreignObject', '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject><path d="M0 0"/></svg>', /foreignObject|<div/i],
    ['external image', '<svg xmlns="http://www.w3.org/2000/svg"><image href="http://evil/x.png"/><path d="M0 0"/></svg>', /image|evil/i],
    ['link', '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>', /javascript|<a/i],
    ['style url', '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0" style="fill:url(http://evil/)"/></svg>', /style|evil/i],
  ])('strips %s', (_n, dirty, forbidden) => {
    const out = sanitizeSvg(dirty);
    // A dropped wrapper (a link) takes its content with it, so an empty result is fine; what is left is only the path.
    if (out) expect(out).toContain('<path');
    expect(out).not.toMatch(forbidden);
  });

  it('refuses something with no path in it', () => {
    expect(sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>')).toBe('');
  });
});
