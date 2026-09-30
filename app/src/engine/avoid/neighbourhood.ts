import type { EdgeInput, ShapeInput } from './core';

/**
 * Local-neighbourhood routing for drag previews on large diagrams (the "route only a local neighbourhood while dragging"
 * tier of the revised gate in docs/decisions/p0-libavoid-spike.md). A whole-graph libavoid transaction grows with the
 * diagram (about 0.6 s for one moved shape among 1000), far too slow for a live preview; a neighbourhood of a few dozen
 * shapes routes in milliseconds. The full-quality route on drop still sees the whole diagram.
 */

/** Distance (px) around the dragged shapes' swept box, and around the kept edges, that still counts as near. */
export const LOCAL_MARGIN = 100;

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** An avoid edge with its current interior route points (absolute), as the model holds them. */
export interface IndexedEdgeInput extends EdgeInput {
  points: { x: number; y: number }[];
}

/** What a drag needs to pick a neighbourhood each mouse move; built once per drag (the model does not change mid-drag). */
export interface RouteIndex {
  shapes: ShapeInput[];
  byId: Map<string, ShapeInput>;
  edges: IndexedEdgeInput[];
}

export function buildRouteIndex(shapes: ShapeInput[], edges: IndexedEdgeInput[]): RouteIndex {
  return { shapes, byId: new Map(shapes.map((s) => [s.id, s])), edges };
}

const boxOf = (s: ShapeInput): Box => ({ x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h });
const union = (a: Box | undefined, b: Box): Box =>
  a ? { x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) } : { ...b };
const grow = (b: Box, m: number): Box => ({ x1: b.x1 - m, y1: b.y1 - m, x2: b.x2 + m, y2: b.y2 + m });
const overlaps = (a: Box, b: Box) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const centre = (s: ShapeInput) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });

/** Whether any segment of the polyline touches the box (bounding-box test per segment; routes are orthogonal). */
function polylineTouches(pts: { x: number; y: number }[], r: Box): boolean {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (overlaps({ x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) }, r)) return true;
  }
  return false;
}

/**
 * The shapes and edges to route for one drag frame: the moved shapes shifted by (dx, dy); every edge attached to a moved
 * shape; every other edge whose current route passes within LOCAL_MARGIN of the dragged shapes' swept box (so it moves
 * aside live); and every shape within LOCAL_MARGIN of those edges and the swept box, as obstacles. Both end shapes of a kept
 * edge are always included.
 */
export function localSnapshot(index: RouteIndex, moved: Set<string>, dx: number, dy: number): { shapes: ShapeInput[]; edges: EdgeInput[] } {
  const at = (s: ShapeInput): ShapeInput => (moved.has(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s);
  let swept: Box | undefined;
  for (const id of moved) {
    const s = index.byId.get(id);
    if (s) swept = union(union(swept, boxOf(s)), boxOf(at(s)));
  }
  if (!swept) return { shapes: [], edges: [] };
  const near = grow(swept, LOCAL_MARGIN);
  let area: Box = swept;
  const edges: EdgeInput[] = [];
  for (const e of index.edges) {
    const from = index.byId.get(e.from);
    const to = index.byId.get(e.to);
    if (!from || !to) continue;
    const attached = moved.has(e.from) || moved.has(e.to);
    if (!attached && !polylineTouches([centre(from), ...e.points, centre(to)], near)) continue;
    edges.push({ id: e.id, from: e.from, to: e.to });
    area = union(union(area, boxOf(at(from))), boxOf(at(to)));
    for (const p of e.points) area = union(area, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  }
  if (!edges.length) return { shapes: [], edges: [] };
  const region = grow(area, LOCAL_MARGIN);
  const shapes = index.shapes.map(at).filter((s) => overlaps(boxOf(s), region));
  return { shapes, edges };
}
