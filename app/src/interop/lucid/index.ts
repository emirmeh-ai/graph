import { irToModel } from '../build';
import { parseCsv } from '../csv';
import { emptyGraph, type IrEdge, type IrGraph } from '../ir';
import type { ImportInput, ImportOutput, Importer } from '../registry';
import type { ShapeKind } from '../../engine/DiagramEngine';

/**
 * Lucidchart CSV export. One row per page, shape and line; columns are found by name (case and spacing do not matter):
 * Id, Name, Page ID, Contained By, Line Source, Line Destination, Source Arrow, Destination Arrow, and Text Area 1, 2, ...
 * The file has no positions, so each page is laid out automatically. Written from Lucid's documented column names, not from a
 * real export: what it could not place is reported as a note.
 */

const MAX_TEXT = 200;
const MAX_ROWS = 20_000;
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

const SHAPES: [RegExp, ShapeKind][] = [
  [/decision|diamond|rhombus/i, 'diamond'],
  [/database|data ?store|cylinder|storage/i, 'cylinder'],
  [/terminator|start|end|oval|ellipse|circle/i, 'ellipse'],
  [/note|annotation|comment/i, 'note'],
  [/^text|text ?block|label/i, 'text'],
  [/triangle/i, 'triangle'],
  [/hexagon|preparation/i, 'hexagon'],
  [/rectangle|process|square/i, 'rectangle'],
];
const shapeOf = (name: string): ShapeKind => SHAPES.find(([re]) => re.test(name))?.[1] ?? 'rounded';

const arrowStyle = (v: string | undefined): string | undefined => (v === undefined || v === '' ? undefined : /^none$/i.test(v.trim()) ? 'none' : 'classic');

interface Row {
  id: string;
  name: string;
  page: string;
  parent: string;
  src: string;
  dst: string;
  srcArrow?: string;
  dstArrow?: string;
  text: string[];
}

export const lucidImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    const table = parseCsv(input.text ?? '', MAX_ROWS);
    const col = new Map(table.header.map((h, i) => [norm(h), i]));
    const idx = (name: string) => col.get(norm(name));
    if (idx('id') === undefined || idx('name') === undefined || idx('linesource') === undefined) {
      throw new Error('this is not a Lucidchart shape-data CSV (it needs the columns Id, Name, Line Source and Line Destination)');
    }
    const textCols = table.header
      .map((h, i) => [h, i] as const)
      .filter(([h]) => /^text ?area ?\d+$/i.test(h.trim()))
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([, i]) => i);
    const cell = (r: string[], name: string) => {
      const i = idx(name);
      return i === undefined ? '' : (r[i] ?? '').trim();
    };
    const rows: Row[] = table.rows.map((r) => ({
      id: cell(r, 'id'),
      name: cell(r, 'name'),
      page: cell(r, 'pageid'),
      parent: cell(r, 'containedby'),
      src: cell(r, 'linesource'),
      dst: cell(r, 'linedestination'),
      srcArrow: idx('sourcearrow') === undefined ? undefined : cell(r, 'sourcearrow'),
      dstArrow: idx('destinationarrow') === undefined ? undefined : cell(r, 'destinationarrow'),
      text: textCols.map((i) => clean(r[i] ?? '')).filter(Boolean),
    }));

    const warnings: string[] = [];
    const isLine = (r: Row) => r.src !== '' || r.dst !== '' || /^line$/i.test(r.name);
    // Page rows name the pages; the Document row describes the file and is not a shape.
    const pageNames = new Map<string, string>();
    for (const r of rows) if (/^page$/i.test(r.name) && r.id) pageNames.set(r.id, r.text[0] ?? '');
    const shapes = rows.filter((r) => r.id && !isLine(r) && !/^(page|document)$/i.test(r.name));
    const lines = rows.filter(isLine);
    if (!shapes.length) throw new Error('the CSV has no shapes');

    const pageOrder: string[] = [];
    for (const r of [...shapes, ...lines]) if (!pageOrder.includes(r.page)) pageOrder.push(r.page);

    const pages: ImportOutput['pages'] = [];
    for (const pageId of pageOrder) {
      const pageShapes = shapes.filter((s) => s.page === pageId);
      if (!pageShapes.length) continue;
      const ir: IrGraph = emptyGraph();
      const onPage = new Set(pageShapes.map((s) => s.id));
      const containers = new Set(pageShapes.map((s) => s.parent).filter((p) => p !== '' && onPage.has(p)));
      for (const s of pageShapes) {
        const label = s.text.join('\n');
        const group = s.parent !== '' && onPage.has(s.parent) && s.parent !== s.id ? `l${s.parent}` : undefined;
        if (containers.has(s.id)) ir.groups.push({ id: `l${s.id}`, label, ...(group ? { group } : {}) });
        else ir.nodes.push({ id: `l${s.id}`, label, shape: shapeOf(s.name), ...(group ? { group } : {}) });
      }
      let k = 0;
      for (const l of lines.filter((x) => x.page === pageId)) {
        if (!onPage.has(l.src) || !onPage.has(l.dst)) {
          warnings.push(`A line on page "${pageNames.get(pageId) || pageId || 1}" ends on something that is not a shape on that page, so it was skipped.`);
          continue;
        }
        const style: Record<string, string> = {};
        const a = arrowStyle(l.srcArrow);
        const b = arrowStyle(l.dstArrow);
        if (a) style.startArrow = a;
        if (b) style.endArrow = b;
        const e: IrEdge = { id: `le${++k}`, from: `l${l.src}`, to: `l${l.dst}`, ...(l.text.length ? { label: l.text.join(' ') } : {}), ...(Object.keys(style).length ? { style } : {}) };
        ir.edges.push(e);
      }
      pages.push({ name: clean(pageNames.get(pageId) ?? '') || (pageOrder.length > 1 ? `Page ${pages.length + 1}` : 'Lucidchart'), modelXml: await irToModel(ir) });
    }
    if (!pages.length) throw new Error('the CSV has no shapes on any page');
    return { pages, warnings: [...new Set(warnings)] };
  },
};
