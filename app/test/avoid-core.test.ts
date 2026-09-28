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
