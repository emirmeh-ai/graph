import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Loaded } from '../src/ui/App';
import { EditorController, createEditorStore } from '../src/state/editor';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let engine: MaxGraphEngine;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  engine?.destroy();
  document.body.innerHTML = '';
});

const XML = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>`;

async function setup() {
  const canvas = document.body.appendChild(document.createElement('main'));
  canvas.id = 'diagram-canvas';
  canvas.tabIndex = -1;
  engine = new MaxGraphEngine({ container: canvas });
  const controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
  engine.load(XML); // after the controller, which starts a fresh document
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  const session = { engine, controller } as never;
  const panels = { leftOpen: false, rightOpen: false, onToggleLeft: () => {}, onToggleRight: () => {} };
  await act(async () => void r.render(createElement(Loaded, { session, panels })));
  return { controller, canvas };
}

const press = async (target: EventTarget, init: KeyboardEventInit) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  await act(async () => void target.dispatchEvent(e));
  return e;
};

describe('new keyboard shortcuts', () => {
  it('? opens Help from the canvas, Escape closes it, and ? is ignored in a text field or while a dialog is open', async () => {
    const { canvas } = await setup();
    const input = document.body.appendChild(document.createElement('input'));
    await press(input, { key: '?', shiftKey: true });
    expect(document.querySelector('[role=dialog]')).toBeNull();
    await press(canvas, { key: '?', shiftKey: true });
    expect(document.querySelector('[role=dialog] h2')?.textContent).toBe('Help and shortcuts');
    await press(document.activeElement!, { key: '?', shiftKey: true });
    expect(document.querySelectorAll('[role=dialog]').length).toBe(1);
    await press(document.activeElement!, { key: 'Escape' });
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });

  it('an open modal dialog blocks diagram shortcuts even when focus sits on the body', async () => {
    const { canvas } = await setup();
    await press(canvas, { key: '?', shiftKey: true });
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    (document.activeElement as HTMLElement | null)?.blur();
    engine.select(['a']);
    await press(document.body, { key: 'Delete' });
    await press(document.body, { key: 'a', ctrlKey: true });
    expect(engine.getCells()).toHaveLength(2);
    expect(engine.selectionIds()).toEqual(['a']);
  });

  it('Ctrl+A selects all on the canvas but leaves a text field alone', async () => {
    const { canvas } = await setup();
    const input = document.body.appendChild(document.createElement('input'));
    const inField = await press(input, { key: 'a', ctrlKey: true });
    expect(inField.defaultPrevented).toBe(false);
    expect(engine.selectionIds()).toEqual([]);
    await press(canvas, { key: 'a', ctrlKey: true });
    expect(engine.selectionIds().sort()).toEqual(['a', 'b']);
  });

  it('Ctrl+D duplicates the selection, offset, and selects the copies', async () => {
    const { canvas } = await setup();
    engine.select(['a']);
    const e = await press(canvas, { key: 'd', ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    const ids = engine.selectionIds();
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe('a');
    expect(engine.getCells()).toHaveLength(3);
    const geo = (id: string) => (engine as unknown as { graph: { getDataModel(): { getCell(id: string): { getGeometry(): { x: number; y: number } } } } }).graph.getDataModel().getCell(id).getGeometry();
    expect(geo(ids[0]!).x).toBeGreaterThan(geo('a').x);
    expect(geo(ids[0]!).y).toBeGreaterThan(geo('a').y);
  });

  it('F fits the view on the canvas only, and not with a modifier', async () => {
    const { canvas } = await setup();
    let fits = 0;
    engine.zoomFit = () => void fits++;
    await press(document.body.appendChild(document.createElement('input')), { key: 'f' });
    await press(canvas, { key: 'f', ctrlKey: true });
    expect(fits).toBe(0);
    await press(canvas, { key: 'f' });
    expect(fits).toBe(1);
  });

  it('Escape returns an active tool to Select, and the tool letters still work', async () => {
    const { controller, canvas } = await setup();
    await press(canvas, { key: 'l' });
    expect(controller.store.getState().tool).toBe('line');
    await press(canvas, { key: 'Escape' });
    expect(controller.store.getState().tool).toBe('select');
    await press(canvas, { key: 'h' });
    expect(controller.store.getState().tool).toBe('hand');
    await press(canvas, { key: 'v' });
    expect(controller.store.getState().tool).toBe('select');
  });
});
