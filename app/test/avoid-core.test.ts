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
});
