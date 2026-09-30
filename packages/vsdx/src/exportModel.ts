/**
 * Reads one draw.io page (`<mxGraphModel>`) into what the `.vsdx` writer needs: layers, a vertex tree with absolute boxes,
 * and edges with absolute point lists. Independent of the editor, so every page of a file can be exported, not only the
 * one on screen; the editor's own geometry (`ModelGeometry`) replaces the boxes and edge paths of the page it shows.
 */
import type { ModelGeometry } from './exportTypes';

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Style {
  /** Bare tokens such as `ellipse` or `text`, which draw.io treats as named styles. */
  names: string[];
  map: Map<string, string>;
}

export interface LayerModel {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface VertexModel extends Box {
  id: string;
  layer: number;
  style: Style;
  rawStyle: string;
  /** Label as plain text (HTML flattened). */
  text: string;
  /** True when flattening dropped formatting (bold, colours, links). */
  richText: boolean;
  /** Custom attributes of an `<object>` wrapper, without `label`. */
  attrs: [string, string][];
  children: VertexModel[];
}

export interface EdgeModel {
  id: string;
  layer: number;
  source?: string;
  target?: string;
  style: Style;
  rawStyle: string;
  text: string;
  richText: boolean;
  attrs: [string, string][];
  /** Absolute points, start to end. */
  points: Pt[];
}

export interface PageModel {
  name: string;
  layers: LayerModel[];
  /** Top-level vertices (parent is a layer), in document order. */
  vertices: VertexModel[];
  edges: EdgeModel[];
  /** Cells left out because they, or their layer, are hidden and layers are not kept. */
  skippedHidden: number;
}

export function parseStyle(raw: string | null | undefined): Style {
  const names: string[] = [];
  const map = new Map<string, string>();
  for (const part of (raw ?? '').split(';')) {
    const t = part.trim();
    if (!t) continue;
    const eq = t.indexOf('=');
    if (eq < 0) names.push(t);
    else map.set(t.slice(0, eq), t.slice(eq + 1));
  }
  return { names, map };
}

const BLOCK = new Set(['DIV', 'P', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE']);
const FORMATTING = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'FONT', 'A', 'SUB', 'SUP', 'S', 'STRIKE']);

/** A label to plain text with line breaks. `rich` is true when tags that carry formatting were dropped. */
export function flattenLabel(label: string, html: boolean): { text: string; rich: boolean } {
  if (!label || !html) return { text: label, rich: false };
  const doc = new DOMParser().parseFromString(`<body>${label}</body>`, 'text/html');
  let out = '';
  let rich = false;
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      out += node.nodeValue ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el.tagName === 'BR') {
      out += '\n';
      return;
    }
    if (FORMATTING.has(el.tagName) || (el.tagName === 'SPAN' && el.getAttribute('style'))) rich = true;
    const block = BLOCK.has(el.tagName);
    if (block && out && !out.endsWith('\n')) out += '\n';
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block && out && !out.endsWith('\n')) out += '\n';
  };
  for (const child of Array.from(doc.body.childNodes)) walk(child);
  return { text: out.replace(/ /g, ' ').replace(/\n+$/, ''), rich };
}

interface RawCell {
  id: string;
  parent: string;
  el: Element;
  wrapper?: Element;
}

const numOf = (v: string | null | undefined, d = 0): number => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

/** Wrapper attributes that are not Shape Data. */
const RESERVED_ATTRS = new Set(['label', 'id', 'placeholders', 'tooltip', 'link']);

function readGeometry(el: Element) {
  const g = Array.from(el.children).find((c) => c.tagName === 'mxGeometry');
  const point = (p: Element): Pt => ({ x: numOf(p.getAttribute('x')), y: numOf(p.getAttribute('y')) });
  const kids = Array.from(g?.children ?? []);
  const named = (n: string) => {
    const p = kids.find((c) => c.tagName === 'mxPoint' && c.getAttribute('as') === n);
    return p ? point(p) : undefined;
  };
  const waypoints = kids
    .filter((c) => c.tagName === 'Array' && c.getAttribute('as') === 'points')
    .flatMap((a) => Array.from(a.children).filter((c) => c.tagName === 'mxPoint').map(point));
  return {
    x: numOf(g?.getAttribute('x')),
    y: numOf(g?.getAttribute('y')),
    w: numOf(g?.getAttribute('width')),
    h: numOf(g?.getAttribute('height')),
    waypoints,
    sourcePoint: named('sourcePoint'),
    targetPoint: named('targetPoint'),
  };
}

const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Where the line from the box centre towards `to` leaves the rectangle. */
function clip(b: Box, to: Pt): Pt {
  const c = centre(b);
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  if (!dx && !dy) return c;
  const k = Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity, 1);
  return { x: c.x + dx * k, y: c.y + dy * k };
}

export function parsePage(modelXml: string, name: string, opts: { keepLayers: boolean; geometry?: ModelGeometry }): PageModel {
  const doc = new DOMParser().parseFromString(modelXml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`Page "${name}" is not valid XML.`);
  const root = doc.getElementsByTagName('root')[0];
  const raws: RawCell[] = [];
  for (const el of Array.from(root?.children ?? [])) {
    if (el.tagName === 'mxCell') raws.push({ id: el.getAttribute('id') ?? '', parent: el.getAttribute('parent') ?? '', el });
    else if (el.tagName === 'object' || el.tagName === 'UserObject') {
      const inner = Array.from(el.children).find((c) => c.tagName === 'mxCell');
      if (inner) raws.push({ id: el.getAttribute('id') ?? '', parent: inner.getAttribute('parent') ?? '', el: inner, wrapper: el });
    }
  }
  const byId = new Map(raws.map((r) => [r.id, r]));
  const rootId = raws.find((r) => !r.parent)?.id ?? '0';
  const layers: LayerModel[] = [];
  const layerIndex = new Map<string, number>();
  for (const r of raws) {
    if (r.parent === rootId && r.el.getAttribute('vertex') !== '1' && r.el.getAttribute('edge') !== '1') {
      layerIndex.set(r.id, layers.length);
      const label = r.wrapper ? r.wrapper.getAttribute('label') : r.el.getAttribute('value');
      layers.push({
        id: r.id,
        name: label || `Layer ${layers.length + 1}`,
        visible: r.el.getAttribute('visible') !== '0',
        locked: parseStyle(r.el.getAttribute('style')).map.get('locked') === '1',
      });
    }
  }
  if (!layers.length) {
    // No layer cell (hand-written file): everything hangs off the root.
    layers.push({ id: rootId, name: 'Layer 1', visible: true, locked: false });
    layerIndex.set(rootId, 0);
  }
  const model: PageModel = { name, layers, vertices: [], edges: [], skippedHidden: 0 };

  // A cell is dropped when it or an ancestor is hidden; a hidden layer stays (as an invisible Visio layer) when layers are kept.
  const isHidden = (r: RawCell): boolean => {
    for (let c: RawCell | undefined = r; c && c.id !== rootId; c = byId.get(c.parent)) {
      if (c.el.getAttribute('visible') === '0' && (!opts.keepLayers || !layerIndex.has(c.id))) return true;
    }
    return false;
  };
  const layerOf = (r: RawCell): number => {
    for (let c: RawCell | undefined = r; c; c = byId.get(c.parent)) if (layerIndex.has(c.id)) return layerIndex.get(c.id)!;
    return 0;
  };
  const skip = (r: RawCell): boolean => {
    if (isHidden(r)) {
      model.skippedHidden++;
      return true;
    }
    return false;
  };

  const engV = new Map(opts.geometry?.vertices.map((v) => [v.id, v]));
  const engE = new Map(opts.geometry?.edges.map((e) => [e.id, e]));
  const abs = new Map<string, Box>();
  const isVertex = (r: RawCell | undefined): r is RawCell => !!r && r.el.getAttribute('vertex') === '1';
  const resolveBox = (r: RawCell): Box => {
    const cached = abs.get(r.id);
    if (cached) return cached;
    const g = readGeometry(r.el);
    const parent = byId.get(r.parent);
    const po = isVertex(parent) ? resolveBox(parent) : { x: 0, y: 0, w: 0, h: 0 };
    const e = engV.get(r.id);
    const box = e ? { x: e.x, y: e.y, w: e.w, h: e.h } : { x: po.x + g.x, y: po.y + g.y, w: g.w, h: g.h };
    abs.set(r.id, box);
    return box;
  };
  const attrsOf = (r: RawCell): [string, string][] =>
    r.wrapper ? Array.from(r.wrapper.attributes).filter((a) => !RESERVED_ATTRS.has(a.name)).map((a): [string, string] => [a.name, a.value]) : [];
  const labelOf = (r: RawCell, style: Style) => {
    const raw = (r.wrapper ? r.wrapper.getAttribute('label') : r.el.getAttribute('value')) ?? '';
    return flattenLabel(raw, style.map.get('html') === '1');
  };

  const vertices = new Map<string, VertexModel>();
  for (const r of raws) {
    if (!isVertex(r) || skip(r)) continue;
    const style = parseStyle(r.el.getAttribute('style'));
    const label = labelOf(r, style);
    vertices.set(r.id, {
      id: r.id,
      layer: layerOf(r),
      ...resolveBox(r),
      style,
      rawStyle: r.el.getAttribute('style') ?? '',
      text: label.text,
      richText: label.rich,
      attrs: attrsOf(r),
      children: [],
    });
  }
  for (const r of raws) {
    const v = vertices.get(r.id);
    if (!v) continue;
    const parent = vertices.get(r.parent);
    if (parent) parent.children.push(v);
    else model.vertices.push(v);
  }

  for (const r of raws) {
    if (r.el.getAttribute('edge') !== '1' || skip(r)) continue;
    const style = parseStyle(r.el.getAttribute('style'));
    const label = labelOf(r, style);
    const source = r.el.getAttribute('source') ?? undefined;
    const target = r.el.getAttribute('target') ?? undefined;
    const fromEngine = engE.get(r.id);
    let points: Pt[];
    if (fromEngine && fromEngine.points.length >= 2) points = fromEngine.points.map((p) => ({ x: p.x, y: p.y }));
    else {
      const g = readGeometry(r.el);
      const parent = byId.get(r.parent);
      const po = isVertex(parent) ? resolveBox(parent) : { x: 0, y: 0 };
      const off = (p: Pt): Pt => ({ x: p.x + po.x, y: p.y + po.y });
      const way = g.waypoints.map(off);
      const sb = source && isVertex(byId.get(source)) ? resolveBox(byId.get(source)!) : undefined;
      const tb = target && isVertex(byId.get(target)) ? resolveBox(byId.get(target)!) : undefined;
      const first = way[0] ?? (tb ? centre(tb) : g.targetPoint ? off(g.targetPoint) : undefined);
      const last = way[way.length - 1] ?? (sb ? centre(sb) : g.sourcePoint ? off(g.sourcePoint) : undefined);
      const start = sb ? (first ? clip(sb, first) : centre(sb)) : g.sourcePoint ? off(g.sourcePoint) : undefined;
      const end = tb ? (last ? clip(tb, last) : centre(tb)) : g.targetPoint ? off(g.targetPoint) : undefined;
      points = [...(start ? [start] : []), ...way, ...(end ? [end] : [])];
    }
    model.edges.push({
      id: r.id,
      layer: layerOf(r),
      source: source && vertices.has(source) ? source : undefined,
      target: target && vertices.has(target) ? target : undefined,
      style,
      rawStyle: r.el.getAttribute('style') ?? '',
      text: label.text,
      richText: label.rich,
      attrs: attrsOf(r),
      points,
    });
  }
  return model;
}
