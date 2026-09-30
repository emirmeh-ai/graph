import { describe, expect, it, vi } from 'vitest';
import { importVsdx } from '../src/import';
import { box, buildVsdx, cell, cellOf, parse, rectGeo, styleMap, triangleGeo, type PackageSpec } from './importHelpers';

const one = async (shapes: string, extra: Partial<PackageSpec> = {}) => {
  const r = await importVsdx(buildVsdx({ pages: [`<Shapes>${shapes}</Shapes>`], ...extra }));
  return { ...r, xml: r.pages[0].modelXml };
};
const shape = (id: number, cells: string, extra = '', attrs = '') => `<Shape ID="${id}" Type="Shape"${attrs}>${cells}${extra}</Shape>`;
const PNG_1PX = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const decodeSvg = (style: string) => atob(styleMap(style).image.replace(/^data:image\/svg\+xml,/, ''));

describe('coordinates and units', () => {
  it('flips Y, converts inches to 96 px and keeps a plain rectangle native', async () => {
    const { xml } = await one(shape(1, box(2, 6, 2, 1) + cell('LineColor', '#FF0000') + cell('FillForegnd', '#00FF00'), rectGeo(2, 1)));
    const c = cellOf(xml, 's1');
    expect([c.x, c.y, c.w, c.h]).toEqual([96, 144, 192, 96]);
    const s = styleMap(c.style);
    expect(s.strokeColor).toBe('#FF0000');
    expect(s.fillColor).toBe('#00FF00');
    expect(s.shape).toBeUndefined();
    expect(c.parent).toBe('1');
  });

  it('places group children in the group frame and nests them under the group', async () => {
    const child = shape(2, box(1, 1, 1, 1), rectGeo(1, 1));
    const group = `<Shape ID="1" Type="Group">${box(5, 4, 4, 2)}<Shapes>${child}</Shapes></Shape>`;
    const { xml } = await one(group);
    expect(cellOf(xml, 's1')).toMatchObject({ x: 288, y: 288, w: 384, h: 192, style: expect.stringContaining('group') });
    const c = cellOf(xml, 's2');
    expect(c.parent).toBe('s1');
    expect([c.x, c.y, c.w, c.h]).toEqual([48, 48, 96, 96]);
  });

  it('turns a counter-clockwise Visio angle into a clockwise draw.io rotation about the same centre', async () => {
    const { xml } = await one(shape(1, box(3, 4, 2, 1) + cell('Angle', Math.PI / 2), rectGeo(2, 1)));
    const c = cellOf(xml, 's1');
    expect(styleMap(c.style).rotation).toBe('270');
    expect(c.x + c.w / 2).toBeCloseTo(288, 1);
    expect(c.y + c.h / 2).toBeCloseTo((8 - 4) * 96, 1);
  });

  it('honours a pin that is not the centre', async () => {
    const cells = cell('PinX', 3) + cell('PinY', 4) + cell('Width', 2) + cell('Height', 1) + cell('LocPinX', 0) + cell('LocPinY', 0);
    const c = cellOf((await one(shape(1, cells, rectGeo(2, 1)))).xml, 's1');
    expect([c.x, c.y]).toEqual([288, (8 - 4 - 1) * 96]);
  });
});

describe('shapes', () => {
  it('maps ellipse, diamond and rounded rectangle geometry to native shapes', async () => {
    const ellipse = `<Section N="Geometry" IX="0"><Row T="Ellipse" IX="1">${cell('X', 1)}${cell('Y', 0.5)}${cell('A', 2)}${cell('B', 0.5)}${cell('C', 1)}${cell('D', 1)}</Row></Section>`;
    const p = (t: string, ix: number, x: number, y: number) => `<Row T="${t}" IX="${ix}">${cell('X', x)}${cell('Y', y)}</Row>`;
    const diamond = `<Section N="Geometry" IX="0">${p('MoveTo', 1, 0, 0.5)}${p('LineTo', 2, 1, 1)}${p('LineTo', 3, 2, 0.5)}${p('LineTo', 4, 1, 0)}${p('LineTo', 5, 0, 0.5)}</Section>`;
    const { xml } = await one(
      shape(1, box(1, 7, 2, 1), ellipse) + shape(2, box(4, 7, 2, 1), diamond) + shape(3, box(7, 7, 2, 1) + cell('Rounding', 0.2), rectGeo(2, 1)),
    );
    expect(cellOf(xml, 's1').style).toMatch(/^ellipse;/);
    expect(cellOf(xml, 's2').style).toMatch(/^rhombus;/);
    const r = styleMap(cellOf(xml, 's3').style);
    expect(r.rounded).toBe('1');
    expect(Number(r.arcSize)).toBeCloseTo(20, 1);
  });

  it('recognises an ellipse drawn as two elliptical arcs (Visio draws its stock ellipse that way)', async () => {
    const arcs =
      `<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${cell('X', 0)}${cell('Y', 0.5)}</Row>` +
      `<Row T="EllipticalArcTo" IX="2">${cell('X', 2)}${cell('Y', 0.5)}${cell('A', 1)}${cell('B', 1)}${cell('C', 0)}${cell('D', 2)}</Row>` +
      `<Row T="EllipticalArcTo" IX="3">${cell('X', 0)}${cell('Y', 0.5)}${cell('A', 1)}${cell('B', 0)}${cell('C', 0)}${cell('D', 2)}</Row></Section>`;
    const { xml } = await one(shape(1, box(3, 4, 2, 1), arcs));
    expect(cellOf(xml, 's1').style).toMatch(/^ellipse;/);
  });

  it('keeps any other outline as an SVG path image, sanitised, with the label as text', async () => {
    const sanitize = vi.fn((svg: string) => svg);
    const body = shape(1, box(3, 4, 2, 1) + cell('FillForegnd', '#FF8800'), triangleGeo(2, 1) + '<Text>Hello</Text>');
    const r = await importVsdx(buildVsdx({ pages: [`<Shapes>${body}</Shapes>`] }), { sanitizeSvg: sanitize });
    const c = cellOf(r.pages[0].modelXml, 's1');
    expect(styleMap(c.style).shape).toBe('image');
    expect(c.value).toBe('Hello');
    const svg = decodeSvg(c.style);
    expect(svg).toContain('<path d="M0 96L192 96L96 0L0 96"');
    expect(svg).toContain('fill="#FF8800"');
    expect(sanitize).toHaveBeenCalledTimes(1);
    expect(r.warnings.join()).toMatch(/custom outline/);
  });

  it('draws arcs with the bulge on the right of the direction of travel', async () => {
    // A half circle from (0,0) to (2,0) bulging down (to the right of travel): sweep 0 on the page.
    const geo = `<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${cell('X', 0)}${cell('Y', 1)}</Row><Row T="ArcTo" IX="2">${cell('X', 2)}${cell('Y', 1)}${cell('A', 1)}</Row><Row T="LineTo" IX="3">${cell('X', 0)}${cell('Y', 1)}</Row></Section>`;
    const { xml } = await one(shape(1, box(3, 4, 2, 1), geo));
    expect(decodeSvg(cellOf(xml, 's1').style)).toContain('A96 96 0 0 0 192 0');
  });

  it('falls back to a filled box when the sanitiser refuses the SVG', async () => {
    const r = await importVsdx(buildVsdx({ pages: [`<Shapes>${shape(1, box(3, 4, 2, 1), triangleGeo(2, 1))}</Shapes>`] }), { sanitizeSvg: () => '' });
    const s = styleMap(cellOf(r.pages[0].modelXml, 's1').style);
    expect(s.shape).toBeUndefined();
    expect(s.fillColor).toBeDefined();
    expect(r.warnings.join()).toMatch(/filled box/);
  });

  it('turns ForeignData into shape=image and never reads an external or escaping target', async () => {
    const foreign = (id: number, rid: string) =>
      `<Shape ID="${id}" Type="Foreign">${box(2, 4, 1, 1)}<ForeignData ForeignType="Bitmap" CompressionType="PNG"><Rel r:id="${rid}"/></ForeignData></Shape>`;
    const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
    const r = await importVsdx(
      buildVsdx({
        pages: [`<Shapes>${foreign(1, 'rId1')}${foreign(2, 'rId2')}${foreign(3, 'rId3')}</Shapes>`],
        files: {
          'visio/media/image1.png': PNG_1PX,
          'visio/pages/_rels/page1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${T}" Target="../media/image1.png"/><Relationship Id="rId2" Type="${T}" Target="http://example.com/x.png" TargetMode="External"/><Relationship Id="rId3" Type="${T}" Target="../../../etc/passwd"/></Relationships>`,
        },
      }),
    );
    const xml = r.pages[0].modelXml;
    expect(styleMap(cellOf(xml, 's1').style)).toMatchObject({ shape: 'image' });
    expect(cellOf(xml, 's1').style).toContain('image=data:image/png,iVBOR');
    expect(cellOf(xml, 's2').style).not.toContain('data:');
    expect(cellOf(xml, 's2').style).not.toContain('http');
    expect(r.warnings.join()).toMatch(/2 pictures not imported/);
  });
});

describe('inheritance', () => {
  it('takes cells from the Master shape and the stylesheet chain, using results and never formulas', async () => {
    const master = `<Shapes><Shape ID="1" Type="Shape">${cell('Width', 2) + cell('Height', 1) + cell('LineColor', '#FF0000') + cell('FillForegnd', '#0000FF')}${rectGeo(2, 1)}<Text>from master</Text></Shape></Shapes>`;
    const { xml } = await one(
      `<Shape ID="7" Type="Shape" Master="1">${box(2, 4, 2, 1)}</Shape>` +
        // Line colour comes from stylesheet 6, which inherits from 5.
        `<Shape ID="8" Type="Shape" LineStyle="6">${box(6, 4, 2, 1)}${rectGeo(2, 1)}</Shape>` +
        // The result (V) is used; the formula (F) is not evaluated.
        `<Shape ID="9" Type="Shape">${cell('PinX', 3)}${cell('PinY', 2)}${cell('Width', 2, 'Width*100+OPENTEXTWIN()')}${cell('Height', 1, 'CALLTHIS(&quot;cmd&quot;)')}${cell('LocPinX', 1)}${cell('LocPinY', 0.5)}${rectGeo(2, 1)}</Shape>`,
      {
        masters: { '1': master },
        styleSheets: `<StyleSheet ID="5"><Cell N="LineColor" V="#00AA00"/></StyleSheet><StyleSheet ID="6" LineStyle="5"><Cell N="LineWeight" V="0.05"/></StyleSheet>`,
      },
    );
    const a = cellOf(xml, 's7');
    expect(styleMap(a.style)).toMatchObject({ strokeColor: '#FF0000', fillColor: '#0000FF' });
    expect(a.value).toBe('from master');
    expect([a.w, a.h]).toEqual([192, 96]);
    const b = styleMap(cellOf(xml, 's8').style);
    expect(b.strokeColor).toBe('#00AA00');
    expect(b.strokeWidth).toBe('4.8');
    const c = cellOf(xml, 's9');
    expect([c.w, c.h]).toEqual([192, 96]);
  });

  it('resolves a palette colour index and ignores anything that is not a colour', async () => {
    const { xml } = await one(shape(1, box(2, 4, 2, 1) + cell('LineColor', '24') + cell('FillForegnd', 'red;shape=cloud'), rectGeo(2, 1)));
    const s = styleMap(cellOf(xml, 's1').style);
    expect(s.strokeColor).toBe('#123456');
    expect(s.fillColor).toBe('#FFFFFF');
    expect(s.shape).toBeUndefined();
  });

  it('inherits sparse rows cell by cell and scales master geometry to a resized instance', async () => {
    // The master is 2 x 1 with a triangle; the instance is 4 x 2 and writes no geometry of its own.
    const master = `<Shapes><Shape ID="1" Type="Shape">${cell('Width', 2) + cell('Height', 1)}${triangleGeo(2, 1)}</Shape></Shapes>`;
    const { xml } = await one(`<Shape ID="7" Type="Shape" Master="1">${box(5, 4, 4, 2)}</Shape>`, { masters: { '1': master } });
    const svg = decodeSvg(cellOf(xml, 's7').style);
    // Scaled to 4 x 2 inches: 384 x 192 px, apex at the middle of the top edge.
    expect(svg).toContain('M0 192L384 192L192 0L0 192');
  });

  it('terminates on a Master that refers to itself', async () => {
    const master = `<Shapes><Shape ID="1" Type="Shape" Master="1">${cell('Width', 2) + cell('Height', 1)}${rectGeo(2, 1)}</Shape></Shapes>`;
    const { xml } = await one(`<Shape ID="7" Type="Shape" Master="1">${box(5, 4, 2, 1)}</Shape>`, { masters: { '1': master } });
    expect(cellOf(xml, 's7').w).toBe(192);
  });
});

describe('connectors', () => {
  const two = shape(1, box(2, 6, 2, 1), rectGeo(2, 1)) + shape(2, box(7, 2, 2, 1), rectGeo(2, 1));
  const connector = (id: number, ends: string, text = '') =>
    `<Shape ID="${id}" Type="Shape">${ends}${cell('EndArrow', 13)}${cell('LineColor', '#333333')}<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1"><Cell N="X" V="0"/><Cell N="Y" V="0"/></Row></Section>${text}</Shape>`;
  const ends = (bx: number, by: number, ex: number, ey: number) =>
    cell('BeginX', bx) + cell('BeginY', by) + cell('EndX', ex) + cell('EndY', ey) + cell('PinX', 0) + cell('PinY', 0) + cell('Width', 1) + cell('Height', 1);
  const glue = (from: number, begin: number, end: number) =>
    `<Connect FromSheet="${from}" FromCell="BeginX" FromPart="9" ToSheet="${begin}" ToCell="Connections.X1" ToPart="100"/><Connect FromSheet="${from}" FromCell="EndX" FromPart="12" ToSheet="${end}" ToCell="PinX" ToPart="3"/>`;

  it('makes a glued connector an unpinned libavoid edge between the shapes, dropping its path', async () => {
    const r = await importVsdx(buildVsdx({ pages: [`<Shapes>${two}${connector(3, ends(3, 6, 7, 2), '<Text>link</Text>')}</Shapes><Connects>${glue(3, 1, 2)}</Connects>`] }));
    const e = cellOf(r.pages[0].modelXml, 'e3');
    expect(e).toMatchObject({ source: 's1', target: 's2', value: 'link', parent: '1' });
    const s = styleMap(e.style);
    expect(s.libavoid).toBe('1');
    expect(s.libavoid_pinned).toBeUndefined();
    expect(s.strokeColor).toBe('#333333');
    expect(s.endArrow).toBe('classic');
    expect(e.points).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('leaves an unglued end as a point and does not mark the edge for routing', async () => {
    const glueBegin = '<Connect FromSheet="3" FromCell="BeginX" FromPart="9" ToSheet="1" ToCell="PinX" ToPart="3"/>';
    const r = await importVsdx(buildVsdx({ pages: [`<Shapes>${two}${connector(3, ends(3, 6, 8, 1))}</Shapes><Connects>${glueBegin}</Connects>`] }));
    const e = cellOf(r.pages[0].modelXml, 'e3');
    expect(e.source).toBe('s1');
    expect(e.target).toBeUndefined();
    expect(e.points).toEqual([{ as: 'targetPoint', x: 768, y: 672 }]);
    expect(styleMap(e.style).libavoid).toBeUndefined();
    expect(r.warnings.join()).toMatch(/not attached at both ends/);
  });

  it('stands a junction dot in for a connector glued to another connector', async () => {
    const r = await importVsdx(
      buildVsdx({ pages: [`<Shapes>${two}${connector(3, ends(3, 6, 7, 2))}${connector(4, ends(5, 4, 7, 2))}</Shapes><Connects>${glue(3, 1, 2)}${glue(4, 3, 2)}</Connects>`] }),
    );
    const xml = r.pages[0].modelXml;
    const e = cellOf(xml, 'e4');
    expect(e.source).toMatch(/^je4/);
    expect(e.target).toBe('s2');
    expect(styleMap(e.style).libavoid).toBe('1');
    const j = cellOf(xml, e.source!);
    expect(j).toMatchObject({ w: 8, h: 8, x: 5 * 96 - 4, y: (8 - 4) * 96 - 4 });
    expect(r.warnings.join()).toMatch(/branch/);
  });
});

describe('text, data, pages and layers', () => {
  it('reads plain text with fields, and keeps script text literal', async () => {
    const t = `<Text><cp IX="0"/>a &lt;script&gt;alert(1)&lt;/script&gt; <fld IX="0">field</fld>\nline 2\n</Text>`;
    const { xml } = await one(shape(1, box(2, 4, 2, 1), rectGeo(2, 1) + t));
    const c = cellOf(xml, 's1');
    expect(c.value).toBe('a <script>alert(1)</script> field\nline 2');
    expect(c.style).toContain('html=0');
    expect(xml).not.toContain('<script');
    expect(parse(xml).getElementsByTagName('parsererror')).toHaveLength(0);
  });

  it('turns Shape Data into attributes on an object, sanitising names', async () => {
    const prop = (n: string, label: string, v: string) => `<Row N="${n}">${cell('Label', label)}${cell('Value', v)}</Row>`;
    const rows = `${prop('r', 'role', 'core')}${prop('x', 'id', 'sneaky')}${prop('y', 'a b&quot;&gt;&lt;x', 'v&quot;&amp;&lt;')}${prop('z', 'empty', '')}`;
    const { xml } = await one(shape(1, box(2, 4, 2, 1), `${rectGeo(2, 1)}<Section N="Property">${rows}</Section>`));
    const a = cellOf(xml, 's1').attrs;
    expect(a).toMatchObject({ role: 'core', id_: 'sneaky', a_b___x: 'v"&<' });
    expect(a.empty).toBeUndefined();
    expect(a.id).toBe('s1');
  });

  it('reads every page, and turns layers into layers', async () => {
    const layerRows = `<Row IX="0">${cell('Name', 'Core')}${cell('Visible', 1)}</Row><Row IX="1">${cell('Name', 'Hidden')}${cell('Visible', 0)}${cell('Lock', 1)}</Row>`;
    const r = await importVsdx(
      buildVsdx({
        layerRows,
        pages: [`<Shapes>${shape(1, box(2, 4, 2, 1) + cell('LayerMember', '1'), rectGeo(2, 1))}${shape(2, box(6, 4, 2, 1), rectGeo(2, 1))}</Shapes>`, `<Shapes>${shape(1, box(2, 4, 2, 1), rectGeo(2, 1))}</Shapes>`],
      }),
    );
    expect(r.pages.map((p) => p.name)).toEqual(['Page-1', 'Page-2']);
    const xml = r.pages[0].modelXml;
    expect(cellOf(xml, 's1').parent).toBe('layer1');
    expect(cellOf(xml, 's2').parent).toBe('1');
    const d = parse(xml);
    const layer = (id: string) => Array.from(d.getElementsByTagName('mxCell')).find((c) => c.getAttribute('id') === id)!;
    expect(layer('1').getAttribute('value')).toBe('Core');
    expect(layer('layer1').getAttribute('visible')).toBe('0');
    expect(layer('layer1').getAttribute('style')).toBe('locked=1');
  });

  it('restores draw.io ids and styles from our own export markers', async () => {
    const hidden = (n: string, v: string) => `<Row N="${n}">${cell('Label', n)}${cell('Value', v)}${cell('Invisible', 1)}</Row>`;
    const { xml } = await one(shape(1, box(2, 4, 2, 1), `${rectGeo(2, 1)}<Section N="Property">${hidden('drawio_id', 'n1')}${hidden('drawio_style', 'shape=cloud;fillColor=#abcdef')}</Section>`));
    expect(cellOf(xml, 'n1').style).toBe('shape=cloud;fillColor=#abcdef');
  });
});
