import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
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

const attr = (e: Element, n: string) => e.getAttribute(n) ?? '';
const xml = (bytes: Uint8Array, path: string, z: Record<string, Uint8Array>) => new DOMParser().parseFromString(strFromU8(z[path]), 'text/xml');

/**
 * What the Visio file itself says, read straight from the package and not from the importer's output: per drawable page
 * the number of 1-D shapes (connectors: they carry BeginX and EndX) and how many of them are glued at both ends
 * (a Connect from BeginX and one from EndX).
 */
function rawPages(bytes: Uint8Array): { oneD: number; glued: number }[] {
  const z = unzipSync(bytes);
  const pagesDoc = xml(bytes, 'visio/pages/pages.xml', z);
  const rels = new Map([...xml(bytes, 'visio/pages/_rels/pages.xml.rels', z).getElementsByTagName('Relationship')].map((r) => [attr(r, 'Id'), attr(r, 'Target')]));
  const out: { oneD: number; glued: number }[] = [];
  for (const p of pagesDoc.getElementsByTagName('Page')) {
    if (p.getAttribute('Background') === '1') continue;
    const rel = [...p.children].find((c) => (c.localName || c.tagName) === 'Rel');
    const target = rels.get(rel?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? rel?.getAttribute('r:id') ?? '');
    if (!target) continue;
    const d = xml(bytes, `visio/pages/${target}`, z);
    const has = (s: Element, n: string) => [...s.children].some((c) => c.tagName === 'Cell' && c.getAttribute('N') === n);
    const oneD = [...d.getElementsByTagName('Shape')].filter((s) => has(s, 'BeginX') && has(s, 'EndX')).map((s) => attr(s, 'ID'));
    const ends = new Map<string, Set<string>>();
    for (const c of d.getElementsByTagName('Connect')) {
      const cell = attr(c, 'FromCell');
      if (cell === 'BeginX' || cell === 'EndX') ends.set(attr(c, 'FromSheet'), (ends.get(attr(c, 'FromSheet')) ?? new Set()).add(cell));
    }
    out.push({ oneD: oneD.length, glued: oneD.filter((id) => ends.get(id)?.size === 2).length });
  }
  return out;
}

const countCells = (modelXml: string, kind: 'vertex' | 'edge') =>
  [...new DOMParser().parseFromString(modelXml, 'text/xml').getElementsByTagName('mxCell')].filter((c) => c.getAttribute(kind) === '1').length;

/** Edges the router cannot make a path for, found by these samples (see p4-status, "Code review fixes"). */
const KNOWN_DEGENERATE: Record<string, string[]> = {
  // A connector glued to the same 1 px tall shape at both ends: the router returns a single point.
  '60973.vsdx': ['e179'],
};

describe('Visio-authored samples are usable topologies', { timeout: 180_000 }, () => {
  it('has the sample set', () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it.each(files)('%s', async (f) => {
    const bytes = new Uint8Array(readFileSync(join(dir, f)));
    const r = await importVsdx(bytes);
    const raw = rawPages(bytes);
    expect(r.pages.length, 'one page per drawable page in the package').toBe(raw.length);
    let free = 0;
    let glued = 0;
    let routable = 0;
    let containerEdges = 0;
    const degenerate: string[] = [];
    for (const [i, p] of r.pages.entries()) {
      // The importer's edge cells match the package's 1-D shapes one for one, and the attached ones match the glued ones.
      expect(countCells(p.modelXml, 'edge'), `${p.name}: edge cells vs 1-D shapes in the package`).toBe(raw[i].oneD);
      // The engine saves a newline inside an attribute as a raw LF, which the diff cannot compare with the entity the importer writes
      // (a pre-existing engine quirk, see p4-status). Multi-line labels are compared as one line here.
      const cleaned = withoutFreeEdges(p.modelXml.replace(/&#xa;/g, " "));
      free += cleaned.free;
      glued += raw[i].glued;
      expect(cleaned.free, `${p.name}: unattached connectors vs the package`).toBe(raw[i].oneD - raw[i].glued);
      // Visio drawings overlap on purpose (frames behind shapes, stacked stencils), so the sibling-overlap check is off.
      const rep = await assertUsableTopology(cleaned.xml, {
        expected: { vertices: countCells(cleaned.xml, 'vertex'), edges: raw[i].glued },
        allowOverlap: true,
        knownDegenerate: KNOWN_DEGENERATE[f],
      });
      routable += rep.routable;
      containerEdges += rep.containerEdges;
      degenerate.push(...rep.degenerate);
    }
    // The importer's own warning is exactly the number of connectors the package leaves loose (and absent when there are none).
    const warned = /(\d+) connectors? (?:is|are) not attached/.exec(r.warnings.join('\n'));
    expect(warned ? Number(warned[1]) : 0).toBe(free);
    expect(degenerate.sort()).toEqual([...(KNOWN_DEGENERATE[f] ?? [])].sort());
    if (glued > 0) {
      expect(routable, 'a diagram with glued connectors has routable edges').toBeGreaterThan(0);
      expect(routable + containerEdges, 'every glued connector is routable or ends on a container').toBe(glued);
    } else {
      expect(routable).toBe(0);
    }
    if (f === '60489.vsdx') expect(glued).toBe(15);
    if (f === '60973.vsdx') expect(r.pages.map((p) => p.name)).toEqual(['Structural', 'Physical', 'Logical', 'Rack']);
  });
});
