/**
 * Visio Geometry sections to something draw.io can show. Coordinates here are Visio's: inches, local to the shape,
 * origin bottom-left, Y up. A shape whose geometry is a plain rectangle, rounded rectangle, ellipse or diamond becomes
 * a native draw.io shape; everything else becomes an SVG path (px, Y down) used as an image, so the look survives.
 */
import { cellOf, geometryIndexes, numOf, sectionOf, type Row, type SNode } from './importSheet';

export const PX = 96;

export type Op =
  | { k: 'M' | 'L'; x: number; y: number }
  | { k: 'bulge'; x: number; y: number; a: number }
  | { k: 'elarc'; x: number; y: number; ax: number; ay: number; angle: number; ratio: number }
  | { k: 'cubic'; x: number; y: number; x1: number; y1: number; x2: number; y2: number }
  | { k: 'quad'; x: number; y: number; x1: number; y1: number }
  | { k: 'ellipse'; cx: number; cy: number; ax: number; ay: number; bx: number; by: number };

export interface GeoSection {
  ix: string;
  noFill: boolean;
  noLine: boolean;
  ops: Op[];
}

/** All visible geometry sections of a shape, resolved (Master rows, relative rows, scaled to this shape's size). */
export function readGeometry(node: SNode, w: number, h: number): GeoSection[] {
  const out: GeoSection[] = [];
  // A row cell taken from a Master shape is at the Master's size; the instance may have been resized.
  const baseW = node.base ? numOf(cellOf(node.base, 'Width'), w) : w;
  const baseH = node.base ? numOf(cellOf(node.base, 'Height'), h) : h;
  const sx = baseW > 1e-9 && w > 1e-9 ? w / baseW : 1;
  const sy = baseH > 1e-9 && h > 1e-9 ? h / baseH : 1;
  for (const ix of geometryIndexes(node)) {
    const sec = sectionOf(node, 'Geometry', ix);
    if (sec.cells.get('NoShow') === '1') continue;
    const ops: Op[] = [];
    for (const row of sec.rows) {
      const op = rowToOp(row, w, h, sx, sy);
      if (op) ops.push(op);
    }
    if (ops.length) out.push({ ix, noFill: sec.cells.get('NoFill') === '1', noLine: sec.cells.get('NoLine') === '1', ops });
  }
  return out;
}

function rowToOp(row: Row, w: number, h: number, sx: number, sy: number): Op | null {
  const c = (n: string, axis?: 'x' | 'y'): number => {
    const v = numOf(row.cells.get(n), 0);
    return axis && row.inh.has(n) ? v * (axis === 'x' ? sx : sy) : v;
  };
  const rel = row.t.startsWith('Rel');
  const X = (n: string) => (rel ? c(n) * w : c(n, 'x'));
  const Y = (n: string) => (rel ? c(n) * h : c(n, 'y'));
  switch (row.t) {
    case 'MoveTo':
    case 'RelMoveTo':
      return { k: 'M', x: X('X'), y: Y('Y') };
    case 'LineTo':
    case 'RelLineTo':
    // Approximations: the end point is right, the curve shape between is a straight line.
    case 'PolylineTo':
    case 'NURBSTo':
    case 'SplineStart':
    case 'SplineKnot':
      return { k: 'L', x: X('X'), y: Y('Y') };
    case 'ArcTo':
      return { k: 'bulge', x: X('X'), y: Y('Y'), a: c('A') };
    case 'EllipticalArcTo':
    case 'RelEllipticalArcTo':
      return { k: 'elarc', x: X('X'), y: Y('Y'), ax: X('A'), ay: Y('B'), angle: c('C'), ratio: c('D') || 1 };
    case 'CubBezTo':
    case 'RelCubBezTo':
      return { k: 'cubic', x: X('X'), y: Y('Y'), x1: X('A'), y1: Y('B'), x2: X('C'), y2: Y('D') };
    case 'QuadBezTo':
    case 'RelQuadBezTo':
      return { k: 'quad', x: X('X'), y: Y('Y'), x1: X('A'), y1: Y('B') };
    case 'Ellipse':
      return { k: 'ellipse', cx: X('X'), cy: Y('Y'), ax: X('A'), ay: Y('B'), bx: X('C'), by: Y('D') };
    default:
      return null; // InfiniteLine and unknown rows carry no drawable path
  }
}

export type Basic = { kind: 'rect' | 'ellipse' | 'diamond' } | { kind: 'rounded'; radius: number };

const TOL = 0.004;
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
type P = { x: number; y: number };

/** A native draw.io shape for this geometry, or null when only a path can draw it. */
export function classify(sections: GeoSection[], w: number, h: number): Basic | null {
  if (sections.length !== 1) return null;
  const ops = sections[0].ops;
  if (ops.length === 1 && ops[0].k === 'ellipse') {
    const e = ops[0];
    return near(e.cx, w / 2) && near(e.cy, h / 2) && near(Math.abs(e.ax - e.cx), w / 2) && near(Math.abs(e.by - e.cy), h / 2) ? { kind: 'ellipse' } : null;
  }
  // An ellipse drawn as two to four elliptical arcs from a point on its outline.
  if (ops[0].k === 'M' && ops.length >= 3 && ops.length <= 5 && ops.slice(1).every((o) => o.k === 'elarc')) {
    const onEllipse = (x: number, y: number) => Math.abs(Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2)) - 1) < 0.02;
    const arcs = ops.slice(1) as Extract<Op, { k: 'elarc' }>[];
    const closes = near(arcs[arcs.length - 1].x, ops[0].x) && near(arcs[arcs.length - 1].y, ops[0].y);
    if (w > TOL && h > TOL && closes && onEllipse(ops[0].x, ops[0].y) && arcs.every((a) => onEllipse(a.x, a.y) && onEllipse(a.ax, a.ay))) return { kind: 'ellipse' };
    return null;
  }
  // Drop zero-length steps (Visio writes plenty) and the closing return to the start.
  const pts: P[] = [];
  const kinds: string[] = [];
  const bulges: number[] = [];
  for (const op of ops) {
    if (op.k === 'M') {
      if (pts.length) return null; // a second sub-path
      pts.push({ x: op.x, y: op.y });
    } else if (op.k === 'L' || op.k === 'bulge') {
      const last = pts[pts.length - 1];
      if (!last) return null;
      if (near(last.x, op.x) && near(last.y, op.y) && op.k === 'L') continue;
      pts.push({ x: op.x, y: op.y });
      kinds.push(op.k);
      bulges.push(op.k === 'bulge' ? op.a : 0);
    } else return null;
  }
  if (pts.length < 4) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = near(first.x, last.x) && near(first.y, last.y);
  if (!closed) return null;
  pts.pop();
  if (kinds.every((k) => k === 'L')) {
    if (pts.length !== 4) return null;
    const onEdge = (p: P) => (near(p.x, 0) || near(p.x, w)) && (near(p.y, 0) || near(p.y, h));
    if (pts.every(onEdge) && new Set(pts.map((p) => `${near(p.x, 0)}${near(p.y, 0)}`)).size === 4 && axisAligned(pts)) return { kind: 'rect' };
    const mids = [
      { x: 0, y: h / 2 },
      { x: w / 2, y: h },
      { x: w, y: h / 2 },
      { x: w / 2, y: 0 },
    ];
    if (mids.every((m) => pts.some((p) => near(p.x, m.x) && near(p.y, m.y)))) return { kind: 'diamond' };
    return null;
  }
  // Four straight edges joined by four quarter-circle corners of one radius.
  if (kinds.length !== 8 || pts.length !== 8) return null;
  const start = kinds[0] === 'L' ? 0 : 1;
  let radius = 0;
  for (let i = 0; i < 8; i++) {
    const k = kinds[(i + start) % 8];
    if (k !== (i % 2 === 0 ? 'L' : 'bulge')) return null;
    if (k === 'bulge') {
      const idx = (i + start) % 8; // index of the segment; it ends at pts[idx + 1]
      const from = pts[idx];
      const to = pts[(idx + 1) % 8];
      const dx = Math.abs(to.x - from.x);
      const dy = Math.abs(to.y - from.y);
      const r = Math.abs(bulges[idx]) / (1 - Math.SQRT1_2);
      if (!near(dx, dy) || Math.abs(dx - r) > 0.02) return null;
      if (radius && !near(radius, r)) return null;
      radius = r;
    }
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  if (!near(Math.min(...xs), 0) || !near(Math.max(...xs), w) || !near(Math.min(...ys), 0) || !near(Math.max(...ys), h)) return null;
  return radius > 0 ? { kind: 'rounded', radius } : null;
}

function axisAligned(pts: P[]): boolean {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!near(a.x, b.x) && !near(a.y, b.y)) return false;
  }
  return true;
}

const f = (n: number): string => String(Math.round(n * 100) / 100);

/** The SVG path data for one section, in px with Y flipped, plus the arc maths for bulges and elliptical arcs. */
export function sectionPath(ops: Op[], h: number): string {
  const X = (x: number) => f(x * PX);
  const Y = (y: number) => f((h - y) * PX);
  const d: string[] = [];
  let cur: P | undefined;
  let start: P | undefined;
  for (const op of ops) {
    switch (op.k) {
      case 'M':
        d.push(`M${X(op.x)} ${Y(op.y)}`);
        cur = start = { x: op.x, y: op.y };
        break;
      case 'L':
        d.push(`${cur ? 'L' : 'M'}${X(op.x)} ${Y(op.y)}`);
        cur = { x: op.x, y: op.y };
        start ??= cur;
        break;
      case 'bulge': {
        if (!cur) break;
        const chord = Math.hypot(op.x - cur.x, op.y - cur.y);
        if (chord < 1e-9 || Math.abs(op.a) < 1e-9) d.push(`L${X(op.x)} ${Y(op.y)}`);
        else {
          const a = Math.abs(op.a);
          const r = (chord * chord) / 4 / a / 2 + a / 2;
          // Positive A bulges to the right of the direction of travel: a counter-clockwise turn on the page.
          d.push(`A${f(r * PX)} ${f(r * PX)} 0 ${a > r ? 1 : 0} ${op.a > 0 ? 0 : 1} ${X(op.x)} ${Y(op.y)}`);
        }
        cur = { x: op.x, y: op.y };
        break;
      }
      case 'elarc': {
        if (!cur) break;
        d.push(ellipticalArc(cur, { x: op.ax, y: op.ay }, { x: op.x, y: op.y }, op.angle, op.ratio, X, Y));
        cur = { x: op.x, y: op.y };
        break;
      }
      case 'cubic':
        d.push(`C${X(op.x1)} ${Y(op.y1)} ${X(op.x2)} ${Y(op.y2)} ${X(op.x)} ${Y(op.y)}`);
        cur = { x: op.x, y: op.y };
        break;
      case 'quad':
        d.push(`Q${X(op.x1)} ${Y(op.y1)} ${X(op.x)} ${Y(op.y)}`);
        cur = { x: op.x, y: op.y };
        break;
      case 'ellipse': {
        const rx = Math.hypot(op.ax - op.cx, op.ay - op.cy);
        const ry = Math.hypot(op.bx - op.cx, op.by - op.cy);
        const rot = -(Math.atan2(op.ay - op.cy, op.ax - op.cx) * 180) / Math.PI;
        const ox = 2 * op.cx - op.ax;
        const oy = 2 * op.cy - op.ay;
        d.push(`M${X(op.ax)} ${Y(op.ay)}A${f(rx * PX)} ${f(ry * PX)} ${f(rot)} 0 0 ${X(ox)} ${Y(oy)}A${f(rx * PX)} ${f(ry * PX)} ${f(rot)} 0 0 ${X(op.ax)} ${Y(op.ay)}Z`);
        cur = start = { x: op.ax, y: op.ay };
        break;
      }
    }
  }
  return d.join('');
}

/** An arc through start, a point on the arc, and end, on an ellipse with the given major-axis angle and axis ratio. */
function ellipticalArc(s: P, c: P, e: P, angle: number, ratio: number, X: (n: number) => string, Y: (n: number) => string): string {
  const line = `L${X(e.x)} ${Y(e.y)}`;
  const D = ratio > 1e-6 ? ratio : 1;
  // To a space where the ellipse is a circle: rotate by -angle, then stretch y by the ratio.
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const t = (p: P): P => ({ x: p.x * cos - p.y * sin, y: (p.x * sin + p.y * cos) * D });
  const a = t(s);
  const b = t(c);
  const z = t(e);
  const det = 2 * (a.x * (b.y - z.y) + b.x * (z.y - a.y) + z.x * (a.y - b.y));
  if (Math.abs(det) < 1e-12) return line;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const z2 = z.x * z.x + z.y * z.y;
  const ux = (a2 * (b.y - z.y) + b2 * (z.y - a.y) + z2 * (a.y - b.y)) / det;
  const uy = (a2 * (z.x - b.x) + b2 * (a.x - z.x) + z2 * (b.x - a.x)) / det;
  const r = Math.hypot(a.x - ux, a.y - uy);
  const cross = (b.x - a.x) * (z.y - b.y) - (b.y - a.y) * (z.x - b.x);
  const dir = cross > 0 ? 1 : -1;
  const th = (p: P) => Math.atan2(p.y - uy, p.x - ux);
  let delta = (th(z) - th(a)) * dir;
  delta = ((delta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return `A${f(r * PX)} ${f((r / D) * PX)} ${f((-angle * 180) / Math.PI)} ${delta > Math.PI ? 1 : 0} ${dir > 0 ? 0 : 1} ${X(e.x)} ${Y(e.y)}`;
}

export interface PaintSection {
  ix: string;
  noFill: boolean;
  noLine: boolean;
  d: string;
}

/** A complete SVG document for a shape; `fill`/`stroke` are validated `#rrggbb` (or null for none). */
export function buildSvg(sections: GeoSection[], w: number, h: number, paint: { fill: string | null; stroke: string | null; strokeWidth: number; dashed: boolean }): string {
  const wp = Math.max(w * PX, 1);
  const hp = Math.max(h * PX, 1);
  const paths = sections.map((s) => {
    const d = sectionPath(s.ops, h);
    const fill = s.noFill || !paint.fill ? 'none' : paint.fill;
    const stroke = s.noLine || !paint.stroke ? 'none' : paint.stroke;
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${f(Math.max(paint.strokeWidth, 0.5))}"${paint.dashed ? ' stroke-dasharray="6 3"' : ''} stroke-linejoin="round"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(wp)}" height="${f(hp)}" viewBox="0 0 ${f(wp)} ${f(hp)}">${paths.join('')}</svg>`;
}
