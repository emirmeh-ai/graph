/**
 * Our own export, imported again, must give the diagram back: labels, attributes, topology (parents, sources, targets)
 * and geometry within 1 px. What is allowed to differ, and why:
 *  - edge paths: the importer hands routing to libavoid, so waypoints are dropped and the edge preset keys change;
 *  - page position: the exporter re-bases the drawing to a 20 px margin, so top-level boxes move by one common offset;
 *  - layer ids and default layer names: Visio layers carry neither our ids nor an unnamed layer's name;
 *  - HTML labels: the export flattens them to text, so `a<br>b` comes back as `a` newline `b`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize, semanticDiff, type Diagnostic, type NormalizedCell } from '@graph/drawio/diff';
import { parseDrawioFile } from '@graph/drawio';
import { exportVsdx } from '../src/export';
import { importVsdx } from '../src/import';

const fixtures = join(import.meta.dirname, '..', '..', '..', 'fixtures');
const FILES = ['interop/vsdx/nested-groups.drawio', 'network-datacenter.drawio', 'multipage-compressed.drawio'];
const PRESET_KEYS = new Set(['edgeStyle', 'rounded', 'jettySize', 'orthogonalLoop', 'libavoid', 'curved', 'elbow']);

const flatten = (label: string) => label.replace(/<br\s*\/?>/gi, '\n').replace(/&#xa;/g, '\n').replace(/<[^>]+>/g, '');
const isLayer = (c: NormalizedCell) => !c.vertex && !c.edge && c.parent === '0';

/** The layer name a cell belongs to, found by walking parents. */
function layerName(cells: Map<string, NormalizedCell>, c: NormalizedCell): string {
  let cur: NormalizedCell | undefined = c;
  while (cur && !isLayer(cur)) cur = cur.parent ? cells.get(cur.parent) : undefined;
  return cur && cur.label !== 'Layer 1' ? cur.label : '';
}

describe.each(FILES)('round trip %s', (file) => {
  it('gives back labels, attributes, topology and geometry', async () => {
    const text = readFileSync(join(fixtures, file), 'utf8');
    const source = await parseDrawioFile(text);
    const exported = await exportVsdx({ name: 'rt', drawio: text, now: new Date(0) });
    const back = await importVsdx(exported.bytes);
    expect(back.pages.map((p) => p.name)).toEqual(source.pages.map((p, i) => p.name || `Page-${i + 1}`));
    expect(back.warnings.filter((w) => !/attached|branch/.test(w))).toEqual([]);

    for (const [i, src] of source.pages.entries()) {
      const before = normalize(src.modelXml);
      const after = normalize(back.pages[i].modelXml);
      const layers = (m: Map<string, NormalizedCell>) => [...m.values()].filter(isLayer).map((c) => [c.label === 'Layer 1' ? '' : c.label, c.extra.visible ?? '1']);
      expect(layers(after), 'layers by name and visibility').toEqual(layers(before));

      // One common shift for the whole page, from the first top-level vertex.
      const top = (m: Map<string, NormalizedCell>) => [...m.values()].filter((c) => c.vertex && isLayer(m.get(c.parent ?? '')!));
      const first = top(before)[0];
      const dx = after.get(first.id)!.geometry!.x - first.geometry!.x;
      const dy = after.get(first.id)!.geometry!.y - first.geometry!.y;

      const kept = semanticDiff(src.modelXml, back.pages[i].modelXml).filter((d: Diagnostic) => {
        const a = before.get(d.cellId);
        const b = after.get(d.cellId);
        const cell = a ?? b;
        if (!cell) return true;
        if (isLayer(cell)) return false; // ids and default names: compared by name above
        if (d.kind === 'waypoints' || d.kind === 'geo-extra') return !cell.edge;
        if (d.kind === 'style' && cell.edge) return !PRESET_KEYS.has(d.detail.split(':')[0]);
        if (d.kind === 'label') return flatten(a!.label) !== flatten(b!.label);
        if (d.kind === 'parent') return !(isLayer(before.get(a!.parent ?? '') ?? a!) && layerName(before, a!) === layerName(after, b!));
        if (d.kind === 'geometry') {
          const ga = a!.geometry!;
          const gb = b!.geometry!;
          const off = isLayer(before.get(a!.parent ?? '')!) ? { x: dx, y: dy } : { x: 0, y: 0 };
          return Math.abs(gb.x - ga.x - off.x) > 1 || Math.abs(gb.y - ga.y - off.y) > 1 || Math.abs(gb.width - ga.width) > 1 || Math.abs(gb.height - ga.height) > 1;
        }
        return true;
      });
      expect(kept, `page ${i}`).toEqual([]);

      // Every edge keeps its ends and is left to the router.
      for (const c of [...before.values()].filter((x) => x.edge)) {
        const e = after.get(c.id)!;
        expect([e.source, e.target]).toEqual([c.source, c.target]);
        expect(e.style.libavoid).toBe('1');
        expect(e.style.libavoid_pinned).toBeUndefined();
        expect(e.points).toEqual([]);
      }
    }
  });
});

describe('round trip details', () => {
  it('keeps custom attributes and the nesting of groups', async () => {
    const text = readFileSync(join(fixtures, 'interop/vsdx/nested-groups.drawio'), 'utf8');
    const exported = await exportVsdx({ name: 'rt', drawio: text, now: new Date(0) });
    const back = await importVsdx(exported.bytes);
    const cells = normalize(back.pages[0].modelXml);
    expect(cells.get('n1')!.attrs).toMatchObject({ role: expect.any(String), site: expect.any(String) });
    expect(cells.get('g2')!.parent).toBe('g1');
    expect(cells.get('n1')!.parent).toBe('g2');
  });
});
