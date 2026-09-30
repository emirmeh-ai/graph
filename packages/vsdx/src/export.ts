/**
 * draw.io file to Visio `.vsdx`: an OPC zip of XML parts (fflate). Every page is exported; shapes become Visio shapes with
 * local geometry, edges become glued 1-D connectors following the routed path, groups keep relative coordinates, layers
 * become Visio layers, and PNG images become ForeignData. Anything Visio cannot express is approximated and counted in
 * `warnings`. Only the writer lives here; nothing in it evaluates or fetches anything.
 */
import { zipSync } from 'fflate';
import { parseDrawioFile } from '@graph/drawio/import';
import { parsePage, type PageModel, type VertexModel } from './exportModel';
import { layerSection, shapeKind, writePage, type FallbackKind, type PageContext } from './exportPage';
import type { Rasterise, VsdxExportInput, VsdxExportResult } from './exportTypes';
import { cell, escapeXml, NS_MAIN, NS_PKG_REL, NS_REL, XML_HEAD } from './exportXml';

export type { ModelGeometry, Rasterise, VsdxExportInput, VsdxExportResult } from './exportTypes';

const REL = {
  document: 'http://schemas.microsoft.com/visio/2010/relationships/document',
  pages: 'http://schemas.microsoft.com/visio/2010/relationships/pages',
  page: 'http://schemas.microsoft.com/visio/2010/relationships/page',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
};

const enc = new TextEncoder();
const rels = (items: { id: string; type: string; target: string }[]): string =>
  `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">${items.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;

const FALLBACK_TEXT: Record<FallbackKind, (n: number) => string> = {
  stencil: (n) => `${n} stencil shape${n === 1 ? '' : 's'} drawn as plain rectangles`,
  shape: (n) => `${n} shape${n === 1 ? '' : 's'} with a geometry Visio export does not support drawn as rectangles`,
  gradient: (n) => `${n} gradient fill${n === 1 ? '' : 's'} written as flat colour`,
  shadow: (n) => `${n} shadow${n === 1 ? '' : 's'} dropped`,
  opacity: (n) => `${n} whole-shape opacity setting${n === 1 ? '' : 's'} dropped (fill and line opacity are kept)`,
  curved: (n) => `${n} curved connector${n === 1 ? '' : 's'} drawn as straight segments`,
  richText: (n) => `${n} label${n === 1 ? '' : 's'} with bold, colour or links flattened to plain text`,
  font: (n) => `${n} font choice${n === 1 ? '' : 's'} not carried over (default font used)`,
  arrow: (n) => `${n} arrowhead${n === 1 ? '' : 's'} of an unsupported kind drawn as a filled triangle`,
  colour: (n) => `${n} colour${n === 1 ? ' that is not a hex value' : 's that are not hex values'} replaced by the default`,
  image: (n) => `${n} image${n === 1 ? '' : 's'} not embedded (remote, unreadable, or SVG without a rasteriser) drawn as rectangles`,
  hidden: (n) => `${n} hidden shape${n === 1 ? '' : 's'} left out`,
  layers: (n) => `${n} layer${n === 1 ? '' : 's'} flattened`,
  noEnds: (n) => `${n} connector${n === 1 ? '' : 's'} with no ends skipped`,
};

/** A decoded image: bytes and file extension for `visio/media`. */
interface Media {
  path: string;
  bytes: Uint8Array;
}

function decodeDataUri(uri: string): { mime: string; bytes: Uint8Array | null; text?: string } | null {
  const m = /^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]*)$/i.exec(uri);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const payload = m[3];
  try {
    // draw.io writes `data:image/png,<base64>` without the `;base64` marker (a `;` would split the style string).
    const looksBase64 = !!m[2] || /^[A-Za-z0-9+/=\s]+$/.test(payload);
    if (mime === 'image/svg+xml') {
      const text = looksBase64 ? new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/\s+/g, '')), (c) => c.charCodeAt(0))) : decodeURIComponent(payload);
      return { mime, bytes: null, text };
    }
    if (!looksBase64) return null;
    return { mime, bytes: Uint8Array.from(atob(payload.replace(/\s+/g, '')), (c) => c.charCodeAt(0)) };
  } catch {
    return null;
  }
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPG_MAGIC = [0xff, 0xd8, 0xff];
const startsWith = (b: Uint8Array, magic: number[]) => magic.every((x, i) => b[i] === x);

const isSvg = (t: string) => /<svg[\s>]/i.test(t);

/** Finds every image vertex of a page and turns it into a media file. Returns vertex id to media. */
async function resolveImages(page: PageModel, rasterise: Rasterise | undefined, pool: Map<string, Media>): Promise<Map<string, Media>> {
  const out = new Map<string, Media>();
  const visit = async (v: VertexModel) => {
    if (shapeKind(v.style, v.children.length > 0).kind === 'image') {
      const src = v.style.map.get('image') ?? '';
      const decoded = decodeDataUri(src);
      let media: Media | undefined;
      if (decoded) {
        const w = Math.max(1, Math.ceil(v.w * 2));
        const h = Math.max(1, Math.ceil(v.h * 2));
        const key = decoded.text !== undefined ? `svg:${w}x${h}:${src}` : `raw:${src}`;
        media = pool.get(key);
        if (!media) {
          let bytes: Uint8Array | undefined;
          if (decoded.text !== undefined) {
            if (rasterise && isSvg(decoded.text)) {
              try {
                bytes = await rasterise(decoded.text, w, h);
              } catch {
                bytes = undefined;
              }
            }
            if (bytes && !startsWith(bytes, PNG_MAGIC)) bytes = undefined;
            if (bytes) media = { path: `image${pool.size + 1}.png`, bytes };
          } else if (decoded.bytes && startsWith(decoded.bytes, PNG_MAGIC)) media = { path: `image${pool.size + 1}.png`, bytes: decoded.bytes };
          else if (decoded.bytes && startsWith(decoded.bytes, JPG_MAGIC)) media = { path: `image${pool.size + 1}.jpg`, bytes: decoded.bytes };
          if (media) pool.set(key, media);
        }
      }
      if (media) out.set(v.id, media);
    }
    for (const c of v.children) await visit(c);
  };
  for (const v of page.vertices) await visit(v);
  return out;
}

const pageName = (raw: string | undefined, index: number, used: Set<string>): string => {
  const base = (raw?.trim() || `Page-${index + 1}`).replace(/[\u0000-\u001f]/g, ' ').slice(0, 31);
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base.slice(0, 28)}-${i}`;
  used.add(name);
  return name;
};

export async function exportVsdx(input: VsdxExportInput): Promise<VsdxExportResult> {
  const keepLayers = input.layers !== false;
  const file = await parseDrawioFile(input.drawio);
  if (!file.pages.length) throw new Error('The diagram has no pages.');
  const active = input.activePage ?? 0;
  const usedNames = new Set<string>();
  const counts = new Map<FallbackKind, number>();
  const stats = { pages: 0, shapes: 0, connectors: 0, images: 0 };
  const pool = new Map<string, Media>();
  const parts: Record<string, Uint8Array> = {};
  const pageEntries: string[] = [];
  const pageRels: { id: string; type: string; target: string }[] = [];
  const overrides: string[] = [];

  for (let i = 0; i < file.pages.length; i++) {
    const src = file.pages[i];
    const name = pageName(src.name, i, usedNames);
    const page = parsePage(src.modelXml, name, { keepLayers, geometry: i === active ? input.geometry : undefined });
    const media = await resolveImages(page, input.rasterise, pool);
    const pageRelItems: { id: string; type: string; target: string }[] = [];
    const mediaRel = new Map<string, string>();
    const images = new Map<string, { rel: string; jpeg: boolean }>();
    for (const [vid, m] of media) {
      let rid = mediaRel.get(m.path);
      if (!rid) {
        rid = `rId${pageRelItems.length + 1}`;
        mediaRel.set(m.path, rid);
        pageRelItems.push({ id: rid, type: REL.image, target: `../media/${m.path}` });
      }
      images.set(vid, { rel: rid, jpeg: m.path.endsWith('.jpg') });
    }
    const ctx: PageContext = {
      fallback: (k) => counts.set(k, (counts.get(k) ?? 0) + 1),
      image: (vid) => images.get(vid),
      counts: { shapes: 0, connectors: 0 },
    };
    if (page.skippedHidden) counts.set('hidden', (counts.get('hidden') ?? 0) + page.skippedHidden);
    if (!keepLayers && page.layers.length > 1) counts.set('layers', (counts.get('layers') ?? 0) + page.layers.length);
    const written = writePage(page, ctx, keepLayers);
    stats.pages++;
    stats.shapes += ctx.counts.shapes;
    stats.connectors += ctx.counts.connectors;
    stats.images += media.size;
    const n = i + 1;
    parts[`visio/pages/page${n}.xml`] = enc.encode(written.xml);
    if (pageRelItems.length) parts[`visio/pages/_rels/page${n}.xml.rels`] = enc.encode(rels(pageRelItems));
    overrides.push(`<Override PartName="/visio/pages/page${n}.xml" ContentType="application/vnd.ms-visio.page+xml"/>`);
    pageRels.push({ id: `rId${n}`, type: REL.page, target: `page${n}.xml` });
    pageEntries.push(
      `<Page ID="${i}" NameU="${escapeXml(name)}" Name="${escapeXml(name)}" ViewScale="-1"><PageSheet LineStyle="0" FillStyle="0" TextStyle="0">` +
        `${cell('PageWidth', written.widthIn)}${cell('PageHeight', written.heightIn)}${cell('PageScale', 1)}${cell('DrawingScale', 1)}${cell('DrawingSizeType', 1)}${cell('DrawingScaleType', 0)}` +
        `${keepLayers ? layerSection(page) : ''}</PageSheet><Rel r:id="rId${n}"/></Page>`,
    );
  }
  for (const m of pool.values()) parts[`visio/media/${m.path}`] = m.bytes;

  const now = (input.now ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  parts['[Content_Types].xml'] = enc.encode(
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>` +
      `<Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/>` +
      `<Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>` +
      `${overrides.join('')}` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
  );
  parts['_rels/.rels'] = enc.encode(
    rels([
      { id: 'rId1', type: REL.document, target: 'visio/document.xml' },
      { id: 'rId2', type: REL.core, target: 'docProps/core.xml' },
      { id: 'rId3', type: REL.app, target: 'docProps/app.xml' },
    ]),
  );
  parts['docProps/core.xml'] = enc.encode(
    `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${escapeXml(input.name)}</dc:title><dc:creator>Graph</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
  );
  parts['docProps/app.xml'] = enc.encode(
    `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Graph</Application><Pages>${stats.pages}</Pages></Properties>`,
  );
  parts['visio/document.xml'] = enc.encode(
    `${XML_HEAD}<VisioDocument xmlns="${NS_MAIN}" xmlns:r="${NS_REL}" xml:space="preserve">` +
      `<DocumentSettings TopPage="0" DefaultTextStyle="0" DefaultLineStyle="0" DefaultFillStyle="0"><GlueSettings>9</GlueSettings><SnapSettings>65847</SnapSettings><SnapExtensions>34</SnapExtensions><DynamicGridEnabled>1</DynamicGridEnabled></DocumentSettings>` +
      `<Colors/><FaceNames/>` +
      `<StyleSheets><StyleSheet ID="0" NameU="No Style" Name="No Style">${[
        cell('EnableLineProps', 1),
        cell('EnableFillProps', 1),
        cell('EnableTextProps', 1),
        cell('LineWeight', 0.01041666666666667),
        cell('LineColor', '#000000'),
        cell('LinePattern', 1),
        cell('FillForegnd', '#FFFFFF'),
        cell('FillBkgnd', '#000000'),
        cell('FillPattern', 1),
      ].join('')}</StyleSheet></StyleSheets></VisioDocument>`,
  );
  parts['visio/_rels/document.xml.rels'] = enc.encode(rels([{ id: 'rId1', type: REL.pages, target: 'pages/pages.xml' }]));
  parts['visio/pages/pages.xml'] = enc.encode(`${XML_HEAD}<Pages xmlns="${NS_MAIN}" xmlns:r="${NS_REL}" xml:space="preserve">${pageEntries.join('')}</Pages>`);
  parts['visio/pages/_rels/pages.xml.rels'] = enc.encode(rels(pageRels));

  // `[Content_Types].xml` first, as OPC readers expect. A fixed timestamp keeps the output reproducible.
  const ordered: Record<string, Uint8Array> = { '[Content_Types].xml': parts['[Content_Types].xml'] };
  for (const k of Object.keys(parts).sort()) if (k !== '[Content_Types].xml') ordered[k] = parts[k];
  const bytes = zipSync(ordered, { level: 6, mtime: new Date('2000-01-01T00:00:00Z') });
  const warnings = [...counts].map(([k, n]) => FALLBACK_TEXT[k](n));
  return { bytes, warnings, stats };
}
