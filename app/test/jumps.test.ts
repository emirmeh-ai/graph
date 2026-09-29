import { describe, expect, it } from 'vitest';
import { computeHops, type Seg } from '../src/engine/jumps';

const H = [{ x: 0, y: 50 }, { x: 100, y: 50 }];
const V = [{ x: 50, y: 0 }, { x: 50, y: 100 }];

const ends = (s: Seg) => ({ x: s.x, y: s.y });

describe('computeHops', () => {
  it('returns the original polyline when nothing crosses', () => {
    const segs = computeHops(H, [[{ x: 0, y: 80 }, { x: 100, y: 80 }]], 'arc', 6);
    expect(segs).toEqual([
      { op: 'moveTo', x: 0, y: 50 },
      { op: 'lineTo', x: 100, y: 50 },
    ]);
  });

  it('arc: hop centred on the crossing, 2*size wide', () => {
    const segs = computeHops(H, [V], 'arc', 6);
    expect(segs.map((s) => s.op)).toEqual(['moveTo', 'lineTo', 'quadTo', 'lineTo']);
    expect(ends(segs[1])).toEqual({ x: 44, y: 50 });
    expect(ends(segs[2])).toEqual({ x: 56, y: 50 });
    const q = segs[2] as Extract<Seg, { op: 'quadTo' }>;
    expect(q.cx).toBeCloseTo(50);
    expect(Math.abs(q.cy - 50)).toBeCloseTo(12); // control at 2*size gives an apex of size
  });

  it('gap: breaks the line 2*size wide', () => {
    const segs = computeHops(H, [V], 'gap', 6);
    expect(segs.map((s) => s.op)).toEqual(['moveTo', 'lineTo', 'moveTo', 'lineTo']);
    expect(ends(segs[1])).toEqual({ x: 44, y: 50 });
    expect(ends(segs[2])).toEqual({ x: 56, y: 50 });
  });

  it('sharp: a spike of height size at the crossing', () => {
    const segs = computeHops(H, [V], 'sharp', 6);
    expect(segs.map((s) => s.op)).toEqual(['moveTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo']);
    expect(ends(segs[1])).toEqual({ x: 44, y: 50 });
    expect(segs[2].x).toBeCloseTo(50);
    expect(Math.abs(segs[2].y - 50)).toBeCloseTo(6);
    expect(ends(segs[3])).toEqual({ x: 56, y: 50 });
  });

  it('skips crossings closer than size to a segment end', () => {
    const near = [{ x: 4, y: 0 }, { x: 4, y: 100 }];
    expect(computeHops(H, [near], 'arc', 6)).toHaveLength(2);
    const nearEnd = [{ x: 96, y: 0 }, { x: 96, y: 100 }];
    expect(computeHops(H, [nearEnd], 'arc', 6)).toHaveLength(2);
  });

  it('ignores parallel and collinear segments', () => {
    expect(computeHops(H, [[{ x: 0, y: 60 }, { x: 100, y: 60 }]], 'arc', 6)).toHaveLength(2);
    expect(computeHops(H, [[{ x: 20, y: 50 }, { x: 80, y: 50 }]], 'arc', 6)).toHaveLength(2);
  });

  it('orders two hops along one segment', () => {
    const v2 = [{ x: 20, y: 0 }, { x: 20, y: 100 }];
    const segs = computeHops(H, [V, v2], 'gap', 6);
    const xs = segs.map((s) => s.x);
    expect(xs).toEqual([0, 14, 26, 44, 56, 100]);
  });

  it('skips a second hop that would overlap the first', () => {
    const v2 = [{ x: 55, y: 0 }, { x: 55, y: 100 }];
    const segs = computeHops(H, [V, v2], 'gap', 6);
    expect(segs.map((s) => s.x)).toEqual([0, 44, 56, 100]);
  });

  it('hops exactly once when the crossing is at the bend vertex of the other edge', () => {
    const bend = [{ x: 50, y: 0 }, { x: 50, y: 50 }, { x: 50, y: 100 }]; // vertex right on the line
    const segs = computeHops(H, [bend], 'gap', 6);
    expect(segs.map((s) => s.x)).toEqual([0, 44, 56, 100]);
  });

  it('does not hop when the other polyline only ends on this edge', () => {
    const ends = [{ x: 50, y: 0 }, { x: 50, y: 50 }]; // last point on the line
    expect(computeHops(H, [ends], 'arc', 6)).toHaveLength(2);
    const starts = [{ x: 50, y: 50 }, { x: 50, y: 100 }]; // first point on the line
    expect(computeHops(H, [starts], 'arc', 6)).toHaveLength(2);
  });

  it('ignores edges whose bounding box is far away', () => {
    const far = [{ x: 500, y: 0 }, { x: 500, y: 100 }];
    expect(computeHops(H, [far], 'arc', 6)).toHaveLength(2);
  });

  it('does not hop at a T-junction where another edge ends on this one', () => {
    const t = [{ x: 50, y: 50 }, { x: 50, y: 100 }];
    expect(computeHops(H, [t], 'arc', 6)).toHaveLength(2);
  });

  it('hops a bend of a polyline segment by segment', () => {
    const pts = [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 150 }];
    const other = [{ x: 80, y: 100 }, { x: 120, y: 100 }];
    const segs = computeHops(pts, [other], 'gap', 6);
    expect(segs.map((s) => [s.x, s.y])).toEqual([[0, 50], [100, 50], [100, 94], [100, 106], [100, 150]]);
  });
});
