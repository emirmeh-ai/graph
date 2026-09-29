/** Pure geometry for line hops: where an edge crosses earlier edges it jumps over them (draw.io jumpStyle). */

export interface Pt {
  x: number;
  y: number;
}

/** Canvas-replayable drawing primitives. */
export type Seg =
  | { op: 'moveTo'; x: number; y: number }
  | { op: 'lineTo'; x: number; y: number }
  | { op: 'quadTo'; cx: number; cy: number; x: number; y: number };

export type JumpStyle = 'arc' | 'gap' | 'sharp';

const EPS = 1e-9;

interface Crossing {
  /** Distance from the segment start. */
  d: number;
}

function bbox(pts: Pt[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

function crossingsOn(a: Pt, b: Pt, len: number, others: Pt[][], size: number): Crossing[] {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const found: Crossing[] = [];
  for (const poly of others) {
    for (let j = 0; j + 1 < poly.length; j++) {
      const p = poly[j];
      const q = poly[j + 1];
      const sx = q.x - p.x;
      const sy = q.y - p.y;
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < EPS) continue; // parallel or collinear
      const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / denom;
      const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / denom;
      // Half-open on the other segment, so a crossing exactly at one of its bend vertices is counted once, by the
      // segment that starts there. The polyline's own first and last points are joins (T-junction), not crossings.
      if (u < -EPS || u >= 1 - EPS) continue;
      if (j === 0 && u <= EPS) continue;
      if (t < 0 || t > 1) continue;
      const d = t * len;
      if (d < size || len - d < size) continue; // no room for a hop
      found.push({ d });
    }
  }
  found.sort((x, y) => x.d - y.d);
  const kept: Crossing[] = [];
  for (const c of found) {
    const last = kept[kept.length - 1];
    if (last && c.d - last.d < 2 * size) continue; // would overlap the previous hop
    kept.push(c);
  }
  return kept;
}

/**
 * The polyline `pts` as drawing primitives, hopping over every segment of `others` it crosses.
 * The caller passes only the edges drawn before this one, so each crossing is hopped by exactly one edge.
 */
export function computeHops(pts: Pt[], others: Pt[][], style: JumpStyle, size: number): Seg[] {
  if (!pts.length) return [];
  const box = bbox(pts);
  const near = others.filter((o) => {
    if (o.length < 2) return false;
    const q = bbox(o);
    return q.x1 >= box.x0 - size && q.x0 <= box.x1 + size && q.y1 >= box.y0 - size && q.y0 <= box.y1 + size;
  });
  const out: Seg[] = [{ op: 'moveTo', x: pts[0].x, y: pts[0].y }];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > EPS && size > 0) {
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const nx = uy; // hop to the left of travel
      const ny = -ux;
      for (const { d } of crossingsOn(a, b, len, near, size)) {
        const before = { x: a.x + ux * (d - size), y: a.y + uy * (d - size) };
        const mid = { x: a.x + ux * d, y: a.y + uy * d };
        const after = { x: a.x + ux * (d + size), y: a.y + uy * (d + size) };
        out.push({ op: 'lineTo', ...before });
        if (style === 'gap') {
          out.push({ op: 'moveTo', ...after });
        } else if (style === 'sharp') {
          out.push({ op: 'lineTo', x: mid.x + nx * size, y: mid.y + ny * size });
          out.push({ op: 'lineTo', ...after });
        } else {
          // A quadratic's apex is half-way to its control point, so 2*size gives a hop of height size.
          out.push({ op: 'quadTo', cx: mid.x + nx * size * 2, cy: mid.y + ny * size * 2, ...after });
        }
      }
    }
    out.push({ op: 'lineTo', x: b.x, y: b.y });
  }
  return out;
}
