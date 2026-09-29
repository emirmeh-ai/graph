/** Pure geometry for align and distribute. Boxes are in one shared (absolute) frame; results are shifts to apply. */

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AlignMode = 'left' | 'centerH' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'h' | 'v';
export type Shifts = Map<string, { dx: number; dy: number }>;

/** Moves every box to the selection's left/right/top/bottom edge or centre line. Boxes already in place get no entry. */
export function alignBoxes(boxes: Box[], mode: AlignMode): Shifts {
  const shifts: Shifts = new Map();
  if (boxes.length < 2) return shifts;
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  for (const b of boxes) {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = left - b.x;
    else if (mode === 'right') dx = right - (b.x + b.w);
    else if (mode === 'centerH') dx = (left + right) / 2 - (b.x + b.w / 2);
    else if (mode === 'top') dy = top - b.y;
    else if (mode === 'bottom') dy = bottom - (b.y + b.h);
    else dy = (top + bottom) / 2 - (b.y + b.h / 2);
    if (dx || dy) shifts.set(b.id, { dx, dy });
  }
  return shifts;
}

/**
 * Spaces the boxes so the gaps between neighbours are equal, keeping the two outermost boxes where they are.
 * Order is by position (ties by id, so the result is deterministic). Needs at least three boxes.
 */
export function distributeBoxes(boxes: Box[], axis: DistributeAxis): Shifts {
  const shifts: Shifts = new Map();
  if (boxes.length < 3) return shifts;
  const pos = (b: Box) => (axis === 'h' ? b.x : b.y);
  const size = (b: Box) => (axis === 'h' ? b.w : b.h);
  const sorted = [...boxes].sort((a, b) => pos(a) - pos(b) || (a.id < b.id ? -1 : 1));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - sorted.reduce((sum, b) => sum + size(b), 0)) / (sorted.length - 1);
  let cursor = pos(first) + size(first) + gap;
  for (const b of sorted.slice(1, -1)) {
    const d = cursor - pos(b);
    if (d) shifts.set(b.id, axis === 'h' ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    cursor += size(b) + gap;
  }
  return shifts;
}
