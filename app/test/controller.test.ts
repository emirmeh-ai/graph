import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize, semanticDiff } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, UNTITLED, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

const fixture = (n: string) => readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8');

let engine: MaxGraphEngine;
let controller: EditorController;

function setup(opts: { files?: ReturnType<typeof fakeFiles>; autosave?: ReturnType<typeof memoryAutosave> } = {}) {
  const files = opts.files ?? fakeFiles();
  const autosave = opts.autosave ?? memoryAutosave();
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, files, autosave, createEditorStore('light'), 1000);
  return { files, autosave, state: () => controller.store.getState() };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  controller?.dispose();
  engine?.destroy();
  vi.useRealTimers();
});

describe('EditorController', () => {
  it('the toolbar connector type is a default for new edges and does not retype the selected edge', () => {
    setup();
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell><mxCell id="b" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell><mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel>`);
    engine.select(['e']);
    controller.setConnectorType('wan');
    expect(controller.store.getState().connectorType).toBe('wan');
    expect(engine.getCells().find((c) => c.id === 'e')!.attrs.connector_type).toBeUndefined();
    controller.setSelectionConnectorType('fibre');
    expect(engine.getCells().find((c) => c.id === 'e')!.attrs.connector_type).toBe('fibre');
  });

  it('starts clean, becomes dirty on edit, and tracks undo/redo and selection', () => {
    const { state } = setup();
    expect(state()).toMatchObject({ dirty: false, canUndo: false, fileName: UNTITLED });
    engine.addShape('rectangle');
    expect(state()).toMatchObject({ dirty: true, canUndo: true, selectionCount: 1 });
    engine.undo();
    expect(state()).toMatchObject({ canUndo: false, canRedo: true });
  });

  it('layer actions: active layer follows the engine, removing a non-empty or last layer reports why', () => {
    const { state } = setup();
    const base = state().activeLayerId;
    expect(base).toBe(engine.activeLayerId());
    controller.addLayer();
    const second = state().activeLayerId;
    expect(second).not.toBe(base);
    controller.setActiveLayer(base);
    engine.addShape('rectangle');
    controller.removeLayer(base);
    expect(state().notice).toMatchObject({ kind: 'error' });
    controller.removeLayer(second);
    expect(state().notice).toBeNull();
    expect(engine.listLayers()).toHaveLength(1);
    controller.removeLayer(base);
    expect(state().notice?.text).toMatch(/at least one layer/);
    engine.undo(); // the layer removal comes back, and the active layer follows
    engine.undo();
    expect(state().activeLayerId).toBe(engine.activeLayerId());
  });

  it('layer refusals become notices: locked active layer blocks addShape, and hidden layers cannot be drawn on or moved to', () => {
    const { state } = setup();
    const base = state().activeLayerId;
    controller.addLayer();
    const second = state().activeLayerId;
    engine.setLayerLocked(second, true);
    expect(state().activeLayerId).toBe(base); // fell back
    controller.setActiveLayer(second);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().activeLayerId).toBe(base);
    controller.setActiveLayer(base);
    expect(state().notice).toBeNull();
    engine.addShape('rectangle');
    controller.moveSelectionToLayer(second);
    expect(state().notice?.text).toMatch(/locked/);
    engine.setLayerLocked(base, true); // no usable layer left
    controller.addShape('ellipse');
    expect(state().notice?.text).toMatch(/locked or hidden/);
    expect(engine.getCells().filter((c) => c.kind === 'vertex')).toHaveLength(1);
  });

  it('unpinSelection delegates to the engine, and hasPinnedSelection follows selection and edits', () => {
    const { state } = setup();
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="libavoid=1;libavoid_pinned=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    expect(state().hasPinnedSelection).toBe(false);
    engine.select(['e']);
    expect(state().hasPinnedSelection).toBe(true);
    const spy = vi.spyOn(engine, 'unpinSelection');
    expect(controller.unpinSelection()).toBe(1);
    expect(spy).toHaveBeenCalledOnce();
    expect(state().hasPinnedSelection).toBe(false);
    engine.undo();
    expect(state().hasPinnedSelection).toBe(true);
  });

  it('setLineJumps forwards to the engine and tracks the toggle', () => {
    const { state } = setup();
    const spy = vi.spyOn(engine, 'setLineJumps');
    expect(state().lineJumps).toBe(false);
    controller.setLineJumps(true);
    expect(spy).toHaveBeenCalledWith(true);
    expect(state().lineJumps).toBe(true);
  });

  it('save with no handle asks where to save, then saves in place afterwards', async () => {
    const { files, state } = setup();
    engine.addShape('rectangle');
    await controller.save();
    expect(files.saveCalls[0].handle).toBeUndefined();
    expect(state().dirty).toBe(false);
    engine.addShape('ellipse');
    expect(state().dirty).toBe(true);
    await controller.save();
    expect(files.saveCalls[1].handle).toBeDefined();
    expect(files.disk.get(UNTITLED)!.match(/vertex="1"/g)).toHaveLength(2);
  });

  it('saveAs always asks where to save', async () => {
    const { files } = setup();
    await controller.save();
    await controller.saveAs();
    expect(files.saveCalls[1].handle).toBeUndefined();
  });

  it('a user cancelling the picker is not an error and leaves the file dirty', async () => {
    const files = fakeFiles();
    files.save = async () => null;
    const { state } = setup({ files });
    engine.addShape('rectangle');
    await controller.save();
    expect(state()).toMatchObject({ dirty: true, notice: null });
  });

  it('a failing write is reported and the file stays dirty', async () => {
    const files = fakeFiles();
    files.save = async () => {
      throw new Error('disk full');
    };
    const { state } = setup({ files });
    engine.addShape('rectangle');
    await controller.save();
    expect(state().dirty).toBe(true);
    expect(state().notice).toEqual({ kind: 'error', text: 'Could not save: disk full' });
  });

  it('opens a file: loads it, names it, is clean, keeps the handle for later saves', async () => {
    const files = fakeFiles();
    const src = fixture('network-campus.drawio');
    files.disk.set('campus.drawio', src);
    files.next = { name: 'campus.drawio', text: src, handle: await files.save(src, 'campus.drawio').then((s) => s!.handle) };
    const { state } = setup({ files });
    await controller.open();
    expect(state()).toMatchObject({ fileName: 'campus.drawio', dirty: false, canUndo: false });
    engine.addShape('rectangle');
    files.saveCalls.length = 0;
    await controller.save();
    expect(files.saveCalls[0].handle?.name).toBe('campus.drawio');
    const written = files.disk.get('campus.drawio')!;
    expect(normalize(written).size).toBe(normalize(src).size + 1);
  });

  it('opening an invalid file shows an error and keeps the current diagram', async () => {
    const files = fakeFiles();
    files.next = { name: 'bad.drawio', text: 'not xml at all <<<' };
    const { state } = setup({ files });
    const id = engine.addShape('rectangle')!;
    await controller.open();
    expect(state().notice?.kind).toBe('error');
    expect(state().notice?.text).toMatch(/Could not open file/);
    expect(state().fileName).toBe(UNTITLED);
    expect(normalize(engine.serialize()).has(id)).toBe(true);
  });

  it('cancelling open does nothing', async () => {
    const { state } = setup();
    await controller.open();
    expect(state().notice).toBeNull();
  });

  it('autosaves after edits, debounced, and only the last state', async () => {
    const { autosave } = setup();
    engine.addShape('rectangle');
    engine.addShape('ellipse');
    await vi.advanceTimersByTimeAsync(999);
    expect(autosave.writes).toBe(0);
    await vi.advanceTimersByTimeAsync(2);
    expect(autosave.writes).toBe(1);
    expect(autosave.record!.text.match(/vertex="1"/g)).toHaveLength(2);
  });

  it('a route that lands after the autosave saves again, but only when the document is modified', async () => {
    const { autosave } = setup();
    const emit = (e: unknown) => (engine as unknown as { emit(e: unknown): void }).emit(e);
    emit({ type: 'change', derived: true });
    await vi.advanceTimersByTimeAsync(1001);
    expect(autosave.writes).toBe(0);
    engine.addShape('rectangle');
    await vi.advanceTimersByTimeAsync(1001);
    expect(autosave.writes).toBe(1);
    emit({ type: 'change', derived: true });
    await vi.advanceTimersByTimeAsync(1001);
    expect(autosave.writes).toBe(2);
    expect(controller.store.getState().dirty).toBe(true);
  });

  it('flushAutosave writes a pending autosave immediately, and is a no-op when nothing is pending', async () => {
    const { autosave } = setup();
    await controller.flushAutosave();
    expect(autosave.writes).toBe(0);
    engine.addShape('rectangle');
    await controller.flushAutosave();
    expect(autosave.writes).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(autosave.writes).toBe(1);
  });

  it('restores an autosave as an unsaved document and tells the user', async () => {
    const src = fixture('cloud-aws.drawio');
    const { files, state } = setup({ autosave: memoryAutosave({ name: 'aws.drawio', text: src, savedAt: 1 }) });
    await controller.restore();
    expect(state()).toMatchObject({ fileName: 'aws.drawio', dirty: true });
    expect(state().notice?.kind).toBe('info');
    await controller.save();
    expect(semanticDiff(src, files.disk.get('aws.drawio')!)).toEqual([]);
  });

  it('a corrupt autosave is reported and the editor still starts empty', async () => {
    const { state } = setup({ autosave: memoryAutosave({ name: 'x.drawio', text: '<broken', savedAt: 1 }) });
    await controller.restore();
    expect(state().notice?.text).toMatch(/Could not restore autosave/);
    expect(state().dirty).toBe(false);
  });

  it('an autosave write failure is surfaced', async () => {
    const autosave = memoryAutosave();
    autosave.write = async () => {
      throw new Error('disk on fire');
    };
    const { state } = setup({ autosave });
    engine.addShape('rectangle');
    await vi.advanceTimersByTimeAsync(1100);
    expect(state().notice?.text).toBe('Autosave failed: disk on fire');
  });

  it('newFile resets name, dirty flag and history', async () => {
    const { state } = setup();
    engine.addShape('rectangle');
    controller.newFile();
    expect(state()).toMatchObject({ fileName: UNTITLED, dirty: false, canUndo: false });
    expect(normalize(engine.serialize()).size).toBe(2);
  });

  it('bumps revision on edits and loads, tracks selected ids, and toggles the schedule', async () => {
    const files = fakeFiles();
    const src = fixture('network-branch.drawio');
    files.next = { name: 'b.drawio', text: src };
    const { state } = setup({ files });
    const r0 = state().revision;
    await controller.open();
    expect(state().revision).toBeGreaterThan(r0);
    expect(state().dirty).toBe(false); // a load is not an edit
    const r1 = state().revision;
    engine.updateAttributes([{ id: 'l1', attrs: { notes: 'x' } }]);
    expect(state().revision).toBe(r1 + 1);
    expect(state().dirty).toBe(true);
    engine.select(['l1', 'l2']);
    expect(state().selectedIds).toEqual(['l1', 'l2']);
    expect(state().scheduleOpen).toBe(false);
    controller.toggleSchedule();
    expect(state().scheduleOpen).toBe(true);
    controller.toggleSchedule(false);
    expect(state().scheduleOpen).toBe(false);
    // The schedule and the design check are both tall bottom cards: opening one closes the other.
    controller.toggleSchedule(true);
    controller.toggleReview();
    expect(state()).toMatchObject({ reviewOpen: true, scheduleOpen: false });
    controller.toggleSchedule();
    expect(state()).toMatchObject({ reviewOpen: false, scheduleOpen: true });
    controller.toggleReview(false);
    expect(state().scheduleOpen).toBe(true);
  });
});

describe('schedule scope', () => {
  it('CSV and PDF rows follow the chosen scope; a snapshot of the selection; reset to all on open and new', async () => {
    const files = fakeFiles();
    files.next = { name: 'b.drawio', text: fixture('network-branch.drawio') };
    const { state } = setup({ files });
    await controller.open();
    expect(state().scheduleScope).toEqual({ kind: 'all' });
    expect(controller.scheduleRows()).toHaveLength(5);

    engine.select(['l1']);
    controller.setScheduleScope('selection');
    expect(state().scheduleScope).toEqual({ kind: 'selection', ids: ['l1'] });
    engine.select(['l2']); // clicking a row later does not change the scope
    expect(controller.scheduleRows().map((r) => r.id)).toEqual(['l1']);
    controller.exportSchedule('csv');
    const csv = String(files.downloads.at(-1)!.data);
    expect(csv.trim().split('\r\n')).toHaveLength(2); // header + l1

    const layer = engine.activeLayerId();
    expect(controller.scheduleNote()).toBe('selection');
    controller.setScheduleScope({ kind: 'layer', layerId: layer });
    expect(controller.scheduleRows()).toHaveLength(5);
    expect(controller.scheduleNote()).toBe(`layer ${engine.listLayers()[0].name}`);
    controller.setScheduleScope('all');
    expect(state().scheduleScope).toEqual({ kind: 'all' });
    expect(controller.scheduleNote()).toBeUndefined();

    controller.setScheduleScope('selection');
    files.next = { name: 'b.drawio', text: fixture('network-branch.drawio') };
    await controller.open();
    expect(state().scheduleScope).toEqual({ kind: 'all' });
    controller.setScheduleScope({ kind: 'layer', layerId: layer });
    controller.newFile();
    expect(state().scheduleScope).toEqual({ kind: 'all' });
  });

  it('a layer scope whose layer is hidden, removed or undone falls back to the whole diagram (panel rows, CSV, PDF note)', async () => {
    const files = fakeFiles();
    files.next = { name: 'b.drawio', text: fixture('network-branch.drawio') };
    setup({ files });
    await controller.open();
    const all = controller.scheduleRows().map((r) => r.id);
    expect(all).toHaveLength(5);

    // Hidden layer.
    const base = engine.activeLayerId();
    controller.addLayer();
    const two = engine.activeLayerId();
    controller.setScheduleScope({ kind: 'layer', layerId: two });
    expect(controller.scheduleRows()).toHaveLength(0); // empty but valid
    engine.setActiveLayer(base);
    engine.setLayerVisible(two, false);
    expect(controller.scheduleRows().map((r) => r.id)).toEqual(all);
    expect(controller.scheduleNote()).toBeUndefined();
    controller.exportSchedule('csv');
    expect(String(files.downloads.at(-1)!.data).trim().split('\r\n')).toHaveLength(6);

    // Removed layer.
    engine.setLayerVisible(two, true);
    controller.setScheduleScope({ kind: 'layer', layerId: two });
    expect(controller.scheduleNote()).toMatch(/^layer /);
    controller.removeLayer(two);
    expect(engine.listLayers().some((l) => l.id === two)).toBe(false);
    expect(controller.scheduleRows().map((r) => r.id)).toEqual(all);
    expect(controller.scheduleNote()).toBeUndefined();

    // Layer creation undone.
    controller.addLayer();
    const three = engine.activeLayerId();
    controller.setScheduleScope({ kind: 'layer', layerId: three });
    engine.undo();
    expect(engine.listLayers().some((l) => l.id === three)).toBe(false);
    expect(controller.scheduleRows().map((r) => r.id)).toEqual(all);
  });
});

describe('arrange fits the view', () => {
  const M = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell><mxCell id="b" vertex="1" parent="1"><mxGeometry x="0" y="100" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>`;
  const layout = (x: number) => ({ layout: async () => new Map([['a', { x: 0, y: 0 }], ['b', { x, y: 100 }]]) });
  const build = (x: number) => {
    engine = new MaxGraphEngine({ layoutEngine: layout(x) });
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    engine.load(M);
    return vi.spyOn(engine, 'zoomFit');
  };
  it('zooms to fit after arrange moved something', async () => {
    const fit = build(300);
    await controller.arrange('DOWN');
    expect(fit).toHaveBeenCalledTimes(1);
  });
  it('leaves the view alone when nothing moved', async () => {
    const fit = build(0);
    await controller.arrange('DOWN');
    expect(fit).not.toHaveBeenCalled();
  });
});

describe('design check baseline', () => {
  it('reads a file into cells without touching the open diagram, its name or its history', async () => {
    const files = fakeFiles();
    const { state } = setup({ files });
    await controller.open().catch(() => undefined);
    const before = { name: state().fileName, rev: state().revision, cells: engine.getCells().length };
    files.next = { name: 'old.drawio', text: fixture('network-branch.drawio') };
    const got = await controller.readBaseline();
    expect(got?.name).toBe('old.drawio');
    expect(got!.cells.filter((c) => c.kind === 'vertex').length).toBeGreaterThan(0);
    expect({ name: state().fileName, rev: state().revision, cells: engine.getCells().length }).toEqual(before);
  });
  it('says so, and returns null, for a file that is not a diagram', async () => {
    const files = fakeFiles();
    const { state } = setup({ files });
    files.next = { name: 'x.drawio', text: 'not xml at all' };
    expect(await controller.readBaseline()).toBeNull();
    expect(state().notice?.kind).toBe('error');
  });
  it('exports the review as a download named after the file', () => {
    const files = fakeFiles();
    setup({ files });
    controller.exportReview('md', '# x');
    expect(files.downloads.at(-1)).toMatchObject({ name: expect.stringMatching(/-design-check\.md$/) });
  });
});

describe('design check baseline limits', () => {
  it('says how many pages a multi-page file has, and reads only the first', async () => {
    const files = fakeFiles();
    setup({ files });
    files.next = { name: 'multi.drawio', text: fixture('multipage-compressed.drawio') };
    const got = await controller.readBaseline();
    expect(got?.pageNames.length).toBeGreaterThan(1);
    // The other pages are read on request, still without touching the open diagram.
    expect(got!.cellsOf(1).length).toBeGreaterThan(0);
  });
  it('refuses a file over the size limit before parsing it', async () => {
    const files = fakeFiles();
    const { state } = setup({ files });
    files.next = { name: 'big.drawio', text: 'x'.repeat(25 * 1024 * 1024 + 1) };
    expect(await controller.readBaseline()).toBeNull();
    expect(state().notice?.text).toMatch(/25 MB is the most Graph opens/);
  });
});

describe('design check card and documents', () => {
  it('closes when a document is opened, so it never describes one that is gone', async () => {
    const files = fakeFiles();
    const { state } = setup({ files });
    files.next = { name: 'a.drawio', text: fixture('network-branch.drawio') };
    controller.toggleReview(true);
    expect(state().reviewOpen).toBe(true);
    await controller.open();
    expect(state().reviewOpen).toBe(false);
  });
});
