import { XMLParser } from 'fast-xml-parser';
import { inflateRawSync } from 'node:zlib';

/** Tolerance in px for geometry and waypoint comparison. */
export const GEOMETRY_TOLERANCE = 1;

export interface Point {
  x: number;
  y: number;
}

export interface NormalizedCell {
  id: string;
  parent?: string;
  source?: string;
  target?: string;
  vertex: boolean;
  edge: boolean;
  label: string;
  /** Custom attributes carried on an <object>/<UserObject> wrapper. */
  attrs: Record<string, string>;
  /** Style as key/value map; order is ignored. Bare tokens map to ''. */
  style: Record<string, string>;
  geometry?: { x: number; y: number; width: number; height: number };
  points: Point[];
  /** Other mxCell attributes (visible, collapsed, connectable, ...). */
  extra: Record<string, string>;
  /** Geometry details beyond x/y/width/height/points. */
  geoExtra: { relative: boolean; offset?: Point; sourcePoint?: Point; targetPoint?: Point };
}

export interface Diagnostic {
  cellId: string;
  kind:
    | 'missing-cell'
    | 'extra-cell'
    | 'parent'
    | 'source'
    | 'target'
    | 'kind'
    | 'label'
    | 'attr'
    | 'style'
    | 'geometry'
    | 'waypoints'
    | 'extra'
    | 'geo-extra';
  detail: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  allowBooleanAttributes: true,
  // Numeric character references (&#10; &#xa;) carry line breaks in draw.io labels; the default leaves them as literal text.
  htmlEntities: true,
  isArray: (name) =>
    ['diagram', 'mxCell', 'object', 'UserObject', 'XmlLabel', 'mxPoint', 'Array'].includes(name),
});

/** draw.io stores compressed diagrams as base64(deflateRaw(encodeURIComponent(xml))). */
function decodeCompressed(payload: string): string {
  const raw = inflateRawSync(Buffer.from(payload.trim(), 'base64')).toString('utf8');
  return decodeURIComponent(raw);
}

function parseStyle(style: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const token of style.split(';')) {
    if (!token) continue;
    const eq = token.indexOf('=');
    if (eq === -1) out[token] = '';
    else out[token.slice(0, eq)] = token.slice(eq + 1);
  }
  return out;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Return model XML strings, one per diagram page. */
function extractModels(xml: string): unknown[] {
  const doc = parser.parse(xml);
  if (doc.mxGraphModel) return [doc.mxGraphModel];
  const diagrams: any[] = doc.mxfile?.diagram ?? [];
  return diagrams.map((d) => {
    if (d.mxGraphModel) return d.mxGraphModel;
    const text = typeof d === 'string' ? d : d['#text'];
    if (!text) throw new Error('diagram has no model content');
    const inner = parser.parse(decodeCompressed(text));
    return inner.mxGraphModel;
  });
}

function toCell(node: any, wrapper?: any): NormalizedCell {
  const meta = wrapper ?? node;
  const attrs: Record<string, string> = {};
  if (wrapper) {
    for (const [k, v] of Object.entries(wrapper)) {
      if (!k.startsWith('@_')) continue;
      const name = k.slice(2);
      if (['id', 'label'].includes(name)) continue;
      attrs[name] = String(v);
    }
  }
  const geo = node.mxGeometry?.[0] ?? node.mxGeometry;
  const points: Point[] = [];
  const arr = geo?.Array?.[0] ?? geo?.Array;
  const pts = arr?.mxPoint ?? [];
  for (const p of pts) points.push({ x: num(p['@_x']), y: num(p['@_y']) });
  const geoExtra: NormalizedCell['geoExtra'] = { relative: geo?.['@_relative'] === '1' || geo?.['@_relative'] === 1 };
  for (const p of geo?.mxPoint ?? []) {
    const pt = { x: num(p['@_x']), y: num(p['@_y']) };
    const as = p['@_as'];
    if (as === 'offset' || as === 'sourcePoint' || as === 'targetPoint') geoExtra[as as 'offset'] = pt;
  }
  const extra: Record<string, string> = {};
  const known = new Set(['id', 'value', 'style', 'vertex', 'edge', 'parent', 'source', 'target']);
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('@_') && !known.has(k.slice(2))) extra[k.slice(2)] = String(v);
  }
  return {
    id: String(meta['@_id']),
    parent: node['@_parent'] === undefined ? undefined : String(node['@_parent']),
    source: node['@_source'] === undefined ? undefined : String(node['@_source']),
    target: node['@_target'] === undefined ? undefined : String(node['@_target']),
    vertex: node['@_vertex'] === '1' || node['@_vertex'] === 1,
    edge: node['@_edge'] === '1' || node['@_edge'] === 1,
    label: String(wrapper ? (wrapper['@_label'] ?? '') : (node['@_value'] ?? '')),
    attrs,
    style: parseStyle(node['@_style']),
    geometry:
      geo && geo['@_as'] === 'geometry' && !node['@_edge']
        ? {
            x: num(geo['@_x']),
            y: num(geo['@_y']),
            width: num(geo['@_width']),
            height: num(geo['@_height']),
          }
        : undefined,
    points,
    extra,
    geoExtra,
  };
}

export function normalize(xml: string): Map<string, NormalizedCell> {
  const cells = new Map<string, NormalizedCell>();
  extractModels(xml).forEach((model: any, page) => {
    const root = model.root;
    const add = (c: NormalizedCell) => {
      // Namespace ids per page so multi-page files do not collide.
      const key = page === 0 ? c.id : `${page}:${c.id}`;
      cells.set(key, { ...c, id: key });
    };
    for (const c of root.mxCell ?? []) add(toCell(c));
    for (const tag of ['object', 'UserObject']) {
      for (const w of root[tag] ?? []) {
        const inner = w.mxCell?.[0] ?? w.mxCell;
        if (inner) add(toCell(inner, w));
      }
    }
  });
  return cells;
}

const near = (a: number, b: number) => Math.abs(a - b) <= GEOMETRY_TOLERANCE;

/** Numeric-looking values compare by number ("0.50" equals "0.5"); everything else compares as text. */
const sameValue = (x: string | undefined, y: string | undefined) => {
  if (x === y) return true;
  if (x === undefined || y === undefined || x === '' || y === '') return false;
  const nx = Number(x);
  const ny = Number(y);
  return Number.isFinite(nx) && Number.isFinite(ny) && nx === ny;
};

function diffMaps(a: Record<string, string>, b: Record<string, string>, numeric = false): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const same = numeric ? sameValue(a[k], b[k]) : a[k] === b[k];
    if (!same) out.push(`${k}: ${JSON.stringify(a[k])} -> ${JSON.stringify(b[k])}`);
  }
  return out;
}

/**
 * Semantic comparison: same ids, parents, labels, custom attributes, style
 * key/value pairs (order ignored), geometry and waypoints within 1px.
 * Not byte-identical.
 */
export function semanticDiff(before: string, after: string): Diagnostic[] {
  const a = normalize(before);
  const b = normalize(after);
  const out: Diagnostic[] = [];
  for (const [id, ca] of a) {
    const cb = b.get(id);
    if (!cb) {
      out.push({ cellId: id, kind: 'missing-cell', detail: 'cell lost' });
      continue;
    }
    if (ca.parent !== cb.parent)
      out.push({ cellId: id, kind: 'parent', detail: `${ca.parent} -> ${cb.parent}` });
    if (ca.source !== cb.source)
      out.push({ cellId: id, kind: 'source', detail: `${ca.source} -> ${cb.source}` });
    if (ca.target !== cb.target)
      out.push({ cellId: id, kind: 'target', detail: `${ca.target} -> ${cb.target}` });
    if (ca.vertex !== cb.vertex || ca.edge !== cb.edge)
      out.push({ cellId: id, kind: 'kind', detail: 'vertex/edge flag changed' });
    if (ca.label !== cb.label)
      out.push({ cellId: id, kind: 'label', detail: `${ca.label} -> ${cb.label}` });
    for (const d of diffMaps(ca.attrs, cb.attrs)) out.push({ cellId: id, kind: 'attr', detail: d });
    for (const d of diffMaps(ca.style, cb.style, true)) out.push({ cellId: id, kind: 'style', detail: d });
    for (const d of diffMaps(ca.extra, cb.extra, true)) out.push({ cellId: id, kind: 'extra', detail: d });
    {
      const ga = ca.geoExtra;
      const gb = cb.geoExtra;
      const ptNear = (p?: Point, q?: Point) => (!p && !q) || (!!p && !!q && near(p.x, q.x) && near(p.y, q.y));
      if (ga.relative !== gb.relative || !ptNear(ga.offset, gb.offset) || !ptNear(ga.sourcePoint, gb.sourcePoint) || !ptNear(ga.targetPoint, gb.targetPoint))
        out.push({ cellId: id, kind: 'geo-extra', detail: JSON.stringify([ga, gb]) });
    }
    if (ca.geometry || cb.geometry) {
      const g1 = ca.geometry;
      const g2 = cb.geometry;
      if (
        !g1 ||
        !g2 ||
        !near(g1.x, g2.x) ||
        !near(g1.y, g2.y) ||
        !near(g1.width, g2.width) ||
        !near(g1.height, g2.height)
      )
        out.push({ cellId: id, kind: 'geometry', detail: JSON.stringify([g1, g2]) });
    }
    const wpOk =
      ca.points.length === cb.points.length &&
      ca.points.every((p, i) => near(p.x, cb.points[i].x) && near(p.y, cb.points[i].y));
    if (!wpOk)
      out.push({
        cellId: id,
        kind: 'waypoints',
        detail: `${ca.points.length} -> ${cb.points.length} points`,
      });
  }
  for (const id of b.keys())
    if (!a.has(id)) out.push({ cellId: id, kind: 'extra-cell', detail: 'unexpected new cell' });
  return out;
}
