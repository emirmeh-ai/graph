/** Builds small `.vsdx` packages by hand for the importer tests. */
import { zipSync } from 'fflate';

const enc = new TextEncoder();
export const NS = 'http://schemas.microsoft.com/office/visio/2012/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const V = 'http://schemas.microsoft.com/visio/2010/relationships';
const rels = (items: [string, string, string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('')}</Relationships>`;

export interface PackageSpec {
  /** Body of each page: the `<Shapes>...</Shapes>` and optional `<Connects>`. */
  pages: string[];
  pageHeight?: number;
  /** Master contents (`<Shapes>` XML) by master ID. */
  masters?: Record<string, string>;
  /** Extra `<StyleSheet>` XML for the document. */
  styleSheets?: string;
  /** Extra files, path to bytes or text. */
  files?: Record<string, Uint8Array | string>;
  /** Page-sheet Layer rows, as `<Row>` XML. */
  layerRows?: string;
}

export function buildVsdx(spec: PackageSpec): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, t: string | Uint8Array) => (files[p] = typeof t === 'string' ? enc.encode(t) : t);
  const masterIds = Object.keys(spec.masters ?? {});
  put('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  put('_rels/.rels', rels([['rId1', `${V}/document`, 'visio/document.xml']]));
  put(
    'visio/document.xml',
    `<VisioDocument xmlns="${NS}" xmlns:r="${R}"><Colors><ColorEntry IX="24" RGB="#123456"/></Colors><StyleSheets><StyleSheet ID="0" NameU="No Style"><Cell N="LineColor" V="#000000"/><Cell N="LineWeight" V="0.01041666666666667"/><Cell N="LinePattern" V="1"/><Cell N="FillForegnd" V="#FFFFFF"/><Cell N="FillPattern" V="1"/></StyleSheet>${spec.styleSheets ?? ''}</StyleSheets></VisioDocument>`,
  );
  put('visio/_rels/document.xml.rels', rels([['rId1', `${V}/pages`, 'pages/pages.xml'], ...(masterIds.length ? [['rId2', `${V}/masters`, 'masters/masters.xml'] as [string, string, string]] : [])]));
  put(
    'visio/pages/pages.xml',
    `<Pages xmlns="${NS}" xmlns:r="${R}">${spec.pages
      .map(
        (_, i) =>
          `<Page ID="${i}" NameU="Page-${i + 1}" Name="Page-${i + 1}"><PageSheet><Cell N="PageWidth" V="10"/><Cell N="PageHeight" V="${spec.pageHeight ?? 8}"/>${spec.layerRows ? `<Section N="Layer">${spec.layerRows}</Section>` : ''}</PageSheet><Rel r:id="rId${i + 1}"/></Page>`,
      )
      .join('')}</Pages>`,
  );
  put('visio/pages/_rels/pages.xml.rels', rels(spec.pages.map((_, i): [string, string, string] => [`rId${i + 1}`, `${V}/page`, `page${i + 1}.xml`])));
  spec.pages.forEach((body, i) => put(`visio/pages/page${i + 1}.xml`, `<PageContents xmlns="${NS}" xmlns:r="${R}">${body}</PageContents>`));
  if (masterIds.length) {
    put('visio/masters/_rels/masters.xml.rels', rels(masterIds.map((id): [string, string, string] => [`rId${id}`, `${V}/master`, `master${id}.xml`])));
    put('visio/masters/masters.xml', `<Masters xmlns="${NS}" xmlns:r="${R}">${masterIds.map((id) => `<Master ID="${id}" NameU="M${id}"><Rel r:id="rId${id}"/></Master>`).join('')}</Masters>`);
    for (const id of masterIds) put(`visio/masters/master${id}.xml`, `<MasterContents xmlns="${NS}" xmlns:r="${R}">${spec.masters![id]}</MasterContents>`);
  }
  for (const [p, c] of Object.entries(spec.files ?? {})) put(p, c);
  return zipSync(files);
}

export const cell = (n: string, v: string | number, f?: string) => `<Cell N="${n}" V="${v}"${f ? ` F="${f}"` : ''}/>`;
export const box = (pinX: number, pinY: number, w: number, h: number) => cell('PinX', pinX) + cell('PinY', pinY) + cell('Width', w) + cell('Height', h) + cell('LocPinX', w / 2) + cell('LocPinY', h / 2);
const row = (t: string, ix: number, x: number, y: number) => `<Row T="${t}" IX="${ix}">${cell('X', x)}${cell('Y', y)}</Row>`;
/** A closed rectangle Geometry section. */
export const rectGeo = (w: number, h: number) => `<Section N="Geometry" IX="0">${row('MoveTo', 1, 0, 0)}${row('LineTo', 2, w, 0)}${row('LineTo', 3, w, h)}${row('LineTo', 4, 0, h)}${row('LineTo', 5, 0, 0)}</Section>`;
/** A triangle: not one of the shapes draw.io has natively. */
export const triangleGeo = (w: number, h: number) => `<Section N="Geometry" IX="0">${row('MoveTo', 1, 0, 0)}${row('LineTo', 2, w, 0)}${row('LineTo', 3, w / 2, h)}${row('LineTo', 4, 0, 0)}</Section>`;

export const parse = (xml: string): Document => new DOMParser().parseFromString(xml, 'text/xml');
/** A cell by id, as a plain object. */
export function cellOf(xml: string, id: string) {
  const d = parse(xml);
  const all = Array.from(d.getElementsByTagName('mxCell'));
  const c = all.find((x) => x.getAttribute('id') === id) ?? all.find((x) => x.parentElement?.getAttribute('id') === id);
  if (!c) throw new Error(`no cell ${id}`);
  const wrapper = c.parentElement?.tagName === 'object' ? c.parentElement : undefined;
  const g = c.getElementsByTagName('mxGeometry')[0];
  const n = (k: string) => Number(g?.getAttribute(k));
  return {
    style: c.getAttribute('style') ?? '',
    value: wrapper ? (wrapper.getAttribute('label') ?? '') : (c.getAttribute('value') ?? ''),
    parent: c.getAttribute('parent') ?? '',
    source: c.getAttribute('source') ?? undefined,
    target: c.getAttribute('target') ?? undefined,
    x: n('x'),
    y: n('y'),
    w: n('width'),
    h: n('height'),
    attrs: wrapper ? Object.fromEntries(Array.from(wrapper.attributes).map((a) => [a.name, a.value])) : {},
    points: Array.from(c.getElementsByTagName('mxPoint')).map((p) => ({ as: p.getAttribute('as'), x: Number(p.getAttribute('x')), y: Number(p.getAttribute('y')) })),
  };
}
export const styleMap = (s: string): Record<string, string> => Object.fromEntries(s.split(';').filter(Boolean).map((t) => (t.includes('=') ? [t.slice(0, t.indexOf('=')), t.slice(t.indexOf('=') + 1)] : [t, ''])));
