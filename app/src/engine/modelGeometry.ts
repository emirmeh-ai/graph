/** Pure geometry for `DiagramEngine.modelGeometry()`: where an edge meets its end shapes, in model coordinates. */

export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The point where the line from a rectangle's centre towards `toward` leaves the rectangle. A fixed anchor
 * (draw.io `exitX`/`exitY`, `entryX`/`entryY`, each 0..1) wins when given. Rectangle boundary, not the true perimeter
 * of an ellipse or diamond: enough for an exporter that glues the connector to the shape anyway.
 */
export function boundaryPoint(r: Rect, toward: Pt, anchor?: { x: number; y: number }): Pt {
  if (anchor) return { x: r.x + anchor.x * r.w, y: r.y + anchor.y * r.h };
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? r.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? r.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy, 1e9);
  // Inside the rectangle already (a waypoint within the shape): stay at the centre rather than jump outwards.
  if (s >= 1) return { x: cx, y: cy };
  return { x: cx + dx * s, y: cy + dy * s };
}

export const centre = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Parses an anchor pair from a style; both must be numbers. */
export function anchorOf(style: Record<string, unknown>, prefix: 'exit' | 'entry'): { x: number; y: number } | undefined {
  const x = Number(style[`${prefix}X`]);
  const y = Number(style[`${prefix}Y`]);
  return Number.isFinite(x) && Number.isFinite(y) && style[`${prefix}X`] !== undefined && style[`${prefix}Y`] !== undefined ? { x, y } : undefined;
}
