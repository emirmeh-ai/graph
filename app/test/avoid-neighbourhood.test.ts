import { describe, expect, it } from 'vitest';
import { buildRouteIndex, localSnapshot, LOCAL_MARGIN } from '../src/engine/avoid/neighbourhood';
import type { ShapeInput } from '../src/engine/avoid/core';

/** A row of 80x40 shapes every 160 px: s0 at x=0, s1 at x=160, ... */
const row = (n: number, y = 0): ShapeInput[] => Array.from({ length: n }, (_, i) => ({ id: `s${i}${y ? `_${y}` : ''}`, x: i * 160, y, w: 80, h: 40 }));

describe('localSnapshot', () => {
  const shapes = row(30);
  const edges = [
    { id: 'near', from: 's1', to: 's2', points: [] },
    { id: 'attached', from: 's1', to: 's29', points: [] }, // long edge from the dragged shape
    { id: 'far', from: 's20', to: 's21', points: [] },
    // Not attached to s1 but routed right past it: it must re-route live as s1 moves.
    { id: 'passing', from: 's25', to: 's26', points: [{ x: 4200, y: 60 }, { x: 170, y: 60 }, { x: 170, y: 200 }, { x: 4200, y: 200 }] },
  ];
  const index = buildRouteIndex(shapes, edges);

  it('shifts the moved shapes and leaves the others where they are', () => {
    const snap = localSnapshot(index, new Set(['s1']), 30, 20);
    expect(snap.shapes.find((s) => s.id === 's1')).toMatchObject({ x: 190, y: 20 });
    expect(snap.shapes.find((s) => s.id === 's2')).toMatchObject({ x: 320, y: 0 });
  });

  it('keeps edges attached to a moved shape, however far their other end, with both end shapes', () => {
    const snap = localSnapshot(index, new Set(['s1']), 30, 20);
    const ids = snap.edges.map((e) => e.id);
    expect(ids).toContain('near');
    expect(ids).toContain('attached');
    const shapeIds = new Set(snap.shapes.map((s) => s.id));
    for (const e of snap.edges) {
      expect(shapeIds.has(e.from)).toBe(true);
      expect(shapeIds.has(e.to)).toBe(true);
    }
  });

  it('keeps an unattached edge whose current route crosses the swept area, drops one that is far away', () => {
    const ids = localSnapshot(index, new Set(['s1']), 30, 20).edges.map((e) => e.id);
    expect(ids).toContain('passing');
    expect(ids).not.toContain('far');
  });

  it('includes obstacles around the kept edges, and not the whole diagram when the drag is local', () => {
    const small = buildRouteIndex([...row(30), ...row(30, 2000)], [{ id: 'near', from: 's1', to: 's2', points: [] }]);
    const snap = localSnapshot(small, new Set(['s1']), 30, 20);
    const ids = snap.shapes.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['s0', 's1', 's2', 's3']));
    expect(ids).not.toContain('s10');
    expect(ids).not.toContain('s1_2000'); // far below
    expect(snap.shapes.length).toBeLessThan(10);
    // Everything within the margin of the swept box is an obstacle.
    expect(LOCAL_MARGIN).toBeGreaterThan(0);
  });

  it('has no edges when nothing near the drag is routed', () => {
    // (The long s1-s29 edge and the passing edge run past s10, so leave them out here.)
    const snap = localSnapshot(buildRouteIndex(shapes, edges.filter((e) => e.id === 'near' || e.id === 'far')), new Set(['s10']), 5, 5);
    expect(snap.edges).toEqual([]);
  });
});
