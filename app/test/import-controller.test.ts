import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { irToModel } from '../src/interop/build';
import { emptyGraph } from '../src/interop/ir';
import { IMPORTERS, IMPORT_EXTENSIONS, detectImporter, importerById, type ImportInput, type ImportOutput, type Importer } from '../src/interop/registry';
import { EditorController, MAX_IMPORT_BYTES, UNTITLED, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

let engine: MaxGraphEngine;
let controller: EditorController;

function setup() {
  const files = fakeFiles();
  const autosave = memoryAutosave();
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, files, autosave, createEditorStore('light'), 1000);
  return { files, autosave, state: () => controller.store.getState() };
}

/** A working importer standing in for a real one: two nodes, one avoid edge, optional warnings and extra pages. */
function fakeImporter(warnings: string[] = [], pages = 1, hold?: Promise<void>): Importer & { inputs: ImportInput[] } {
  const inputs: ImportInput[] = [];
  return {
    inputs,
    async import(input): Promise<ImportOutput> {
      inputs.push(input);
      await hold;
      const ir = emptyGraph();
      ir.nodes.push({ id: 'a', label: 'A' }, { id: 'b', label: 'B' });
      ir.edges.push({ id: 'e', from: 'a', to: 'b' });
      const modelXml = await irToModel(ir);
      return { pages: Array.from({ length: pages }, (_, i) => ({ name: `Page-${i + 1}`, modelXml })), warnings };
    },
  };
}
const use = (id: 'mermaid' | 'terraform' | 'neighbors' | 'vsdx', imp: Importer) => vi.spyOn(importerById(id), 'load').mockResolvedValue(imp);

afterEach(() => {
  vi.restoreAllMocks();
  controller?.dispose();
  engine?.destroy();
});

describe('registry', () => {
  it('has the six importers, each loading to something with an import function', async () => {
    expect(IMPORTERS.map((i) => i.id)).toEqual(['mermaid', 'terraform', 'neighbors', 'vsdx', 'lucid', 'trace']);
    for (const entry of IMPORTERS) {
      const importer = await entry.load();
      expect(typeof importer.import).toBe('function');
    }
  });

  it('tells formats apart by content, then by extension', () => {
    expect(detectImporter('a.txt', 'flowchart LR\n A-->B')?.id).toBe('mermaid');
    expect(detectImporter('a.txt', '%% note\ngraph TD\n')?.id).toBe('mermaid');
    expect(detectImporter('x.json', '{"format_version":"1.2","terraform_version":"1.9.0"}')?.id).toBe('terraform');
    expect(detectImporter('x.txt', 'Device ID: sw1\nInterface: Gi0/1')?.id).toBe('neighbors');
    expect(detectImporter('x.bin', 'PK\u0003\u0004rest')?.id).toBe('vsdx');
    expect(detectImporter('x.vsdx', 'garbage')?.id).toBe('vsdx');
    expect(detectImporter('x.png', 'garbage')).toBeUndefined();
    expect(IMPORT_EXTENSIONS).toContain('.vsdx');
  });
});

describe('EditorController import', () => {
  it('a failing importer leaves the open diagram, its file name and its dirty flag untouched, and says why', async () => {
    const { state } = setup();
    engine.addShape('rectangle', { x: 0, y: 0 });
    const before = engine.serialize();
    use('terraform', { import: async () => { throw new Error('boom: cannot read this'); } });
    await controller.importText('terraform', '{}');
    expect(engine.serialize()).toBe(before);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toContain('boom: cannot read this');
    expect(state().fileName).toBe(UNTITLED);
  });

  it('lands in a new untitled, unsaved document: routed edges, dirty, no file handle, autosaved, warnings shown', async () => {
    const { files, autosave, state } = setup();
    // An open saved file with a handle.
    files.next = { name: 'work.drawio', text: '<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>', handle: { name: 'work.drawio', getFile: async () => new File([''], 'work.drawio'), createWritable: async () => ({ write: async () => {}, close: async () => {} }) } };
    await controller.open();
    expect(state().fileName).toBe('work.drawio');
    const imp = fakeImporter(['click ignored.', 'classDef ignored.'], 2);
    use('mermaid', imp);
    await controller.importText('mermaid', 'graph LR\n A-->B', { k: 'v' });
    expect(imp.inputs).toEqual([{ name: 'pasted text', text: 'graph LR\n A-->B', options: { k: 'v' } }]);
    expect(state()).toMatchObject({ fileName: UNTITLED, dirty: true });
    expect(state().notice).toMatchObject({ kind: 'info' });
    expect(state().notice!.text).toContain('2 notes: click ignored. classDef ignored.');
    expect(engine.getCells().filter((c) => c.kind === 'vertex')).toHaveLength(2);
    expect(engine.serialize()).toContain('libavoid=1');
    // Saving must ask where to save (no handle carried over from work.drawio) and write both pages.
    await controller.save();
    expect(files.saveCalls.at(-1)).toMatchObject({ name: UNTITLED, handle: undefined });
    expect([...files.disk.values()].at(-1)!.match(/<diagram /g)).toHaveLength(2);
    expect(autosave.record?.name).toBe(UNTITLED);
  });

  it('shortens a long warning list', async () => {
    const { state } = setup();
    use('terraform', fakeImporter(Array.from({ length: 7 }, (_, i) => `w${i}.`)));
    await controller.importText('terraform', '{}');
    expect(state().notice!.text).toContain('7 notes: w0. w1. w2. w3. (+3 more)');
  });

  it('a page-less result is an error, not an empty document', async () => {
    const { state } = setup();
    use('mermaid', { import: async () => ({ pages: [], warnings: [] }) });
    await controller.importText('mermaid', 'x');
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().dirty).toBe(false);
  });

  it('drops the import when the diagram is edited while it runs, and refuses a second import meanwhile', async () => {
    const { state } = setup();
    let release!: () => void;
    const imp = fakeImporter([], 1, new Promise<void>((r) => (release = r)));
    use('mermaid', imp);
    const first = controller.importText('mermaid', 'a');
    await controller.importText('mermaid', 'b'); // refused: already importing
    engine.addShape('rectangle', { x: 0, y: 0 });
    release();
    await first;
    expect(imp.inputs).toHaveLength(1);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toContain('changed while importing');
    expect(engine.getCells()).toHaveLength(1);
  });

  it('importFile: picks the importer by content, decodes text, passes bytes for a zip, ignores cancel', async () => {
    const { files, state } = setup();
    const mermaid = fakeImporter();
    const vsdx = fakeImporter();
    use('mermaid', mermaid);
    use('vsdx', vsdx);
    await controller.importFile(); // cancelled: files.nextBinary is null
    expect(state().dirty).toBe(false);
    files.nextBinary = { name: 'flow.txt', bytes: new TextEncoder().encode('flowchart TD\n A-->B') };
    await controller.importFile();
    expect(mermaid.inputs[0]).toMatchObject({ name: 'flow.txt', text: 'flowchart TD\n A-->B' });
    files.nextBinary = { name: 'net.vsdx', bytes: Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9]) };
    await controller.importFile();
    expect(vsdx.inputs[0].bytes).toEqual(Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9]));
    expect(vsdx.inputs[0].text).toBeUndefined();
  });

  it('importFile: refuses an unknown format and an oversized file without touching the diagram', async () => {
    const { files, state } = setup();
    files.nextBinary = { name: 'pic.png', bytes: Uint8Array.from([1, 2, 3]) };
    await controller.importFile();
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toContain('not recognised');
    files.nextBinary = { name: 'big.vsdx', bytes: new Uint8Array(MAX_IMPORT_BYTES + 1) };
    await controller.importFile();
    expect(state().notice!.text).toContain('25 MB is the most Graph opens');
    expect(state().dirty).toBe(false);
  });

  it('exportDiagram("vsdx") downloads a Visio package (a zip) and stays quiet without approximations', async () => {
    const { files, state } = setup();
    engine.addShape('rectangle', { x: 0, y: 0 });
    await controller.exportDiagram('vsdx');
    expect(files.downloads).toHaveLength(1);
    expect(files.downloads[0].name).toMatch(/\.vsdx$/);
    expect(state().notice).toBeNull();
  });
});
