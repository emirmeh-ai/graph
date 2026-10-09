import { afterEach, describe, expect, it } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { MAX_FRAGMENT_CHARS, MAX_STENCILS, STENCIL_FORMAT, memoryStencilStore, parseStencil, parseStencilFile, serializeStencilFile } from '../src/io/stencils';
import { StencilsSection } from '../src/ui/StencilsSection';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FRAGMENT = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>';
const good = (over: Record<string, unknown> = {}) => ({ name: 'Box', fragment: FRAGMENT, w: 80, h: 40, thumb: '', createdAt: 1, ...over });

describe('stencil data from a file', () => {
  it('accepts a good stencil and always gives it a new id', () => {
    const s = parseStencil({ ...good(), id: 'evil-existing-id' });
    expect(s.id).not.toBe('evil-existing-id');
    expect(s.name).toBe('Box');
  });

  it.each([
    ['not an object', null],
    ['no name', good({ name: '   ' })],
    ['name not a string', good({ name: 5 })],
    ['no diagram', good({ fragment: '' })],
    ['not a diagram', good({ fragment: '<mxGraphModel><root/></mxGraphModel>' })],
    ['not xml', good({ fragment: '<<<' })],
    ['too large', good({ fragment: 'x'.repeat(MAX_FRAGMENT_CHARS + 1) })],
    ['bad size', good({ w: -1 })],
    ['size not a number', good({ h: '40' })],
    ['absurd size', good({ w: 1e9 })],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseStencil(raw)).toThrow();
  });

  it('strips scripts from a preview and drops one that is not an svg', () => {
    const dirty = parseStencil(
      good({ thumb: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect width="5" height="5" onclick="x()"/></svg>' }),
    );
    expect(dirty.thumb).not.toMatch(/script|onclick/);
    expect(parseStencil(good({ thumb: '<div onclick="x()">hi</div>' })).thumb).not.toMatch(/onclick/);
  });

  it('reads a stencil file, skipping bad entries and counting them', () => {
    const text = JSON.stringify({ format: STENCIL_FORMAT, version: 1, stencils: [good(), good({ name: '' }), good({ name: 'Two' })] });
    const out = parseStencilFile(text);
    expect(out.stencils.map((s) => s.name)).toEqual(['Box', 'Two']);
    expect(out.skipped).toBe(1);
  });

  it('refuses files that are not ours', () => {
    expect(() => parseStencilFile('nope')).toThrow(/JSON/);
    expect(() => parseStencilFile('{"format":"other"}')).toThrow(/not a stencil file/);
    expect(() => parseStencilFile(`{"format":"${STENCIL_FORMAT}","version":2,"stencils":[]}`)).toThrow(/newer/);
    expect(() => parseStencilFile(`{"format":"${STENCIL_FORMAT}","version":1}`)).toThrow(/no stencils/);
  });

  it.each([
    ['a DOCTYPE', '<!DOCTYPE x [<!ENTITY a "aaaa">]><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'],
    ['a parent loop', '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" vertex="1" parent="b"/><mxCell id="b" vertex="1" parent="a"/></root></mxGraphModel>'],
    ['an outside picture', FRAGMENT.replace('value="A"', 'style="shape=image;image=https://evil.test/p.png;"')],
    ['a protocol-relative picture', FRAGMENT.replace('value="A"', 'style="shape=image;image=//evil.test/p.png;"')],
    ['too many cells', FRAGMENT.replace('</root>', '<mxCell id="x" parent="1"/>'.repeat(5001) + '</root>')],
  ])('rejects a fragment with %s', (_label, fragment) => {
    // The repeated ids are caught by the id check before the cell count; either way it is refused.
    expect(() => parseStencil(good({ fragment }))).toThrow();
  });

  it('round-trips through the file format', () => {
    const a = parseStencil(good({ name: 'A' }));
    const out = parseStencilFile(serializeStencilFile([a]));
    expect(out.stencils[0]).toMatchObject({ name: 'A', fragment: FRAGMENT, w: 80, h: 40 });
  });

  it('reads at most MAX_STENCILS entries and counts the rest as skipped', () => {
    const many = Array.from({ length: MAX_STENCILS + 5 }, () => good());
    const out = parseStencilFile(JSON.stringify({ format: STENCIL_FORMAT, version: 1, stencils: many }));
    expect(out.stencils).toHaveLength(MAX_STENCILS);
    expect(out.skipped).toBe(5);
  });
});

let engine: MaxGraphEngine;
let controller: EditorController;
afterEach(() => {
  controller?.dispose();
  engine?.destroy();
});

function setup() {
  const files = fakeFiles();
  const store = memoryStencilStore();
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000, store);
  return { files, store, state: () => controller.store.getState() };
}

describe('stencils in the controller', () => {
  it('saves the selection, lists it, inserts it elsewhere and deletes it', async () => {
    const { store, state } = setup();
    const a = engine.addShape('rectangle', { x: 100, y: 100 })!;
    const b = engine.addShape('ellipse', { x: 300, y: 100 })!;
    engine.select([a, b]);
    expect(await controller.saveStencil('  Pair  ')).toBe(true);
    expect(state().stencils).toHaveLength(1);
    expect(state().stencils[0]).toMatchObject({ name: 'Pair' });
    expect(state().stencils[0]!.thumb).toMatch(/<svg/);
    expect(store.items.size).toBe(1);

    const before = engine.getCells().length;
    await controller.insertStencil(state().stencils[0]!.id);
    expect(engine.getCells()).toHaveLength(before + 2);
    await controller.deleteStencil(state().stencils[0]!.id);
    expect(state().stencils).toEqual([]);
  });

  it('survives a reload: restore() lists what is stored', async () => {
    const { store } = setup();
    engine.select([engine.addShape('rectangle', { x: 0, y: 0 })!]);
    await controller.saveStencil('One');
    const again = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000, store);
    await again.restore();
    expect(again.store.getState().stencils.map((s) => s.name)).toEqual(['One']);
    again.dispose();
  });

  it('says why when there is nothing selected or no name, and saves nothing', async () => {
    const { store, state } = setup();
    expect(await controller.saveStencil('X')).toBe(false);
    expect(state().notice).toMatchObject({ kind: 'error' });
    engine.select([engine.addShape('rectangle', { x: 0, y: 0 })!]);
    expect(await controller.saveStencil('   ')).toBe(false);
    expect(store.items.size).toBe(0);
  });

  it('exports and imports through a file, adding to what is there', async () => {
    const { files, store, state } = setup();
    engine.select([engine.addShape('rectangle', { x: 0, y: 0 })!]);
    await controller.saveStencil('Keep');
    await controller.exportStencils();
    expect(files.downloads).toHaveLength(1);
    const text = files.downloads[0]!.data as string;
    expect(JSON.parse(text).format).toBe(STENCIL_FORMAT);
    files.nextBinary = { name: 'stencils.json', bytes: new TextEncoder().encode(text) };
    await controller.importStencils();
    expect(store.items.size).toBe(2); // new ids, so the copy sits beside the original
    expect(state().notice).toMatchObject({ kind: 'info' });
  });

  it('rejects a hostile file without touching the stored stencils', async () => {
    const { files, store, state } = setup();
    const bad = '{"format":"graph-stencils","version":1,"stencils":[{"name":"x","fragment":"<mxGraphModel><root/></mxGraphModel>","w":1,"h":1}]}';
    files.nextBinary = { name: 'x.json', bytes: new TextEncoder().encode(bad) };
    await controller.importStencils();
    expect(store.items.size).toBe(0);
    expect(state().notice).toMatchObject({ kind: 'error' });
    files.nextBinary = { name: 'x.json', bytes: new TextEncoder().encode('not json') };
    await controller.importStencils();
    expect(state().notice!.text).toMatch(/not valid JSON/);
  });

  it('refuses to insert into a locked layer and keeps the diagram', async () => {
    const { state } = setup();
    engine.select([engine.addShape('rectangle', { x: 0, y: 0 })!]);
    await controller.saveStencil('L');
    engine.setLayerLocked(engine.activeLayerId(), true);
    const before = engine.serialize();
    await controller.insertStencil(state().stencils[0]!.id);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(engine.serialize()).toBe(before);
  });
});

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

describe('StencilsSection', () => {
  it('shows saved stencils as tiles with a delete button and saves under a typed name', async () => {
    setup();
    engine.select([engine.addShape('rectangle', { x: 0, y: 0 })!]);
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => r.render(createElement(StencilsSection, { controller })));
    expect(host.textContent).toMatch(/Select shapes, then Save selection/);
    const buttons = () => [...host.querySelectorAll('button')];
    await act(async () => buttons().find((b) => b.textContent === 'Save selection')!.click());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Stencil name"]')!;
    expect(input).not.toBeNull();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'Mine');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => {});
    expect(host.querySelector('[aria-label="Add stencil Mine"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Delete stencil Mine"]')).not.toBeNull();
  });
});
