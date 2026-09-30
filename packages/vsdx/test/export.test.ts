import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportVsdx, type VsdxExportInput } from '../src/export';
import { assertValidPackage, type Unpacked } from './vsdxCheck';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, '..', '..', '..', 'fixtures', 'interop', 'vsdx', name), 'utf8');
const realFixture = (name: string) => readFileSync(join(import.meta.dirname, '..', '..', '..', 'fixtures', name), 'utf8');
const NOW = new Date('2026-09-30T12:00:00Z');
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** A one-page model with the given cell XML between the root cells. */
const model = (cells: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`;
const vertex = (id: string, style: string, x: number, y: number, w: number, h: number, extra = '') =>
  `<mxCell id="${id}" value="${extra}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;

async function exportModel(cells: string, opts: Partial<VsdxExportInput> = {}) {
  const result = await exportVsdx({ name: 'test', drawio: model(cells), now: NOW, ...opts });
  return { ...result, pkg: assertValidPackage(result.bytes) };
}

/** A page as a document (1-based). */
const page = (u: Unpacked, n = 1): Document => u.xml(`visio/pages/page${n}.xml`);

/** A shape's own section (direct child), never a nested child shape's. */
const ownSection = (s: Element, name: string): Element | undefined =>
  Array.from(s.children).find((c) => c.tagName === 'Section' && c.getAttribute('N') === name);

/** A shape (or connector) by its draw.io id, found through the hidden `drawio_id` Shape Data row. */
function shape(doc: Document, drawioId: string): Element {
  const found = Array.from(doc.getElementsByTagName('Shape')).find((s) =>
    Array.from(ownSection(s, 'Property')?.children ?? [])
      .filter((r) => r.tagName === 'Row')
      .some((r) => Array.from(r.children).find((c) => c.getAttribute('N') === 'Value')?.getAttribute('V') === drawioId),
  );
  if (!found) throw new Error(`no shape for draw.io id ${drawioId}`);
  return found;
}

/** A shape-level cell value (`V`), direct children only; undefined when absent. */
const cell = (s: Element, name: string): string | undefined =>
  Array.from(s.children).find((c) => c.tagName === 'Cell' && c.getAttribute('N') === name)?.getAttribute('V') ?? undefined;
const numCell = (s: Element, name: string): number => {
  const v = cell(s, name);
  if (v === undefined) throw new Error(`no cell ${name}`);
  return Number(v);
};
const geoRows = (s: Element): { t: string; x: number; y: number }[] =>
  Array.from(ownSection(s, 'Geometry')?.children ?? [])
    .filter((r) => r.tagName === 'Row')
    .map((r) => ({
      t: r.getAttribute('T') ?? '',
      x: Number(r.querySelector('Cell[N="X"]')?.getAttribute('V')),
      y: Number(r.querySelector('Cell[N="Y"]')?.getAttribute('V')),
    }));
const textOf = (s: Element): string | undefined => {
  const t = Array.from(s.children).find((c) => c.tagName === 'Text');
  return t?.textContent ?? undefined;
};
const property = (s: Element, label: string): string | undefined =>
  Array.from(ownSection(s, 'Property')?.children ?? [])
    .filter((r) => r.tagName === 'Row')
    .find((r) => r.querySelector('Cell[N="Label"]')?.getAttribute('V') === label)
    ?.querySelector('Cell[N="Value"]')
    ?.getAttribute('V') ?? undefined;

const IN = (px: number) => px / 96;

describe('package skeleton', () => {
  it('writes the required parts as a valid OPC package', async () => {
    const { pkg, stats } = await exportModel(vertex('a', 'rounded=0;', 0, 0, 80, 40));
    expect(Object.keys(pkg.files).slice(0, 1)).toEqual(['[Content_Types].xml']);
    for (const part of ['_rels/.rels', 'visio/document.xml', 'visio/_rels/document.xml.rels', 'visio/pages/pages.xml', 'visio/pages/_rels/pages.xml.rels', 'visio/pages/page1.xml', 'docProps/core.xml', 'docProps/app.xml'])
      expect(pkg.files[part], part).toBeTruthy();
    const types = pkg.xml('[Content_Types].xml');
    expect(types.querySelector('Override[PartName="/visio/document.xml"]')?.getAttribute('ContentType')).toBe('application/vnd.ms-visio.drawing.main+xml');
    expect(types.querySelector('Override[PartName="/visio/pages/page1.xml"]')?.getAttribute('ContentType')).toBe('application/vnd.ms-visio.page+xml');
    expect(types.querySelector('Default[Extension="rels"]')).toBeTruthy();
    expect(stats).toEqual({ pages: 1, shapes: 1, connectors: 0, images: 0 });
  });

  it('is byte-identical across runs for the same input and clock', async () => {
    const a = await exportModel(vertex('a', 'rounded=0;', 0, 0, 80, 40));
    const b = await exportModel(vertex('a', 'rounded=0;', 0, 0, 80, 40));
    expect(Buffer.compare(Buffer.from(a.bytes), Buffer.from(b.bytes))).toBe(0);
  });

  it('exports every page of the nested-groups fixture and names them', async () => {
    const result = await exportVsdx({ name: 'nested', drawio: fixture('nested-groups.drawio'), now: NOW });
    const pkg = assertValidPackage(result.bytes);
    expect(result.stats.pages).toBe(2);
    expect(result.stats.shapes).toBe(7); // page 1: g1, g2, n1, n2, n3 and the text note n4; page 2: one rectangle
    expect(result.stats.connectors).toBe(2);
    const pages = pkg.xml('visio/pages/pages.xml');
    const names = Array.from(pages.getElementsByTagName('Page')).map((p) => p.getAttribute('NameU'));
    expect(names).toEqual(['Nested', 'Second']);
    expect(pkg.files['visio/pages/page2.xml']).toBeTruthy();
    expect(shape(page(pkg, 2), 'a')).toBeTruthy(); // page 2's rectangle
  });

  it('exports a real multi-page file with a compressed page', async () => {
    const result = await exportVsdx({ name: 'real', drawio: realFixture('multipage-compressed.drawio'), now: NOW });
    const pkg = assertValidPackage(result.bytes);
    expect(result.stats.pages).toBe(2);
    expect(result.stats.shapes).toBeGreaterThan(10);
  });

  it('exports real network fixtures as valid packages', async () => {
    for (const name of ['network-datacenter.drawio', 'network-campus.drawio', 'cloud-aws.drawio', 'tricky.drawio']) {
      const result = await exportVsdx({ name: 'real', drawio: realFixture(name), now: NOW });
      assertValidPackage(result.bytes);
      expect(result.stats.shapes).toBeGreaterThan(2);
    }
  });
});

describe('shape geometry', () => {
  const cells = vertex('a', 'rounded=0;', 100, 100, 80, 40) + vertex('b', 'ellipse;', 300, 300, 60, 60);

  it('places PinX/PinY at the centre, converts px to inches and flips Y', async () => {
    // Content box x 100..360, y 100..360 plus 20 px margins: origin (80, 80), height 300 px.
    const { pkg } = await exportModel(cells);
    const a = shape(page(pkg), 'a');
    expect(numCell(a, 'PinX')).toBeCloseTo(IN(140 - 80));
    expect(numCell(a, 'PinY')).toBeCloseTo(IN(300 - (120 - 80))); // higher on the page than b
    expect(numCell(a, 'Width')).toBeCloseTo(IN(80));
    expect(numCell(a, 'Height')).toBeCloseTo(IN(40));
    expect(numCell(a, 'LocPinX')).toBeCloseTo(IN(40));
    expect(numCell(a, 'LocPinY')).toBeCloseTo(IN(20));
    const b = shape(page(pkg), 'b');
    expect(numCell(b, 'PinY')).toBeCloseTo(IN(300 - (330 - 80)));
    expect(numCell(b, 'PinY')).toBeLessThan(numCell(a, 'PinY'));
  });

  it('writes local geometry for rect, ellipse, diamond and rounding for rounded', async () => {
    const { pkg } = await exportModel(cells);
    const rows = geoRows(shape(page(pkg), 'b'));
    expect(rows).toEqual([{ t: 'Ellipse', x: IN(30), y: IN(30) }]);
    const rect = geoRows(shape(page(pkg), 'a'));
    expect(rect.map((r) => r.t)).toEqual(['MoveTo', 'LineTo', 'LineTo', 'LineTo', 'LineTo']);
    expect(rect[0].x).toBe(0);
    expect(rect[0].y).toBe(0);
    expect(rect[2].x).toBeCloseTo(IN(80));
    expect(rect[2].y).toBeCloseTo(IN(40));

    const r2 = await exportModel(vertex('d', 'rhombus;', 0, 0, 90, 40) + vertex('r', 'rounded=1;arcSize=25;', 200, 0, 90, 40));
    const d = geoRows(shape(page(r2.pkg), 'd'));
    expect(d.map((r) => r.t)).toEqual(['MoveTo', 'LineTo', 'LineTo', 'LineTo', 'LineTo']);
    for (const [i, [x, y]] of [[0, IN(20)], [IN(45), IN(40)], [IN(90), IN(20)], [IN(45), 0], [0, IN(20)]].entries()) {
      expect(d[i].x).toBeCloseTo(x);
      expect(d[i].y).toBeCloseTo(y);
    }
    const rounded = shape(page(r2.pkg), 'r');
    expect(numCell(rounded, 'Rounding')).toBeCloseTo(IN(Math.min(90, 40) * 0.25));
  });

  it('uses editor geometry for the active page when given', async () => {
    const { pkg } = await exportModel(vertex('a', 'rounded=0;', 100, 100, 80, 40), {
      geometry: { vertices: [{ id: 'a', x: 500, y: 500, w: 80, h: 40, parents: ['1'], rotation: 0, hidden: false }], edges: [] },
    });
    expect(numCell(shape(page(pkg), 'a'), 'PinX')).toBeCloseTo(IN(540 - 480)); // own origin: x 500..580 minus margin
  });
});

describe('activePage', () => {
  const two = (cells: string) =>
    `<mxfile>${['One', 'Two'].map((n) => `<diagram name="${n}">${model(cells)}</diagram>`).join('')}</mxfile>`;
  const cells = vertex('a', 'rounded=0;', 100, 100, 80, 40) + vertex('b', 'rounded=0;', 300, 100, 80, 40);
  const moved = { vertices: [{ id: 'a', x: 700, y: 100, w: 80, h: 40, parents: ['1'], rotation: 0, hidden: false }, { id: 'b', x: 300, y: 100, w: 80, h: 40, parents: ['1'], rotation: 0, hidden: false }], edges: [] };
  const pinX = async (opts: Partial<VsdxExportInput>) => {
    const { bytes } = await exportVsdx({ name: 'test', drawio: two(cells), now: NOW, geometry: moved, ...opts });
    const pkg = assertValidPackage(bytes);
    return [1, 2].map((n) => numCell(shape(page(pkg, n), 'a'), 'PinX'));
  };

  it('matches the editor geometry to the page it belongs to', async () => {
    const [p1a, p2a] = await pinX({ activePage: 1 });
    const [q1a, q2a] = await pinX({ activePage: 0 });
    expect(p1a).toBeCloseTo(q2a); // untouched page looks the same whichever it is
    expect(p2a).toBeCloseTo(q1a); // the page carrying the geometry looks the same
    expect(p2a).not.toBeCloseTo(p1a); // and differs from the untouched one
    expect(q1a).not.toBeCloseTo(q2a);
  });
});

describe('shape style', () => {
  it('writes fill, line, dash and width', async () => {
    const { pkg } = await exportModel(vertex('a', 'fillColor=#dae8fc;strokeColor=#6c8ebf;strokeWidth=3;', 0, 0, 80, 40));
    const a = shape(page(pkg), 'a');
    expect(cell(a, 'FillForegnd')).toBe('#DAE8FC');
    expect(cell(a, 'FillBkgnd')).toBe('#DAE8FC');
    expect(cell(a, 'FillPattern')).toBe('1');
    expect(cell(a, 'LineColor')).toBe('#6C8EBF');
    expect(numCell(a, 'LineWeight')).toBeCloseTo(IN(3));

    const dash = await exportModel(vertex('d', 'dashed=1;', 0, 0, 80, 40));
    expect(cell(shape(page(dash.pkg), 'd'), 'LinePattern')).toBe('2');

    const none = await exportModel(vertex('n', 'fillColor=none;strokeColor=none;', 0, 0, 80, 40));
    const n = shape(page(none.pkg), 'n');
    expect(cell(n, 'FillPattern')).toBe('0');
    expect(cell(n, 'LinePattern')).toBe('0');
  });

  it('expands 3-digit colours and falls back with a counted warning otherwise', async () => {
    const { pkg, warnings } = await exportModel(vertex('a', 'fillColor=#abc;strokeColor=red;', 0, 0, 80, 40));
    expect(cell(shape(page(pkg), 'a'), 'FillForegnd')).toBe('#AABBCC');
    expect(cell(shape(page(pkg), 'a'), 'LineColor')).toBe('#000000');
    expect(warnings).toContain('1 colour that is not a hex value replaced by the default');
  });

  it('writes text: size, colour, bold, alignment and flattened HTML labels', async () => {
    const { pkg } = await exportModel(
      `<mxCell id="a" value="line1&lt;br&gt;line2 &lt;b&gt;bold&lt;/b&gt;" style="fontSize=14;fontStyle=1;fontColor=#ff0000;align=left;html=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`,
    );
    const a = shape(page(pkg), 'a');
    expect(textOf(a)).toBe('line1\nline2 bold');
    expect(numCell(a.querySelector('Section[N="Character"] Row')!, 'Size')).toBeCloseTo(IN(14));
    expect(a.querySelector('Section[N="Character"] Row Cell[N="Color"]')?.getAttribute('V')).toBe('#FF0000');
    expect(a.querySelector('Section[N="Character"] Row Cell[N="Style"]')?.getAttribute('V')).toBe('1');
    expect(a.querySelector('Section[N="Paragraph"] Row Cell[N="HorzAlign"]')?.getAttribute('V')).toBe('0');
  });

  it('converts rotation to a counter-clockwise Visio angle and carries flips', async () => {
    const { pkg } = await exportModel(vertex('a', 'rotation=45;flipH=1;flipV=1;', 0, 0, 80, 40));
    const a = shape(page(pkg), 'a');
    expect(numCell(a, 'Angle')).toBeCloseTo((-45 * Math.PI) / 180);
    expect(cell(a, 'FlipX')).toBe('1');
    expect(cell(a, 'FlipY')).toBe('1');
  });
});

describe('connectors', () => {
  const edgeCells =
    vertex('a', 'rounded=0;', 0, 0, 80, 40) +
    vertex('b', 'rounded=0;', 200, 100, 60, 60) +
    `<mxCell id="e" value="10G" style="endArrow=classic;startArrow=none;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`;
  const geometry = {
    vertices: [
      { id: 'a', x: 0, y: 0, w: 80, h: 40, parents: ['1'], rotation: 0, hidden: false },
      { id: 'b', x: 200, y: 100, w: 60, h: 60, parents: ['1'], rotation: 0, hidden: false },
    ],
    edges: [{ id: 'e', source: 'a', target: 'b', parents: ['1'], points: [{ x: 80, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 130 }, { x: 200, y: 130 }], hidden: false }],
  };

  it('writes a 1-D shape following the routed polyline', async () => {
    const { pkg } = await exportModel(edgeCells, { geometry });
    const e = shape(page(pkg), 'e');
    for (const n of ['BeginX', 'BeginY', 'EndX', 'EndY', 'Width', 'Height']) expect(cell(e, n), n).toBeDefined();
    // Content box x 0..260, y 0..160 plus margins: origin (-20, -20), height 200.
    expect(numCell(e, 'BeginX')).toBeCloseTo(IN(80 + 20));
    expect(numCell(e, 'EndY')).toBeCloseTo(IN(200 - (130 + 20)));
    const rows = geoRows(e);
    expect(rows.map((r) => r.t)).toEqual(['MoveTo', 'LineTo', 'LineTo', 'LineTo']);
    expect(rows[1].x).toBeCloseTo(IN(60));
    expect(rows[1].y).toBeCloseTo(IN(110)); // page Y up: the first two points sit at the top of the box
    expect(rows[2].x).toBeCloseTo(IN(60));
    expect(rows[2].y).toBeCloseTo(0);
    expect(numCell(e, 'Width')).toBeCloseTo(IN(120));
    expect(numCell(e, 'Height')).toBeCloseTo(IN(110));
  });

  it('glues both ends with Connect elements', async () => {
    const { pkg } = await exportModel(edgeCells, { geometry });
    const doc = page(pkg);
    const connects = Array.from(doc.getElementsByTagName('Connect'));
    expect(connects).toHaveLength(2);
    const byCell = (n: string) => connects.filter((c) => c.getAttribute('FromCell') === n);
    expect(byCell('BeginX').map((c) => c.getAttribute('ToSheet'))).toEqual([shape(doc, 'a').getAttribute('ID')]);
    expect(byCell('EndX').map((c) => c.getAttribute('ToSheet'))).toEqual([shape(doc, 'b').getAttribute('ID')]);
    expect(connects.every((c) => c.getAttribute('ToPart') === '3')).toBe(true);
  });

  it('maps arrowheads and counts unsupported kinds', async () => {
    const { pkg } = await exportModel(edgeCells, { geometry });
    const e = shape(page(pkg), 'e');
    expect(cell(e, 'BeginArrow')).toBe('0');
    expect(cell(e, 'EndArrow')).toBe('13');

    const open = await exportModel(
      vertex('a', '', 0, 0, 80, 40) + vertex('b', '', 200, 100, 60, 60) +
        `<mxCell id="e" style="endArrow=open;dashed=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    expect(cell(shape(page(open.pkg), 'e'), 'EndArrow')).toBe('1');

    const odd = await exportModel(
      vertex('a', '', 0, 0, 80, 40) + vertex('b', '', 200, 100, 60, 60) +
        `<mxCell id="e" style="endArrow=oval;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    expect(odd.warnings).toContain('1 arrowhead of an unsupported kind drawn as a filled triangle');
  });

  it('labels a connector without repeating text cells', async () => {
    const { pkg } = await exportModel(edgeCells, { geometry });
    const e = shape(page(pkg), 'e');
    expect(textOf(e)).toBe('10G');
    expect(Array.from(e.children).filter((c) => c.tagName === 'Cell' && c.getAttribute('N') === 'TxtPinX')).toHaveLength(1);
  });

  it('falls back to waypoints and box clipping without editor geometry', async () => {
    const { pkg } = await exportModel(
      vertex('a', '', 0, 0, 80, 40) + vertex('b', '', 200, 100, 60, 60) +
        `<mxCell id="e" style=";" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="140" y="20"/></Array></mxGeometry></mxCell>`,
    );
    const e = shape(page(pkg), 'e');
    expect(geoRows(e).map((r) => r.t)).toEqual(['MoveTo', 'LineTo', 'LineTo']); // start, waypoint, end
    expect(numCell(e, 'BeginX')).toBeCloseTo(IN(80 + 20)); // leaves a's right edge
  });

  it('skips an edge with no usable ends and says so', async () => {
    const { warnings, stats } = await exportModel(`<mxCell id="e" style=";" edge="1" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>`);
    expect(warnings).toContain('1 connector with no ends skipped');
    expect(stats.connectors).toBe(0);
  });
});

describe('groups and layers', () => {
  const exported = async () => {
    const result = await exportVsdx({ name: 'nested', drawio: fixture('nested-groups.drawio'), now: NOW });
    return { ...result, pkg: assertValidPackage(result.bytes) };
  };

  it('nests group children with coordinates relative to the group', async () => {
    const { pkg } = await exported();
    const doc = page(pkg);
    const g1 = shape(doc, 'g1');
    const g2 = shape(doc, 'g2');
    const n1 = shape(doc, 'n1');
    expect(g1.getAttribute('Type')).toBe('Group');
    expect(g2.getAttribute('Type')).toBe('Group');
    // g2 is written inside g1's <Shapes>, n1 inside g2's.
    expect(g1.querySelector('Shapes')?.contains(g2)).toBe(true);
    expect(g2.querySelector('Shapes')?.contains(n1)).toBe(true);
    // n1's centre inside g2's frame: relative x 40..120 of g2's 200 px width, y up from g2's bottom.
    expect(numCell(n1, 'PinX')).toBeCloseTo(IN(60));
    expect(numCell(n1, 'PinY')).toBeCloseTo(IN(150 - 60));
    expect(numCell(n1, 'PinY')).toBeLessThanOrEqual(numCell(g2, 'Height'));
    expect(numCell(n1, 'Width')).toBeCloseTo(IN(80));
  });

  it('keeps draw.io layers as Visio layers', async () => {
    const { pkg } = await exported();
    const doc = page(pkg);
    // Page 1's own Layer section (page 2 has its own, with one implicit layer).
    const layerSection = Array.from(pkg.xml('visio/pages/pages.xml').getElementsByTagName('Section')).find(
      (s) => s.getAttribute('N') === 'Layer' && s.parentElement?.tagName === 'PageSheet' && s.parentElement?.parentElement?.getAttribute('NameU') === 'Nested',
    );
    const layers = Array.from(layerSection?.children ?? []).filter((r) => r.tagName === 'Row');
    expect(layers.map((r) => r.querySelector('Cell[N="Name"]')?.getAttribute('V'))).toEqual(['Base', 'Overlay']);
    expect(cell(shape(doc, 'g1'), 'LayerMember')).toBe('0');
    expect(cell(shape(doc, 'n4'), 'LayerMember')).toBe('1');
  });

  it('flattens layers and drops hidden cells with a warning when asked', async () => {
    const hidden = model(
      `<mxCell id="l1" value="Back" parent="0"/><mxCell id="l2" value="Ghost" visible="0" parent="0"/>` +
        vertex('a', '', 0, 0, 80, 40).replace('parent="1"', 'parent="l1"') +
        vertex('g', '', 0, 0, 60, 30).replace('parent="1"', 'parent="l2"'),
    );
    const result = await exportVsdx({ name: 't', drawio: hidden, layers: false, now: NOW });
    const pkg = assertValidPackage(result.bytes);
    expect(cell(shape(page(pkg), 'a'), 'LayerMember')).toBeUndefined();
    expect(() => shape(page(pkg), 'g')).toThrow(/no shape/);
    expect(result.warnings).toContain('1 hidden shape left out');
    expect(result.warnings).toContain('3 layers flattened'); // the model's own layer plus Back and Ghost
  });

  it('keeps a hidden layer as an invisible Visio layer by default', async () => {
    const hidden = model(
      `<mxCell id="l1" value="Back" parent="0"/><mxCell id="l2" value="Ghost" visible="0" parent="0"/>` + vertex('g', '', 0, 0, 60, 30).replace('parent="1"', 'parent="l2"'),
    );
    const result = await exportVsdx({ name: 't', drawio: hidden, now: NOW });
    const pkg = assertValidPackage(result.bytes);
    const ghost = Array.from(pkg.xml('visio/pages/pages.xml').querySelectorAll('Section[N="Layer"] Row')).find((r) => r.querySelector('Cell[N="Name"]')?.getAttribute('V') === 'Ghost');
    expect(ghost?.querySelector('Cell[N="Visible"]')?.getAttribute('V')).toBe('0');
    expect(shape(page(pkg), 'g')).toBeTruthy();
  });
});

describe('images', () => {
  const imageCell = (id: string, uri: string) => vertex(id, `shape=image;image=${uri};`, 0, 0, 40, 40);

  it('embeds a PNG data URI as ForeignData under visio/media', async () => {
    const { pkg, stats } = await exportModel(imageCell('i1', `data:image/png,${PNG_1PX}`));
    expect(pkg.files['visio/media/image1.png']).toBeTruthy();
    expect(Buffer.from(pkg.files['visio/media/image1.png']).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const rel = Array.from(pkg.xml('visio/pages/_rels/page1.xml.rels').getElementsByTagName('Relationship'))[0];
    expect(rel.getAttribute('Type')).toContain('/image');
    expect(rel.getAttribute('Target')).toBe('../media/image1.png');
    const i1 = shape(page(pkg), 'i1');
    expect(i1.getAttribute('Type')).toBe('Foreign');
    expect(i1.querySelector('ForeignData')?.getAttribute('CompressionType')).toBe('PNG');
    expect(i1.querySelector('ForeignData Rel')?.getAttribute('r:id')).toBe(rel.getAttribute('Id'));
    expect(stats.images).toBe(1);
  });

  it('embeds a JPEG data URI with its own extension', async () => {
    const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10));
    const { pkg } = await exportModel(imageCell('j', `data:image/jpeg,${jpeg}`));
    expect(pkg.files['visio/media/image1.jpg']).toBeTruthy();
    expect(shape(page(pkg), 'j').querySelector('ForeignData')?.getAttribute('CompressionType')).toBe('JPEG');
  });

  it('rasterises SVG through the injected rasteriser', async () => {
    const rasterise = vi.fn(async (_svg: string, _width: number, _height: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const svg = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><rect width='20' height='20'/></svg>`);
    const { pkg } = await exportModel(imageCell('s', `data:image/svg+xml,${svg}`), { rasterise });
    expect(rasterise).toHaveBeenCalledTimes(1);
    expect(rasterise.mock.calls[0][0]).toContain('<svg');
    expect(rasterise.mock.calls[0][1]).toBe(80); // shape box doubled for a sharper image
    expect(pkg.files['visio/media/image1.png']).toBeTruthy();
    expect(shape(page(pkg), 's').getAttribute('Type')).toBe('Foreign');
  });

  it('draws a rectangle and warns when an SVG image has no rasteriser', async () => {
    const svg = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/>`);
    const { pkg, warnings } = await exportModel(imageCell('s', `data:image/svg+xml,${svg}`));
    expect(warnings).toContain('1 image not embedded (remote, unreadable, or SVG without a rasteriser) drawn as rectangles');
    const s = shape(page(pkg), 's');
    expect(s.getAttribute('Type')).toBe('Shape');
    expect(s.querySelector('ForeignData')).toBeNull();
    expect(pkg.files['visio/pages/_rels/page1.xml.rels']).toBeUndefined();
  });

  it('refuses bytes that are not a PNG or JPEG payload', async () => {
    const notImage = btoa('definitely not an image');
    const { pkg, warnings } = await exportModel(imageCell('x', `data:image/png,${notImage}`));
    expect(pkg.files['visio/media/image1.png']).toBeUndefined();
    expect(warnings).toContain('1 image not embedded (remote, unreadable, or SVG without a rasteriser) drawn as rectangles');
  });
});

describe('shape data', () => {
  it('writes custom attributes as Shape Data rows', async () => {
    const { pkg } = await exportModel(
      `<UserObject label="core-sw1" role="core" site="A" port-a="eth0" id="n1">${vertex('n1', '', 0, 0, 80, 40).replace('<mxCell id="n1" value="" ', '<mxCell ')}</UserObject>`,
    );
    const n1 = shape(page(pkg), 'n1');
    expect(property(n1, 'role')).toBe('core');
    expect(property(n1, 'site')).toBe('A');
    expect(property(n1, 'port-a')).toBe('eth0');
    const row = Array.from(n1.querySelectorAll('Section[N="Property"] Row')).find((r) => r.querySelector('Cell[N="Label"]')?.getAttribute('V') === 'port-a');
    expect(row?.getAttribute('N')).toBe('port_a'); // the row name is a valid Visio identifier
    expect(textOf(n1)).toBe('core-sw1');
  });

  it('keeps the draw.io id and style as hidden rows for a round trip', async () => {
    const { pkg } = await exportModel(vertex('n1', 'ellipse;fillColor=#dae8fc;', 0, 0, 80, 40));
    const n1 = shape(page(pkg), 'n1');
    expect(property(n1, 'drawio_id')).toBe('n1');
    expect(property(n1, 'drawio_style')).toBe('ellipse;fillColor=#dae8fc;');
    const hidden = Array.from(n1.querySelectorAll('Section[N="Property"] Row')).find((r) => r.querySelector('Cell[N="Label"]')?.getAttribute('V') === 'drawio_id');
    expect(hidden?.querySelector('Cell[N="Invisible"]')?.getAttribute('V')).toBe('1');
  });
});

describe('fallbacks', () => {
  it('counts every approximation once per kind', async () => {
    const { warnings } = await exportModel(
      vertex('a', 'shape=mxgraph.aws.ec2;gradientColor=#ff0000;shadow=1;opacity=50;', 0, 0, 80, 40, 'a') +
        vertex('b', 'shape=cylinder;fontFamily=Comic Sans MS;', 200, 0, 80, 40, 'b') +
        vertex('c', 'shape=cylinder;', 400, 0, 80, 40, 'c'),
    );
    expect(warnings).toContain('1 stencil shape drawn as plain rectangles');
    expect(warnings).toContain('2 shapes with a geometry Visio export does not support drawn as rectangles');
    expect(warnings).toContain('1 gradient fill written as flat colour');
    expect(warnings).toContain('1 shadow dropped');
    expect(warnings).toContain('1 whole-shape opacity setting dropped (fill and line opacity are kept)');
    expect(warnings).toContain('1 font choice not carried over (default font used)');
  });

  it('flattens rich labels and curves with warnings', async () => {
    const { warnings } = await exportModel(
      `<mxCell id="a" value="&lt;b&gt;x&lt;/b&gt;" style="html=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>` +
        vertex('b', '', 200, 0, 80, 40) +
        vertex('c', '', 400, 0, 80, 40) +
        `<mxCell id="e" style="curved=1;" edge="1" parent="1" source="b" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    expect(warnings).toContain('1 label with bold, colour or links flattened to plain text');
    expect(warnings).toContain('1 curved connector drawn as straight segments');
  });
});
