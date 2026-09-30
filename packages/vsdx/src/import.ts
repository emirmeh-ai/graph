/**
 * Visio `.vsdx` to draw.io pages. An OPC zip is read with hard limits (see `importZip`), the relationships are followed
 * from the package root to the document, its masters and its pages, and each page is converted (`importPage`).
 * Formulas are never evaluated: only the results Visio stored are used. Nothing here fetches or runs anything.
 */
import { DEFAULT_LIMITS, openPackage, relId, type ImportLimits } from './importZip';
import { convertPage, type LayerInfo, type WarnKind } from './importPage';
import { kids, loadDoc, loadMasters, numOf } from './importSheet';

export type { ImportLimits } from './importZip';
export { DEFAULT_LIMITS } from './importZip';

export interface VsdxImportOptions {
  limits?: Partial<ImportLimits>;
  /** Cleans SVG text before it is embedded (the app passes its DOMPurify wrapper). It returns '' to refuse a file. */
  sanitizeSvg?: (svg: string) => string;
}

export interface VsdxImportPage {
  name: string;
  /** A complete `<mxGraphModel>`. */
  modelXml: string;
}

export interface VsdxImportResult {
  pages: VsdxImportPage[];
  warnings: string[];
}

const TEXT: Record<WarnKind, (n: number) => string> = {
  svg: (n) => `${n} shape${n === 1 ? '' : 's'} with a custom outline kept as a picture of the outline (not editable as a shape)`,
  image: (n) => `${n} picture${n === 1 ? '' : 's'} not imported (only PNG, JPEG, GIF and BMP are read, within the size limits)`,
  dangling: (n) => `${n} connector${n === 1 ? ' is' : 's are'} not attached at both ends and will not re-route`,
  guide: (n) => `${n} guide${n === 1 ? '' : 's'} left out`,
  rotatedGroup: (n) => `${n} rotated group${n === 1 ? '' : 's'}: the group is rotated but its contents keep their unrotated layout`,
  richText: (n) => `${n} label${n === 1 ? '' : 's'} with mixed formatting imported as plain text with the first run's font`,
  arrow: (n) => `${n} arrowhead${n === 1 ? '' : 's'} of an unsupported kind drawn as a filled triangle`,
  shapeCap: (n) => `${n} shape${n === 1 ? '' : 's'} left out because the file is larger than the import limit`,
  approximated: (n) => `${n} shape${n === 1 ? '' : 's'} drawn as a filled box`,
  junction: (n) => `${n} connector${n === 1 ? ' branches' : 's branch'} from another connector; a small dot was added at each branch point`,
  skipped: (n) => `${n} shape${n === 1 ? '' : 's'} with nothing to draw (no outline, text or picture) left out`,
};

const REL = { document: '/document', pages: '/pages', masters: '/masters' };
const local = (e: Element) => e.localName || e.tagName;

export async function importVsdx(bytes: Uint8Array, options: VsdxImportOptions = {}): Promise<VsdxImportResult> {
  const limits: ImportLimits = { ...DEFAULT_LIMITS, ...options.limits };
  const pkg = openPackage(bytes, limits);

  const root = pkg.rels('');
  const docRel = [...root.values()].find((r) => r.type.endsWith(REL.document) && !r.external);
  const documentPath = docRel?.path ?? (pkg.has('visio/document.xml') ? 'visio/document.xml' : undefined);
  if (!documentPath) throw new Error('This does not look like a Visio drawing (no document part).');
  const docRels = pkg.rels(documentPath);
  const pagesRel = [...docRels.values()].find((r) => r.type.endsWith(REL.pages) && !r.external);
  const mastersRel = [...docRels.values()].find((r) => r.type.endsWith(REL.masters) && !r.external);
  if (!pagesRel) throw new Error('The Visio file has no pages.');

  const doc = loadDoc(pkg, documentPath, limits.depth, limits.sheetWork);
  if (mastersRel) loadMasters(doc, mastersRel.path);

  const pagesDoc = pkg.xml(pagesRel.path);
  if (!pagesDoc) throw new Error('The Visio file has no pages.');
  const pageRels = pkg.rels(pagesRel.path);
  const counts = new Map<WarnKind, number>();
  const warn = (k: WarnKind, n = 1) => counts.set(k, (counts.get(k) ?? 0) + n);
  const budget = { shapes: 0, media: 0 };
  const media = new Map<string, string | null>();
  const pages: VsdxImportPage[] = [];
  const warnings: string[] = [];
  const usedNames = new Set<string>();
  let background = 0;

  const pageEls = Array.from(pagesDoc.getElementsByTagName('Page'));
  if (pageEls.length > limits.pages) throw new Error(`The file has more than ${limits.pages} pages.`);
  for (const [i, p] of pageEls.entries()) {
    if (p.getAttribute('Background') === '1') {
      background++;
      continue;
    }
    const rel = Array.from(p.children).find((c) => local(c) === 'Rel');
    const target = rel ? pageRels.get(relId(rel) ?? '') : undefined;
    const part = target && !target.external ? pkg.xml(target.path) : undefined;
    if (!target || !part) continue;
    const sheet = Array.from(p.children).find((c) => local(c) === 'PageSheet');
    const cell = (n: string) => kids(sheet ?? p, 'Cell').find((c) => c.getAttribute('N') === n)?.getAttribute('V') ?? undefined;
    const layerSection = sheet ? kids(sheet, 'Section').find((s) => s.getAttribute('N') === 'Layer') : undefined;
    const layers: LayerInfo[] = layerSection
      ? kids(layerSection, 'Row').map((r) => {
          const c = (n: string) => kids(r, 'Cell').find((x) => x.getAttribute('N') === n)?.getAttribute('V');
          // Visio and draw.io both name an unnamed layer "Layer N"; that default is not carried as a name.
          const name = c('Name') ?? '';
          return { name: /^Layer \d+$/.test(name) ? '' : name, visible: c('Visible') !== '0', locked: c('Lock') === '1' };
        })
      : [];
    if (!layers.length) layers.push({ name: '', visible: true, locked: false });
    const base = (p.getAttribute('NameU') || p.getAttribute('Name') || `Page-${i + 1}`).replace(/[\u0000-\u001f]/g, ' ').slice(0, 100);
    let name = base;
    for (let n = 2; usedNames.has(name); n++) name = `${base} (${n})`;
    usedNames.add(name);
    const modelXml = convertPage({
      doc,
      part: { rels: pkg.rels(target.path) },
      contents: part.documentElement,
      heightIn: numOf(cell('PageHeight'), 11),
      layers,
      limits,
      budget,
      warn,
      sanitizeSvg: options.sanitizeSvg,
      media,
    });
    pages.push({ name, modelXml });
  }
  if (!pages.length) throw new Error('The Visio file has no drawable pages.');
  for (const [k, n] of counts) warnings.push(TEXT[k](n));
  if (background) warnings.push(`${background} background page${background === 1 ? '' : 's'} left out`);
  return { pages, warnings };
}
