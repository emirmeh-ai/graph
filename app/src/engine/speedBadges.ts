import { MAX_SPEED_TEXT } from './linkSpeed';

/**
 * Where the link-speed badge of each connector sits (plan section 4.3). Pure: no DOM measuring, no maxGraph, no React,
 * so the on-canvas layer, the SVG export and later the Phase 3 frame renderer share one placement.
 *
 * Exported API:
 *   BADGE_PALETTE[theme]              {fill, stroke, text} of the pill: canvas background, border, text (checked in test/badge-contrast.test.ts)
 *   BADGE_MIN_ZOOM = 0.4              the screen layer draws nothing below this zoom
 *   badgeFontScale(zoom)              zoom clamped to 0.75..1.5; font px = BADGE_FONT * scale
 *   badgeText(raw)                    display text: control characters stripped, at most 32 characters
 *   badgeSize(text, fontPx)           {w, h} of the pill
 *   BadgeCache                        chosen fraction per edge, keyed by the path `d` signature; `searches` counts real searches
 *   placeBadges(edges, options)       PlacedBadge[] in edge-id order (deterministic); an edge with empty text only acts as an obstacle
 *   badgesToSvg(doc, badges, palette, fontFamily)   a <g> of <rect> + <text>; text is set with textContent only
 *
 * Candidate arc fractions: 0.5 0.4 0.6 0.3 0.7 0.25 0.75 (0.3 0.7 0.25 0.75 0.4 0.6 0.5 when the edge has a label, which sits
 * at the midpoint). A candidate is scored: hard penalties for a bend or curve (a line hop or rounded corner) inside the
 * badge window, for a hop closer than its radius + 4 px, for the edge's own label box, for an already placed badge and for an
 * edge too short for the window; a small soft penalty for every other edge's path under the badge. The lowest score wins and
 * the earliest candidate wins ties, so a badge is never hidden for collision: the least-bad spot is used.
 */

export const BADGE_FONT = 11;
export const BADGE_MIN_ZOOM = 0.4;
const MIN_FONT_SCALE = 0.75;
const MAX_FONT_SCALE = 1.5;
const PAD_X = 6;
const PAD_Y = 3;
/** Clearance on each side of the badge, beyond its own width, that must be a straight stretch. */
const WINDOW_MARGIN = 4;
const HOP_CLEARANCE = 4;
const CURVE_STEPS = 8;
const MAX_TOKENS = 20000;
const STRAIGHT_TOLERANCE = 0.03; // radians

export const BADGE_PALETTE = {
  light: { fill: '#ffffff', stroke: '#000000', text: '#000000' },
  dark: { fill: '#111827', stroke: '#9ca3af', text: '#e5e7eb' },
} as const;

export interface BadgeColours {
  fill: string;
  stroke: string;
  text: string;
}

const PLAIN: readonly number[] = [0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75];
const LABELLED: readonly number[] = [0.3, 0.7, 0.25, 0.75, 0.4, 0.6, 0.5];

export function badgeFontScale(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, zoom));
}

/** The stored text for display: control characters removed, capped at the stored maximum. */
export function badgeText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, MAX_SPEED_TEXT);
}

/** Pill size. Tabular digits are about 0.6 em wide; there is no text measuring so it works headless. */
export function badgeSize(text: string, fontPx: number): { w: number; h: number } {
  return { w: Math.ceil(text.length * 0.6 * fontPx + 2 * PAD_X), h: Math.ceil(fontPx + 2 * PAD_Y) };
}

interface Seg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  len: number;
  start: number;
  curve: boolean;
}

interface Piece {
  start: number;
  end: number;
  /** Half the distance between the piece's ends: the hop radius for an arc. */
  radius: number;
}

interface Poly {
  segs: Seg[];
  pieces: Piece[];
  length: number;
}

const TOKEN = /([MLHVQCSTAZmlhvqcstaz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, q: 4, c: 6, s: 4, t: 2, a: 7, z: 0 };

/** Flattens SVG path data to line segments; curves become short segments flagged `curve`. Null when there is no usable path. */
export function flattenPath(d: string): Poly | null {
  const tokens: (string | number)[] = [];
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(d)) && tokens.length < MAX_TOKENS) tokens.push(m[1] ?? Number(m[2]));
  const segs: Seg[] = [];
  const pieces: Piece[] = [];
  let length = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const push = (x: number, y: number, curve: boolean) => {
    const len = Math.hypot(x - cx, y - cy);
    if (len > 0) {
      segs.push({ x0: cx, y0: cy, x1: x, y1: y, len, start: length, curve });
      length += len;
    }
    cx = x;
    cy = y;
  };
  let moved = false;
  // A path that never leaves its start point (zero-length edge) still gets a badge, on that point.
  const done = (): Poly | null =>
    segs.length
      ? { segs, pieces, length }
      : moved
        ? { segs: [{ x0: sx, y0: sy, x1: sx, y1: sy, len: 0, start: 0, curve: false }], pieces, length: 0 }
        : null;
  let i = 0;
  let cmd = '';
  while (i < tokens.length) {
    const t = tokens[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        push(sx, sy, false);
        continue;
      }
    } else if (!cmd) return done();
    const lower = cmd.toLowerCase();
    const n = ARGS[lower];
    if (!n) {
      i++;
      continue;
    }
    const a = tokens.slice(i, i + n);
    if (a.length < n || a.some((v) => typeof v !== 'number')) break;
    i += n;
    const v = a as number[];
    const rel = cmd === lower;
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    const before = length;
    const px = cx;
    const py = cy;
    if (lower === 'm') {
      cx = v[0] + ox;
      cy = v[1] + oy;
      sx = cx;
      sy = cy;
      moved = true;
      cmd = rel ? 'l' : 'L'; // further pairs are implicit linetos
    } else if (lower === 'l') push(v[0] + ox, v[1] + oy, false);
    else if (lower === 'h') push(v[0] + ox, cy, false);
    else if (lower === 'v') push(cx, v[0] + oy, false);
    else if (lower === 'q') {
      const [x1, y1, x, y] = [v[0] + ox, v[1] + oy, v[2] + ox, v[3] + oy];
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const u = k / CURVE_STEPS;
        const w = 1 - u;
        push(w * w * px + 2 * w * u * x1 + u * u * x, w * w * py + 2 * w * u * y1 + u * u * y, true);
      }
    } else if (lower === 'c') {
      const [x1, y1, x2, y2, x, y] = [v[0] + ox, v[1] + oy, v[2] + ox, v[3] + oy, v[4] + ox, v[5] + oy];
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const u = k / CURVE_STEPS;
        const w = 1 - u;
        push(
          w * w * w * px + 3 * w * w * u * x1 + 3 * w * u * u * x2 + u * u * u * x,
          w * w * w * py + 3 * w * w * u * y1 + 3 * w * u * u * y2 + u * u * u * y,
          true,
        );
      }
    } else if (lower === 's') {
      const [x2, y2, x, y] = [v[0] + ox, v[1] + oy, v[2] + ox, v[3] + oy];
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const u = k / CURVE_STEPS;
        push(px + (x - px) * u + (x2 - (px + x) / 2) * Math.sin(Math.PI * u) * 0.5, py + (y - py) * u + (y2 - (py + y) / 2) * Math.sin(Math.PI * u) * 0.5, true);
      }
    } else if (lower === 't') {
      push(v[0] + ox, v[1] + oy, true);
    } else if (lower === 'a') {
      // Arcs only appear in hand-written paths; the chord stands in for the curve and counts as a curve.
      push(v[5] + ox, v[6] + oy, true);
    }
    if (length > before && 'qcsta'.includes(lower)) {
      pieces.push({ start: before, end: length, radius: Math.hypot(cx - px, cy - py) / 2 });
    }
  }
  return done();
}

function pointAt(poly: Poly, s: number): { x: number; y: number } {
  const { segs } = poly;
  const t = Math.min(poly.length, Math.max(0, s));
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  const g = segs[lo];
  const k = g.len > 0 ? Math.min(1, (t - g.start) / g.len) : 0;
  return { x: g.x0 + (g.x1 - g.x0) * k, y: g.y0 + (g.y1 - g.y0) * k };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Liang-Barsky: does the segment touch the rectangle? */
function segmentHits(g: Seg, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = g.x1 - g.x0;
  const dy = g.y1 - g.y0;
  const p = [-dx, dx, -dy, dy];
  const q = [g.x0 - r.x, r.x + r.w - g.x0, g.y0 - r.y, r.y + r.h - g.y0];
  for (let k = 0; k < 4; k++) {
    if (p[k] === 0) {
      if (q[k] < 0) return false;
    } else {
      const u = q[k] / p[k];
      if (p[k] < 0) {
        if (u > t1) return false;
        if (u > t0) t0 = u;
      } else {
        if (u < t0) return false;
        if (u < t1) t1 = u;
      }
    }
  }
  return true;
}

export interface BadgeEdge {
  id: string;
  /** Path data in the coordinate space the badges are drawn in. */
  d: string;
  /** Text to show; empty or missing means the edge only counts as an obstacle for other badges. */
  text?: string;
  /** The edge's own label text (plain), which sits at the path midpoint. */
  label?: string;
}

export interface PlacedBadge {
  id: string;
  text: string;
  /** Centre of the pill. */
  x: number;
  y: number;
  w: number;
  h: number;
  fontPx: number;
  /** Fraction of the arc length the badge sits at. */
  fraction: number;
}

/** The chosen fraction per edge. Search runs again only when the edge's path signature changes. */
export class BadgeCache {
  readonly entries = new Map<string, { sig: string; fraction: number }>();
  /** How many real searches ran, for tests and profiling. */
  searches = 0;
  private readonly polys = new Map<string, Poly | null>();

  poly(d: string): Poly | null {
    let p = this.polys.get(d);
    if (p === undefined) {
      p = flattenPath(d);
      this.polys.set(d, p);
      if (this.polys.size > 2000) this.polys.delete(this.polys.keys().next().value as string);
    }
    return p;
  }
}

export interface PlaceOptions {
  /** Zoom of the space the paths are in; scales the label box. */
  scale: number;
  /** Font size of the pill in the same space. */
  fontPx: number;
  cache?: BadgeCache;
  /** While true (a drag), an edge keeps its cached fraction even though its path changed. */
  freeze?: boolean;
}

function labelBox(label: string | undefined, poly: Poly, scale: number): Rect | null {
  if (!label) return null;
  const plain = label.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ');
  const chars = Math.max(0, ...plain.split(/\r?\n/).map((l) => l.trim().length));
  if (!chars) return null;
  const c = pointAt(poly, poly.length / 2);
  const w = (chars * 6.5 + 8) * scale;
  const h = 18 * scale;
  return { x: c.x - w / 2, y: c.y - h / 2, w, h };
}

/** Places the badge of every edge with text. Edges are processed in id order, so the result does not depend on input order. */
export function placeBadges(edges: readonly BadgeEdge[], options: PlaceOptions): PlacedBadge[] {
  const cache = options.cache ?? new BadgeCache();
  const sorted = [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const obstacles: { id: string; poly: Poly }[] = [];
  for (const e of sorted) {
    const poly = cache.poly(e.d);
    if (poly) obstacles.push({ id: e.id, poly });
  }
  const placed: PlacedBadge[] = [];
  const taken: Rect[] = [];
  const live = new Set<string>();
  for (const e of sorted) {
    const text = badgeText(e.text ?? '');
    if (!text) continue;
    const poly = cache.poly(e.d);
    if (!poly) continue;
    live.add(e.id);
    const { w, h } = badgeSize(text, options.fontPx);
    const label = labelBox(e.label, poly, options.scale);
    // Not the size: zoom changes it on every wheel tick, and a re-search then would make the badge jump along the edge.
    const sig = `${e.d}|${label ? (e.label ?? '') : ''}`;
    const entry = cache.entries.get(e.id);
    let fraction: number;
    if (entry && (entry.sig === sig || options.freeze)) fraction = entry.fraction;
    else {
      cache.searches++;
      fraction = search(poly, e.id, w, h, label, taken, obstacles);
      cache.entries.set(e.id, { sig, fraction });
    }
    const p = pointAt(poly, poly.length * fraction);
    taken.push({ x: p.x - w / 2, y: p.y - h / 2, w, h });
    placed.push({ id: e.id, text, x: p.x, y: p.y, w, h, fontPx: options.fontPx, fraction });
  }
  for (const id of [...cache.entries.keys()]) if (!live.has(id) && !options.freeze) cache.entries.delete(id);
  return placed;
}

const W_BEND = 40;
const W_HOP = 40;
const W_LABEL = 80;
const W_BADGE = 80;
const W_SHORT = 40;
const SOFT_CAP = 9;

function search(
  poly: Poly,
  id: string,
  w: number,
  h: number,
  label: Rect | null,
  taken: readonly Rect[],
  obstacles: readonly { id: string; poly: Poly }[],
): number {
  const hw = w / 2 + WINDOW_MARGIN;
  let best = PLAIN[0];
  let bestScore = Infinity;
  for (const f of label ? LABELLED : PLAIN) {
    const s = poly.length * f;
    const lo = s - hw;
    const hi = s + hw;
    let score = 0;
    const overflow = Math.max(0, -lo) + Math.max(0, hi - poly.length);
    if (overflow > 0) score += W_SHORT + overflow * 0.1;
    // Straightness of the window: no curve piece (hop or rounded corner) and no corner inside it.
    let bent = false;
    let prev: Seg | null = null;
    for (const g of poly.segs) {
      if (g.start + g.len <= lo) continue;
      if (g.start >= hi) break;
      if (g.curve) bent = true;
      else if (prev && !prev.curve) {
        const a = Math.atan2(prev.y1 - prev.y0, prev.x1 - prev.x0);
        const b = Math.atan2(g.y1 - g.y0, g.x1 - g.x0);
        let da = Math.abs(a - b);
        if (da > Math.PI) da = 2 * Math.PI - da;
        if (da > STRAIGHT_TOLERANCE) bent = true;
      }
      prev = g;
    }
    if (bent) score += W_BEND;
    for (const pc of poly.pieces) {
      const r = pc.radius + HOP_CLEARANCE;
      if (lo < pc.end + r && hi > pc.start - r) {
        score += W_HOP;
        break;
      }
    }
    const c = pointAt(poly, s);
    const rect: Rect = { x: c.x - w / 2, y: c.y - h / 2, w, h };
    if (label && overlaps(rect, label, 2)) score += W_LABEL;
    if (taken.some((t) => overlaps(rect, t, 2))) score += W_BADGE;
    let crossings = 0;
    for (const o of obstacles) {
      if (o.id === id) continue;
      for (const g of o.poly.segs) {
        if (Math.max(g.x0, g.x1) < rect.x || Math.min(g.x0, g.x1) > rect.x + w) continue;
        if (Math.max(g.y0, g.y1) < rect.y || Math.min(g.y0, g.y1) > rect.y + h) continue;
        if (segmentHits(g, rect)) {
          crossings++;
          break;
        }
      }
      if (crossings >= SOFT_CAP) break;
    }
    score += Math.min(SOFT_CAP, crossings);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The badges as a <g> of <rect> and plain <text> (no foreignObject), for SVG, PNG and PDF export. Values come from the file,
 * so text is set through textContent and the serialiser escapes it; nothing is parsed as markup.
 */
export function badgesToSvg(doc: Document, badges: readonly PlacedBadge[], palette: BadgeColours, fontFamily: string): SVGGElement {
  const g = doc.createElementNS(SVG_NS, 'g') as SVGGElement;
  g.setAttribute('data-speed-badges', '');
  for (const b of badges) {
    const rect = doc.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', fmt(b.x - b.w / 2));
    rect.setAttribute('y', fmt(b.y - b.h / 2));
    rect.setAttribute('width', fmt(b.w));
    rect.setAttribute('height', fmt(b.h));
    rect.setAttribute('rx', fmt(b.h / 2));
    rect.setAttribute('fill', palette.fill);
    rect.setAttribute('stroke', palette.stroke);
    rect.setAttribute('stroke-width', '1');
    const text = doc.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', fmt(b.x));
    text.setAttribute('y', fmt(b.y));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('font-family', fontFamily);
    text.setAttribute('font-size', fmt(b.fontPx));
    text.setAttribute('fill', palette.text);
    text.textContent = b.text;
    g.append(rect, text);
  }
  return g;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);
