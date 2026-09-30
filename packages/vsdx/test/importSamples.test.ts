import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importVsdx } from '../src/import';

const sample = (n: string) => new Uint8Array(readFileSync(join(import.meta.dirname, '..', '..', '..', 'fixtures', 'interop', 'vsdx-import', n)));
const labels = (xml: string) => Array.from(xml.matchAll(/ value="([^"]+)"/g)).map((m) => m[1]);

describe('Visio-authored samples (Apache POI test data)', () => {
  it('60489: masters, text and glued connectors come through', async () => {
    const r = await importVsdx(sample('60489.vsdx'));
    expect(r.pages).toHaveLength(1);
    const xml = r.pages[0].modelXml;
    expect(labels(xml)).toEqual(expect.arrayContaining(['Add webpages', 'Edit webpage', 'Submit Application']));
    expect((xml.match(/edge="1"/g) ?? []).length).toBe(15);
    // 11 connectors are glued to shapes at both ends; the other 4 branch off a connector and get a junction dot each.
    expect((xml.match(/ source="/g) ?? []).length).toBe(15);
    expect(xml.match(/id="je\d+[st]"/g) ?? []).toHaveLength(4);
    expect(r.warnings.join()).toMatch(/4 connectors branch from another connector/);
  });

  it('60973: four named pages, each a well-formed model', async () => {
    const r = await importVsdx(sample('60973.vsdx'));
    expect(r.pages.map((p) => p.name)).toEqual(['Structural', 'Physical', 'Logical', 'Rack']);
    for (const p of r.pages) expect(new DOMParser().parseFromString(p.modelXml, 'text/xml').getElementsByTagName('parsererror')).toHaveLength(0);
    expect(r.warnings.join()).toMatch(/pictures not imported/);
  });

  it.each(['test.vsdx', 'test_text_extraction.vsdx'])('%s imports', async (f) => {
    const r = await importVsdx(sample(f));
    expect(r.pages).toHaveLength(1);
    expect((r.pages[0].modelXml.match(/vertex="1"/g) ?? []).length).toBeGreaterThan(3);
  });
});
