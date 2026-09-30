import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { importerById, type Importer } from '../src/interop/registry';
import { EditorController, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

let engine: MaxGraphEngine;
let controller: EditorController;
afterEach(() => {
  vi.restoreAllMocks();
  controller?.dispose();
  engine?.destroy();
});

const BAD_MODELS: Record<string, string> = {
  'not xml': '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="x" vertex="1" parent="1"><mxGeometry',
  'no root': '<mxGraphModel></mxGraphModel>',
  'cell before its parent, then junk': '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" vertex="1" parent="nope"><mxGeometry width="10" height="10" as="geometry"/></mxCell></root></mxGraphModel>',
};

describe('a failing model load during import', () => {
  for (const [name, modelXml] of Object.entries(BAD_MODELS)) {
    it(`leaves the open diagram, file state and dirty flag untouched (${name})`, async () => {
      const files = fakeFiles();
      engine = new MaxGraphEngine();
      controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
      files.next = { name: 'work.drawio', text: '<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>' };
      await controller.open();
      engine.addShape('rectangle', { x: 10, y: 20 });
      controller.store.setState({ dirty: false }); // as if saved
      const before = engine.serialize();
      const bad: Importer = { import: async () => ({ pages: [{ name: 'P', modelXml }], warnings: [] }) };
      vi.spyOn(importerById('mermaid'), 'load').mockResolvedValue(bad);
      await controller.importText('mermaid', 'x');
      const s = controller.store.getState();
      expect(s.notice).toMatchObject({ kind: 'error' });
      expect(s.fileName).toBe('work.drawio');
      expect(s.dirty).toBe(false);
      expect(engine.serialize()).toBe(before);
      // The next save still writes the original document, not a half-imported one.
      await controller.save();
      expect(files.saveCalls.at(-1)).toMatchObject({ name: 'work.drawio' });
      expect([...files.disk.values()].at(-1)).toContain('vertex="1"');
    });
  }
});

describe('engine.load throwing after it started replacing the diagram', () => {
  it('restores the previous diagram from a snapshot', async () => {
    const files = fakeFiles();
    engine = new MaxGraphEngine();
    controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
    engine.addShape('rectangle', { x: 10, y: 20 });
    controller.store.setState({ dirty: false });
    const before = engine.serialize();
    const good = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n" value="N" vertex="1" parent="1"><mxGeometry width="40" height="40" as="geometry"/></mxCell></root></mxGraphModel>';
    vi.spyOn(importerById('mermaid'), 'load').mockResolvedValue({ import: async () => ({ pages: [{ name: 'P', modelXml: good }], warnings: [] }) });
    const realLoad = engine.load.bind(engine);
    let calls = 0;
    vi.spyOn(engine, 'load').mockImplementation((xml: string) => {
      realLoad(xml);
      if (++calls === 1) throw new Error('boom mid-load');
    });
    await controller.importText('mermaid', 'x');
    expect(calls).toBe(2); // the import, then the restore
    expect(engine.serialize()).toBe(before);
    expect(controller.store.getState()).toMatchObject({ dirty: false, notice: { kind: 'error' } });
    expect(controller.store.getState().notice!.text).toContain('boom mid-load');
  });
});

describe('a second import while one runs', () => {
  it('says so instead of silently dropping it', async () => {
    const files = fakeFiles();
    engine = new MaxGraphEngine();
    controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const model = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
    vi.spyOn(importerById('mermaid'), 'load').mockResolvedValue({
      import: async () => {
        await hold;
        return { pages: [{ name: 'P', modelXml: model }], warnings: [] };
      },
    });
    const first = controller.importText('mermaid', 'a');
    await controller.importText('mermaid', 'b');
    expect(controller.store.getState().notice).toMatchObject({ kind: 'error' });
    expect(controller.store.getState().notice!.text).toContain('already running');
    release();
    await first;
    expect(controller.store.getState().notice!.text).toContain('Imported');
  });
});
