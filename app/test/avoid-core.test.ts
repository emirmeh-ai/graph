import { describe, expect, it, afterEach } from 'vitest';
import { AvoidCore } from '../src/engine/avoid/core';

describe('AvoidCore shape sync', () => {
  let core: AvoidCore;
  afterEach(() => core?.dispose());

  it('accepts a shape with no error', async () => {
    core = new AvoidCore();
    await core.ready;
    expect(() => core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }])).not.toThrow();
  });

  it('moving a shape does not throw and does not require re-adding it', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }]);
    expect(() => core.syncShapes([{ id: 'a', x: 100, y: 0, w: 40, h: 40 }])).not.toThrow();
  });

  it('removing a shape does not throw', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }]);
    expect(() => core.syncShapes([])).not.toThrow();
  });
});

describe('AvoidCore edge sync and routing', () => {
  let core: AvoidCore;
  afterEach(() => core?.dispose());

  it('routes a straight line between two shapes with no obstacle between them', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
    const routes = core.route('full');
    expect(routes).toHaveLength(1);
    expect(routes[0].edgeId).toBe('e1');
    expect(routes[0].points.length).toBeGreaterThanOrEqual(2);
  });

  it('drops a route when its edge is removed', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
    core.route('full');
    core.syncEdges([]);
    expect(core.route('full')).toHaveLength(0);
  });

  it('routes around an obstacle placed directly between two shapes', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'obstacle', x: 100, y: -20, w: 40, h: 80 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
    const [route] = core.route('full');
    // A straight line from a's center to b's center runs along y=20, which is well inside
    // `obstacle`'s bounding box (y in [-20,60]) the whole way, so a real router must detour.
    //
    // NOTE: the obstacle here is deliberately taller (h:80, y:-20) than `a`/`b` (h:40, y:0).
    // With all three shapes sharing the same y-range (0-40, as in the plan's original fixture),
    // libavoid's orthogonal router found it cheapest to route along the shared top edge (y=0)
    // rather than swing further out -- verified empirically: that fixture produced the 4-point
    // route [(20,20),(20,0),(220,0),(220,20)], which touches the obstacle's boundary but never
    // leaves a y in [-1,41] band. Touching a boundary at y=0 is real avoidance (the route never
    // enters the obstacle's open interior), but it doesn't prove avoidance to an assertion whose
    // threshold sits inside the obstacle's own y-range. Making the obstacle taller than its
    // neighbours forces the boundary the router hugs to sit clearly outside any plausible
    // direct-line band, so this assertion can't be satisfied by a straight-through route no
    // matter where the band's threshold is drawn -- confirmed by removing `obstacle` from
    // syncShapes as a mutation-test sanity check: the route then collapses to the 2-point
    // straight line [(20,20),(220,20)], which never leaves the band.
    const leavesTheBand = route.points.some((p) => p.y < -1 || p.y > 41);
    expect(leavesTheBand).toBe(true);
  });

  it('keeps clear of shape boundaries instead of grazing them (shapeBufferDistance)', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'obstacle', x: 100, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
    const [route] = core.route('full');
    // Without a buffer the detour ran exactly along y=0, flush with the obstacle's top edge.
    const detourY = Math.min(...route.points.map((p) => p.y));
    expect(detourY).toBeLessThan(0);
  });

  it('cheap tier still produces a route (just lower quality)', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
    const routes = core.route('cheap');
    expect(routes[0].points.length).toBeGreaterThanOrEqual(2);
  });
});
