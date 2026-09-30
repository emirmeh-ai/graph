import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { importVsdx } from '../src/import';
import { NS, box, buildVsdx, cell, cellOf, parse, rectGeo, styleMap } from './importHelpers';

const enc = new TextEncoder();
const shape = (id: number, cells: string, extra = '') => `<Shape ID="${id}" Type="Shape">${cells}${extra}</Shape>`;
const page = (body: string) => buildVsdx({ pages: [`<Shapes>${body}</Shapes>`] });

describe('zip guards', () => {
  it('rejects something that is not a zip', async () => {
    await expect(importVsdx(enc.encode('<html>not a zip</html>'))).rejects.toThrow(/not a \.vsdx/i);
  });

  it('rejects a zip that expands beyond the entry limit before inflating it (zip bomb)', async () => {
    const bomb = zipSync({ 'visio/document.xml': new Uint8Array(8 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(100_000);
    await expect(importVsdx(bomb, { limits: { entryBytes: 1024 * 1024 } })).rejects.toThrow(/expands/);
  });

  it('rejects a zip whose total expansion is too large even when every entry is small', async () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i < 8; i++) files[`f${i}.bin`] = new Uint8Array(400_000);
    await expect(importVsdx(zipSync(files), { limits: { totalBytes: 1_000_000 } })).rejects.toThrow(/expands/);
  });

  it('rejects a zip with too many entries', async () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i < 30; i++) files[`f${i}.txt`] = enc.encode('x');
    await expect(importVsdx(zipSync(files), { limits: { entries: 10 } })).rejects.toThrow(/more than 10 entries/);
  });

  it('is not fooled by a header that claims a small size for large data', async () => {
    const zip = zipSync({ 'visio/document.xml': new Uint8Array(4 * 1024 * 1024) });
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Patch the uncompressed size in the local header (offset 22) and the central directory header (offset 24 of its record).
    dv.setUint32(22, 64, true);
    for (let i = 0; i < zip.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 64, true);
    await expect(importVsdx(zip, { limits: { entryBytes: 1024 * 1024 } })).rejects.toThrow();
  });

  it('rejects an input larger than the input limit', async () => {
    await expect(importVsdx(page(''), { limits: { inputBytes: 100 } })).rejects.toThrow(/larger than/);
  });

  it('rejects a package with no document part', async () => {
    await expect(importVsdx(zipSync({ 'a.txt': enc.encode('x') }))).rejects.toThrow(/Visio drawing/);
  });
});

describe('XML guards', () => {
  const doctype = (dt: string) => buildVsdx({ pages: ['<Shapes/>'], files: { 'visio/document.xml': `<?xml version="1.0"?>${dt}<VisioDocument xmlns="${NS}"/>` } });

  it('refuses an external entity (XXE)', async () => {
    await expect(importVsdx(doctype('<!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>'))).rejects.toThrow(/DOCTYPE/);
  });

  it('refuses entity expansion (billion laughs)', async () => {
    const dt = '<!DOCTYPE d [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>';
    await expect(importVsdx(doctype(dt))).rejects.toThrow(/DOCTYPE|ENTITY/);
  });

  it('refuses a DOCTYPE inside a page too', async () => {
    const bad = buildVsdx({ pages: ['<Shapes/>'], files: { 'visio/pages/page1.xml': `<!DOCTYPE p [<!ENTITY e "x">]><PageContents xmlns="${NS}"/>` } });
    await expect(importVsdx(bad)).rejects.toThrow(/DOCTYPE/);
  });

  it('rejects an XML part that is not well-formed', async () => {
    const bad = buildVsdx({ pages: ['<Shapes/>'], files: { 'visio/pages/page1.xml': '<PageContents><Shapes></PageContents>' } });
    await expect(importVsdx(bad)).rejects.toThrow(/well-formed/);
  });
});

describe('structural limits', () => {
  it('stops at the shape cap and says so', async () => {
    const many = Array.from({ length: 30 }, (_, i) => shape(i + 1, box(1 + (i % 8), 1 + Math.floor(i / 8), 0.5, 0.5), rectGeo(0.5, 0.5))).join('');
    const r = await importVsdx(page(many), { limits: { shapes: 10 } });
    expect((r.pages[0].modelXml.match(/vertex="1"/g) ?? []).length).toBe(10);
    expect(r.warnings.join()).toMatch(/left out because the file is larger/);
  });

  it('does not recurse without bound through deeply nested groups', async () => {
    let inner = shape(99, box(1, 1, 1, 1), rectGeo(1, 1));
    for (let i = 0; i < 500; i++) inner = `<Shape ID="${i + 1}" Type="Group">${box(5, 4, 2, 2)}<Shapes>${inner}</Shapes></Shape>`;
    const r = await importVsdx(page(inner));
    expect((r.pages[0].modelXml.match(/vertex="1"/g) ?? []).length).toBeLessThanOrEqual(41);
  });

  it('caps the number of pages', async () => {
    const many = buildVsdx({ pages: Array.from({ length: 5 }, () => '<Shapes/>') });
    await expect(importVsdx(many, { limits: { pages: 3 } })).rejects.toThrow(/more than 3 pages/);
  });
});

describe('hostile content', () => {
  it('never lets text, names, colours or data break out of the model', async () => {
    const evil = '"/><script>alert(1)</script><mxCell id="x';
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const body = shape(
      1,
      box(2, 4, 2, 1) + cell('LineColor', esc('red;shape=image;image=javascript:alert(1)')) + cell('FillForegnd', esc(evil)),
      `${rectGeo(2, 1)}<Text>${esc(evil)}</Text><Section N="Property"><Row N="a"><Cell N="Label" V="${esc(evil)}"/><Cell N="Value" V="${esc(evil)}"/></Row></Section>`,
    );
    const r = await importVsdx(page(body));
    const xml = r.pages[0].modelXml;
    expect(xml).not.toMatch(/<script/i);
    const d = parse(xml);
    expect(d.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(Array.from(d.getElementsByTagName('mxCell')).filter((c) => c.getAttribute('id') === 'x')).toHaveLength(0);
    const c = cellOf(xml, 's1');
    expect(c.value).toBe(evil);
    expect(c.style).not.toMatch(/javascript|image=/);
    expect(styleMap(c.style).strokeColor).toBe('#000000');
  });

  it('keeps generated SVG free of anything but paths, whatever the shape holds', async () => {
    const geo = `<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${cell('X', 0)}${cell('Y', 0)}</Row><Row T="LineTo" IX="2">${cell('X', 'NaN')}${cell('Y', 1)}</Row><Row T="LineTo" IX="3">${cell('X', 1)}${cell('Y', 'Infinity')}</Row><Row T="LineTo" IX="4">${cell('X', 1)}${cell('Y', 0.5)}</Row></Section>`;
    const r = await importVsdx(page(shape(1, box(2, 4, 2, 1) + cell('FillForegnd', '&quot;&gt;&lt;script&gt;'), `${geo}<Text>t</Text>`)));
    const c = cellOf(r.pages[0].modelXml, 's1');
    const svg = atob(styleMap(c.style).image.replace(/^data:image\/svg\+xml,/, ''));
    expect(svg).not.toMatch(/script|NaN|Infinity/i);
    expect(Array.from(parse(svg).documentElement.getElementsByTagName('*')).map((e) => e.tagName)).toEqual(['path']);
  });

  it('does not read files outside the package or over the network for pictures', async () => {
    const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
    const foreign = `<Shape ID="1" Type="Foreign">${box(2, 4, 1, 1)}<ForeignData ForeignType="Bitmap"><Rel r:id="rId1"/></ForeignData></Shape>`;
    const r = await importVsdx(
      buildVsdx({
        pages: [`<Shapes>${foreign}</Shapes>`],
        files: { 'visio/pages/_rels/page1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${T}" Target="file:///C:/Windows/win.ini" TargetMode="External"/></Relationships>` },
      }),
    );
    expect(r.pages[0].modelXml).not.toMatch(/win\.ini|file:/);
  });
});
