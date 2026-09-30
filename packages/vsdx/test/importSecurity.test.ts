import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { importVsdx } from '../src/import';
import { box, buildVsdx, cell, cellOf, rectGeo, styleMap, type PackageSpec } from './importHelpers';

const shape = (id: number, cells: string, extra = '') => `<Shape ID="${id}" Type="Shape">${cells}${extra}</Shape>`;
const page = (body: string, extra: Partial<PackageSpec> = {}) => buildVsdx({ pages: [`<Shapes>${body}</Shapes>`], ...extra });
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const hidden = (n: string, v: string) => `<Row N="${n}">${cell('Label', n)}${cell('Value', esc(v))}${cell('Invisible', 1)}</Row>`;
const own = (id: string, style: string) => `<Section N="Property">${hidden('drawio_id', id)}${hidden('drawio_style', style)}</Section>`;
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (n: number) => {
  const b = new Uint8Array(n);
  b.set(PNG_HEAD);
  return b;
};
const timed = async <T>(fn: () => Promise<T>): Promise<{ r?: T; e?: Error; ms: number }> => {
  const t = performance.now();
  try {
    return { r: await fn(), ms: performance.now() - t };
  } catch (e) {
    return { e: e as Error, ms: performance.now() - t };
  }
};

describe('H2: drawio_style cannot make the app fetch anything', () => {
  it('drops external image=, link= and tooltip= from a vertex style, keeps the rest', async () => {
    const r = await importVsdx(
      page(shape(1, box(2, 4, 2, 1), rectGeo(2, 1) + own('n1', 'shape=image;image=https://attacker.example/t.png;link=https://attacker.example/l;tooltip=hi;fillColor=#abcdef'))),
    );
    const xml = r.pages[0].modelXml;
    expect(xml).not.toMatch(/attacker|https?:/i);
    const st = styleMap(cellOf(xml, 'n1').style);
    expect(st.fillColor).toBe('#abcdef');
    expect(st.image).toBeUndefined();
    expect(st.link).toBeUndefined();
    expect(st.tooltip).toBeUndefined();
  });

  it('applies the same filter to an edge style', async () => {
    const edge = `<Shape ID="2" Type="Shape">${cell('BeginX', 1) + cell('BeginY', 1) + cell('EndX', 3) + cell('EndY', 1)}${own('e1', 'endArrow=classic;image=//attacker.example/a.png;strokeColor=#111111')}</Shape>`;
    const xml = (await importVsdx(page(edge))).pages[0].modelXml;
    expect(xml).not.toMatch(/attacker/i);
    expect(styleMap(cellOf(xml, 'e1').style).strokeColor).toBe('#111111');
  });

  it.each([
    'image=http://a.example/x.png',
    'image=HTTPS://a.example/x.png',
    'image=//a.example/x.png',
    'image=file:///C:/x.png',
    'image=javascript:alert(1)',
    'image=data:text/html,<script>1</script>',
    'image=/relative/x.png',
    'backgroundImage=https://a.example/x.png',
    'fillStyle=url(https://a.example/x.png)',
    'shape=stencil(https://a.example)',
  ])('drops %s', async (bad) => {
    const xml = (await importVsdx(page(shape(1, box(2, 4, 2, 1), rectGeo(2, 1) + own('n1', `${bad};fillColor=#010203`))))).pages[0].modelXml;
    const style = cellOf(xml, 'n1').style;
    expect(style).not.toMatch(/a\.example|javascript|relative|text\/html|file:/i);
    expect(styleMap(style).fillColor).toBe('#010203');
  });

  it('keeps an embedded data:image picture (our own export writes these)', async () => {
    const uri = 'data:image/png,iVBORw0KGgo=';
    const xml = (await importVsdx(page(shape(1, box(2, 4, 2, 1), rectGeo(2, 1) + own('n1', `shape=image;image=${uri}`))))).pages[0].modelXml;
    expect(styleMap(cellOf(xml, 'n1').style).image).toBe(uri);
  });
});

describe('M2: embedded picture budget', () => {
  const foreign = (id: number) =>
    `<Shape ID="${id}" Type="Foreign">${box(1 + (id % 8), 1 + Math.floor(id / 8), 1, 1)}<ForeignData ForeignType="Bitmap"><Rel r:id="rId1"/></ForeignData></Shape>`;
  const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
  const files = (b: Uint8Array) => ({
    'visio/media/big.png': b,
    'visio/pages/_rels/page1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${T}" Target="../media/big.png"/></Relationships>`,
  });

  it('refuses one picture above the per-image cap', async () => {
    const r = await importVsdx(page(foreign(1), { files: files(png(300_000)) }), { limits: { imageBytes: 100_000 } });
    expect(r.pages[0].modelXml).not.toContain('data:image');
    expect(r.warnings.join()).toMatch(/picture/);
  });

  it('stops embedding once the total budget is spent (a picture used by many shapes is copied per shape)', async () => {
    const many = Array.from({ length: 40 }, (_, i) => foreign(i + 1)).join('');
    const r = await importVsdx(page(many, { files: files(png(60_000)) }), { limits: { imageBytes: 100_000, mediaBytes: 300_000 } });
    const n = (r.pages[0].modelXml.match(/image=data:image/g) ?? []).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(4);
    expect(r.warnings.join()).toMatch(/picture/);
  });
});

describe('M3: quadratic Shape Sheet lookups', () => {
  it('a shape with 200k Geometry rows is refused with a message, quickly', async () => {
    const rows = Array.from({ length: 200_000 }, (_, i) => `<Row T="LineTo" IX="${i + 1}">${cell('X', i)}${cell('Y', 1)}</Row>`).join('');
    const zip = page(shape(1, box(2, 4, 2, 1), `<Section N="Geometry" IX="0">${rows}</Section>`));
    const { e, ms } = await timed(() => importVsdx(zip));
    expect(e?.message).toMatch(/too (many|complex)|limit/i);
    expect(ms).toBeLessThan(15000); // dominated by jsdom parsing the 15 MB part; the old code needed minutes
  });

  it('a Master with 100k Cells inherited by many instances is refused or finishes fast', async () => {
    const cells = Array.from({ length: 100_000 }, (_, i) => cell(`User${i}`, i)).join('');
    const master = `<Shapes><Shape ID="1" Type="Shape">${cell('Width', 2) + cell('Height', 1)}${rectGeo(2, 1)}${cells}</Shape></Shapes>`;
    const inst = Array.from({ length: 300 }, (_, i) => `<Shape ID="${i + 10}" Type="Shape" Master="1">${box(1 + (i % 8), 1 + Math.floor(i / 8), 2, 1)}</Shape>`).join('');
    const zip = page(inst, { masters: { '1': master } });
    const { e, ms } = await timed(() => importVsdx(zip));
    if (e) expect(e.message).toMatch(/too (many|complex)|limit/i);
    expect(ms).toBeLessThan(8000);
  });

  it('many rows in a normal-sized section still import', async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => `<Row T="LineTo" IX="${i + 2}">${cell('X', i / 1000)}${cell('Y', (i % 7) / 10)}</Row>`).join('');
    const geo = `<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${cell('X', 0)}${cell('Y', 0)}</Row>${rows}</Section>`;
    const r = await importVsdx(page(shape(1, box(2, 4, 2, 1), geo)));
    expect(r.pages[0].modelXml).toContain('vertex="1"');
  });
});

describe('L1: zip header that lies', () => {
  it('a header claiming 64 bytes for 300 MB of zeros is refused without inflating it all', async () => {
    const zip = zipSync({ 'visio/document.xml': new Uint8Array(300 * 1024 * 1024) }, { level: 1 });
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    dv.setUint32(22, 64, true);
    for (let i = 0; i < zip.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 64, true);
    const { e, ms } = await timed(() => importVsdx(zip, { limits: { entryBytes: 1024 * 1024 } }));
    expect(e).toBeDefined();
    expect(ms).toBeLessThan(1500);
  });
});
