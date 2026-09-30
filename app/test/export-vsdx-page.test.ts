import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

const seen: Array<{ activePage?: number }> = [];
vi.mock('../src/interop/vsdxExport', () => ({
  exportVsdx: async (input: { activePage?: number }) => {
    seen.push(input);
    return { bytes: new Uint8Array([80, 75]), warnings: [] };
  },
}));

let engine: MaxGraphEngine;
let controller: EditorController;
afterEach(() => {
  controller?.dispose();
  engine?.destroy();
  seen.length = 0;
});

describe('vsdx export passes the shown page to the exporter', () => {
  it('sends the open document\'s active page index', async () => {
    engine = new MaxGraphEngine();
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    engine.addShape('rectangle', { x: 0, y: 0 });
    await controller.exportDiagram('vsdx');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.activePage).toBe(0);
  });
});
