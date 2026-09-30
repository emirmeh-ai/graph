import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importVsdx } from '@graph/vsdx/import';
import { assertUsableTopology } from './interop-quality';

const dir = join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'vsdx-import');
const files = readdirSync(dir).filter((f) => f.endsWith('.vsdx'));

/**
 * Real Visio pages hold connectors with a free end (a plain line, an arrow pointing at nothing). draw.io keeps those as
 * edges with a terminal point and they never route; `assertUsableTopology` requires both ends attached, so they are
 * taken out for that check and counted, and the test proves the count is what the importer warned about.
 */
function withoutFreeEdges(xml: string): { xml: string; free: number } {
  // The importer's own output format: an edge is one <mxCell ... edge="1" ...>...</mxCell>, optionally inside an <object>.
  let free = 0;
  const edge = /<object\b[^>]*>\s*<mxCell\b[^>]*\bedge="1"[^>]*>[\s\S]*?<\/mxCell>\s*<\/object>|<mxCell\b[^>]*\bedge="1"[^>]*>[\s\S]*?<\/mxCell>/g;
  const out = xml.replace(edge, (m) => {
    if (/\ssource="/.test(m) && /\starget="/.test(m)) return m;
    free++;
    return '';
  });
  return { xml: out, free };
}

const count = (xml: string, re: RegExp) => (xml.match(re) ?? []).length;

describe('Visio-authored samples are usable topologies', { timeout: 180_000 }, () => {
  it('has the sample set', () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it.each(files)('%s', async (f) => {
    const r = await importVsdx(new Uint8Array(readFileSync(join(dir, f))));
    expect(r.pages.length).toBeGreaterThan(0);
    let free = 0;
    let edges = 0;
    let routable = 0;
    for (const p of r.pages) {
      // The engine saves a newline inside an attribute as a raw LF, which the diff cannot compare with the entity the importer writes
      // (a pre-existing engine quirk, see p4-status). Multi-line labels are compared as one line here.
      const cleaned = withoutFreeEdges(p.modelXml.replace(/&#xa;/g, " "));
      free += cleaned.free;
      const v = count(cleaned.xml, /vertex="1"/g);
      const e = count(cleaned.xml, /edge="1"/g);
      edges += e;
      // Visio drawings overlap on purpose (frames behind shapes, stacked stencils), so the sibling-overlap check is off.
      const rep = await assertUsableTopology(cleaned.xml, { expected: { vertices: v, edges: e }, allowOverlap: true });
      routable += rep.routable;
    }
    const warned = /(\d+) connectors? (?:is|are) not attached/.exec(r.warnings.join('\n'));
    expect(free).toBe(warned ? Number(warned[1]) : 0);
    if (f === '60489.vsdx') {
      expect(edges).toBe(15);
      expect(routable).toBeGreaterThan(0);
    }
    if (f === '60973.vsdx') expect(r.pages.map((p) => p.name)).toEqual(['Structural', 'Physical', 'Logical', 'Rack']);
  });
});
