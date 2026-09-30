/**
 * Visio's ShapeSheet inheritance, read without evaluating a single formula: every `Cell` is used through its `V`
 * (the result Visio stored), never its `F`. A shape's value comes from itself, then its Master shape, then the
 * stylesheet for that kind of property (line, fill, text), then that stylesheet's parents.
 */
import type { Package } from './importZip';
import { relId } from './importZip';

export interface Part {
  /** Relationship id to zip path, for the part this shape lives in (a page or a master). */
  rels: Map<string, { path: string; type: string; external: boolean }>;
}

export interface MasterInfo {
  id: string;
  part: Part;
  top: Element[];
  byId: Map<string, Element>;
}

export interface Doc {
  pkg: Package;
  styles: Map<string, Element>;
  colours: Map<string, string>;
  masters: Map<string, MasterInfo>;
  maxDepth: number;
  /** Rows plus cells still allowed to be read from Shape Sheets (all pages together). */
  work: number;
}

/** A shape and where its inherited values come from. */
export interface SNode {
  el: Element;
  part: Part;
  master?: MasterInfo;
  base?: SNode;
  doc: Doc;
}

const local = (e: Element) => e.localName || e.tagName;
/** More children than this on one element is a CPU bomb, not a drawing (a real shape has a few hundred cells and rows). */
export const MAX_CHILDREN = 50_000;
const kidIndex = new WeakMap<Element, Map<string, Element[]>>();
/** The children of an element grouped by name, built once per element. */
function index(e: Element): Map<string, Element[]> {
  let m = kidIndex.get(e);
  if (m) return m;
  if (e.children.length > MAX_CHILDREN) throw new Error(`A Visio shape or master has too many rows or cells (more than ${MAX_CHILDREN} in one place); the file is refused.`);
  m = new Map();
  for (const c of Array.from(e.children)) {
    const n = local(c);
    const l = m.get(n);
    if (l) l.push(c);
    else m.set(n, [c]);
  }
  kidIndex.set(e, m);
  return m;
}
const NONE: Element[] = [];
export const kids = (e: Element, name: string): Element[] => index(e).get(name) ?? NONE;
const kid = (e: Element, name: string): Element | undefined => kids(e, name)[0];

const cellIndex = new WeakMap<Element, Map<string, string | undefined>>();
const sectionIndex = new WeakMap<Element, Map<string, Element[]>>();

const LINE = new Set(['LineWeight', 'LineColor', 'LinePattern', 'LineCap', 'BeginArrow', 'EndArrow', 'BeginArrowSize', 'EndArrowSize', 'Rounding', 'LineColorTrans']);
const FILL = new Set(['FillForegnd', 'FillBkgnd', 'FillPattern', 'FillForegndTrans', 'FillBkgndTrans']);
const TEXT = new Set(['VerticalAlign', 'TextBkgnd', 'TextDirection']);

const category = (name: string): 'LineStyle' | 'FillStyle' | 'TextStyle' | undefined =>
  LINE.has(name) ? 'LineStyle' : FILL.has(name) ? 'FillStyle' : TEXT.has(name) ? 'TextStyle' : undefined;

/** A cell's stored value on this element only. Empty means "not set here": an inherited value is looked up further up. */
function ownCell(el: Element, name: string): string | undefined {
  let m = cellIndex.get(el);
  if (!m) {
    m = new Map();
    for (const c of kids(el, 'Cell')) {
      const n = c.getAttribute('N') ?? '';
      if (m.has(n)) continue;
      const v = c.getAttribute('V');
      m.set(n, v === null || v === '' ? undefined : v);
    }
    cellIndex.set(el, m);
  }
  return m.get(name);
}

function sectionsNamed(el: Element, name: string): Element[] {
  let m = sectionIndex.get(el);
  if (!m) {
    m = new Map();
    for (const s of kids(el, 'Section')) {
      const n = s.getAttribute('N') ?? '';
      const l = m.get(n);
      if (l) l.push(s);
      else m.set(n, [s]);
    }
    sectionIndex.set(el, m);
  }
  return m.get(name) ?? NONE;
}

export function loadDoc(pkg: Package, documentPath: string, maxDepth: number, work = 3_000_000): Doc {
  const doc = pkg.xml(documentPath);
  const styles = new Map<string, Element>();
  const colours = new Map<string, string>();
  if (doc) {
    for (const s of Array.from(doc.getElementsByTagName('StyleSheet'))) styles.set(s.getAttribute('ID') ?? '', s);
    for (const c of Array.from(doc.getElementsByTagName('ColorEntry'))) {
      const rgb = c.getAttribute('RGB');
      if (rgb) colours.set(c.getAttribute('IX') ?? '', rgb);
    }
  }
  return { pkg, styles, colours, masters: new Map(), maxDepth, work };
}

export function loadMasters(d: Doc, mastersPath: string): void {
  const doc = d.pkg.xml(mastersPath);
  if (!doc) return;
  const rels = d.pkg.rels(mastersPath);
  for (const m of Array.from(doc.getElementsByTagName('Master'))) {
    const id = m.getAttribute('ID');
    const rel = Array.from(m.children).find((c) => local(c) === 'Rel');
    const target = rel ? rels.get(relId(rel) ?? '') : undefined;
    if (!id || !target) continue;
    const contents = d.pkg.xml(target.path);
    if (!contents) continue;
    const shapesEl = Array.from(contents.documentElement.children).find((c) => local(c) === 'Shapes');
    const top = shapesEl ? kids(shapesEl, 'Shape') : [];
    const byId = new Map<string, Element>();
    for (const s of Array.from(contents.getElementsByTagName('Shape'))) byId.set(s.getAttribute('ID') ?? '', s);
    d.masters.set(id, { id, part: { rels: d.pkg.rels(target.path) }, top, byId });
  }
}

/** Builds the inheritance chain for a shape element. `master` is the Master whose shapes the element's MasterShape ids refer to. */
export function makeNode(doc: Doc, el: Element, part: Part, master: MasterInfo | undefined, depth = 0): SNode {
  const node: SNode = { el, part, master, doc };
  if (depth >= doc.maxDepth) return node;
  const masterId = el.getAttribute('Master');
  const shapeId = el.getAttribute('MasterShape');
  if (masterId) {
    const m = doc.masters.get(masterId);
    if (m) {
      node.master = m;
      // An instance of a whole Master maps onto the Master's only top-level shape (several means the instance is a group of them).
      if (m.top.length === 1 && m.top[0] !== el) node.base = makeNode(doc, m.top[0], m.part, m, depth + 1);
    }
  } else if (shapeId && master) {
    const b = master.byId.get(shapeId);
    if (b && b !== el) node.base = makeNode(doc, b, master.part, master, depth + 1);
  }
  return node;
}

/** The value of a named cell, with all inheritance applied. Undefined when nothing sets it. */
export function cellOf(node: SNode, name: string): string | undefined {
  for (let n: SNode | undefined = node; n; n = n.base) {
    const v = ownCell(n.el, name);
    if (v !== undefined) return v;
  }
  const cat = category(name);
  if (cat) return styleCell(node, cat, (s) => ownCell(s, name));
  return undefined;
}

export const numOf = (v: string | undefined, d = 0): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

export const num = (node: SNode, name: string, d = 0): number => numOf(cellOf(node, name), d);

/** True when the shape (or a master it derives from) sets the cell at all. */
export const has = (node: SNode, name: string): boolean => cellOf(node, name) !== undefined;

function styleId(node: SNode, cat: string): string | undefined {
  for (let n: SNode | undefined = node; n; n = n.base) {
    const id = n.el.getAttribute(cat);
    if (id) return id;
  }
  return undefined;
}

/** Walks a shape's stylesheet of the given kind, and its parents. */
function styleCell(node: SNode, cat: 'LineStyle' | 'FillStyle' | 'TextStyle', read: (sheet: Element) => string | undefined): string | undefined {
  let id = styleId(node, cat);
  const seen = new Set<string>();
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const sheet = node.doc.styles.get(id);
    if (!sheet) return undefined;
    const v = read(sheet);
    if (v !== undefined) return v;
    id = sheet.getAttribute(cat) ?? undefined;
  }
  return undefined;
}

/** A Visio colour value to `#rrggbb`: hex as is, an integer as an index into the document palette. */
export function colourOf(node: SNode, v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${v.slice(1).replace(/./g, '$&$&').toUpperCase()}`;
  const pal = node.doc.colours.get(v);
  if (pal && /^#[0-9a-f]{6}$/i.test(pal)) return pal.toUpperCase();
  const basic: Record<string, string> = { '0': '#000000', '1': '#FFFFFF', '2': '#FF0000', '3': '#00FF00', '4': '#0000FF', '5': '#FFFF00', '6': '#FF00FF', '7': '#00FFFF' };
  return basic[v];
}

export interface Row {
  /** `T` (MoveTo, LineTo, ...) for geometry rows. */
  t: string;
  key: string;
  cells: Map<string, string>;
  /** Cells whose value came from a Master shape rather than the shape itself (they are at the Master's size). */
  inh: Set<string>;
}

export interface Section {
  cells: Map<string, string>;
  rows: Row[];
}

function overlay(doc: Doc, into: Section, idx: Map<string, Row>, el: Element, isGeometry: boolean, fromBase = false): void {
  const cellsEls = kids(el, 'Cell');
  const rowEls = kids(el, 'Row');
  if ((doc.work -= cellsEls.length + rowEls.length) < 0) throw tooMuch();
  for (const c of cellsEls) {
    const v = c.getAttribute('V');
    if (v !== null && v !== '') into.cells.set(c.getAttribute('N') ?? '', v);
  }
  let auto = 0;
  for (const r of rowEls) {
    const key = r.getAttribute('IX') ?? r.getAttribute('N') ?? `#${auto}`;
    auto++;
    if (r.getAttribute('Del') === '1') {
      idx.delete(key);
      continue;
    }
    let row = idx.get(key);
    if (!row) {
      row = { t: r.getAttribute('T') ?? '', key, cells: new Map(), inh: new Set() };
      idx.set(key, row);
    }
    if (r.getAttribute('T')) row.t = r.getAttribute('T')!;
    const rc = kids(r, 'Cell');
    if ((doc.work -= rc.length) < 0) throw tooMuch();
    for (const c of rc) {
      const v = c.getAttribute('V');
      // A Property/User row keeps an empty value; a Geometry cell with no value is "not set here".
      if (v !== null && (v !== '' || !isGeometry)) {
        const n = c.getAttribute('N') ?? '';
        row.cells.set(n, v);
        if (fromBase) row.inh.add(n);
        else row.inh.delete(n);
      }
    }
  }
}

const tooMuch = () => new Error('The Visio file has too many rows and cells in its Shape Sheets (too complex to import); it is refused.');

/** A named section merged down the chain: master rows first, this shape's rows and cells laid over them, cell by cell. */
export function sectionOf(node: SNode, name: string, ix?: string): Section {
  const out: Section = { cells: new Map(), rows: [] };
  const chain: SNode[] = [];
  for (let n: SNode | undefined = node; n; n = n.base) chain.unshift(n);
  const isGeo = name === 'Geometry';
  const idx = new Map<string, Row>();
  const pick = (el: Element) => sectionsNamed(el, name).find((s) => ix === undefined || (s.getAttribute('IX') ?? '0') === ix);
  if (name === 'Character' || name === 'Paragraph') {
    // Stylesheet values are the lowest layer.
    const sheets: Element[] = [];
    const seen = new Set<string>();
    let id = styleId(node, 'TextStyle');
    while (id !== undefined && !seen.has(id)) {
      seen.add(id);
      const sheet = node.doc.styles.get(id);
      if (!sheet) break;
      sheets.unshift(sheet);
      id = sheet.getAttribute('TextStyle') ?? undefined;
    }
    for (const s of sheets) {
      const sec = pick(s);
      if (sec) overlay(node.doc, out, idx, sec, false);
    }
  }
  for (const n of chain) {
    const sec = pick(n.el);
    if (!sec) continue;
    if (sec.getAttribute('Del') === '1') {
      idx.clear();
      out.cells.clear();
      continue;
    }
    overlay(node.doc, out, idx, sec, isGeo, n !== node);
  }
  out.rows = [...idx.values()];
  if (isGeo) out.rows.sort((a, b) => Number(a.key) - Number(b.key));
  return out;
}

/** The IX of every Geometry section a shape has, after inheritance (a section deleted with `Del` is gone). */
export function geometryIndexes(node: SNode): string[] {
  const set = new Map<string, boolean>();
  const chain: SNode[] = [];
  for (let n: SNode | undefined = node; n; n = n.base) chain.unshift(n);
  for (const n of chain) {
    for (const s of sectionsNamed(n.el, 'Geometry')) {
      set.set(s.getAttribute('IX') ?? '0', s.getAttribute('Del') !== '1');
    }
  }
  return [...set].filter(([, on]) => on).map(([ix]) => ix).sort((a, b) => Number(a) - Number(b));
}

/** The first `Text` element on the shape or a master it derives from, as plain text (field results included). */
export function textOf(node: SNode): string {
  for (let n: SNode | undefined = node; n; n = n.base) {
    const t = kid(n.el, 'Text');
    if (!t) continue;
    let out = '';
    for (const c of Array.from(t.childNodes)) {
      if (c.nodeType === 3 || c.nodeType === 4) out += c.nodeValue ?? '';
      else if (c.nodeType === 1 && local(c as Element) === 'fld') out += c.textContent ?? '';
    }
    return out.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\n+$/, '');
  }
  return '';
}

/** The image a shape carries: its own `ForeignData`, or a master's (then through that master's relationships). */
export function foreignOf(node: SNode): { type: string; compression: string; path: string } | undefined {
  for (let n: SNode | undefined = node; n; n = n.base) {
    const f = kid(n.el, 'ForeignData');
    if (!f) continue;
    const rel = kid(f, 'Rel');
    const target = rel ? n.part.rels.get(relId(rel) ?? '') : undefined;
    return { type: f.getAttribute('ForeignType') ?? '', compression: f.getAttribute('CompressionType') ?? '', path: target && !target.external ? target.path : '' };
  }
  return undefined;
}
