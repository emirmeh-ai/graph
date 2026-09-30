import type { Point } from './DiagramEngine';

/** Path data of the visible stroke inside an edge's shape node, skipping maxGraph's transparent hit-area path. */
export function strokePathData(node: Element): string | null {
  for (const path of Array.from(node.querySelectorAll('path'))) {
    const stroke = path.getAttribute('stroke');
    const d = path.getAttribute('d');
    if (d && stroke && stroke !== 'none' && stroke !== 'transparent') return d;
  }
  return null;
}

/** Fallback when the shape has no usable path: a polyline through the edge's absolute points. */
export function polylineData(points: readonly (Point | null)[] | undefined): string | null {
  const pts = (points ?? []).filter((p): p is Point => !!p);
  if (pts.length < 2) return null;
  return pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
}
