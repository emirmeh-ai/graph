import { afterEach, describe, expect, it } from 'vitest';
import { exportVsdx } from '@graph/vsdx';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { newDocument, saveDocument } from '../src/io/document';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

describe('vsdx export of free lines', () => {
  it('does not fail on terminal-less edges next to connected ones', async () => {
    engine = new MaxGraphEngine();
    const doc = newDocument(engine);
    engine.addShape('rectangle', { x: 0, y: 0 });
    engine.addFreeEdge('arrow', [{ x: 0, y: 200 }, { x: 150, y: 200 }]);
    engine.addFreeEdge('pen', [{ x: 0, y: 300 }, { x: 20, y: 320 }, { x: 50, y: 290 }, { x: 90, y: 300 }]);
    const out = await exportVsdx({
      name: 'free',
      drawio: saveDocument(engine, doc),
      geometry: engine.modelGeometry(),
      activePage: 0,
      rasterise: async () => new Uint8Array(),
    });
    expect(out.bytes.length).toBeGreaterThan(100);
  });
});
