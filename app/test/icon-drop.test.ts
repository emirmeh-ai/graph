import { afterEach, describe, expect, it } from 'vitest';
import type { Graph } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';
import { loadIcons } from '../src/icons';

let engine: MaxGraphEngine;
let controller: EditorController | undefined;
afterEach(() => {
  controller?.dispose();
  engine?.destroy();
});

/** A canvas whose box starts at (100, 50) in the viewport, 400x300, scrolled by (30, 20). */
function setup() {
  const container = document.body.appendChild(document.createElement('div'));
  container.getBoundingClientRect = () => ({ left: 100, top: 50, right: 500, bottom: 350, width: 400, height: 300, x: 100, y: 50 }) as DOMRect;
  engine = new MaxGraphEngine({ container, createAvoidWorker: () => undefined });
  const graph = (engine as unknown as { graph: Graph }).graph;
  // jsdom has no layout, so there is nothing to scroll: pin the scroll offsets.
  Object.defineProperty(container, 'scrollLeft', { value: 30, configurable: true });
  Object.defineProperty(container, 'scrollTop', { value: 20, configurable: true });
  return { container, graph };
}

describe('clientToGraph', () => {
  it('maps a viewport point to diagram coordinates through the canvas offset, scroll, scale and translate', () => {
    const { graph } = setup();
    graph.getView().scaleAndTranslate(2, 5, -10);
    // screen x = rect.left + (graph x + tx) * s - scrollLeft
    expect(engine.clientToGraph({ x: 100 + (40 + 5) * 2 - 30, y: 50 + (60 - 10) * 2 - 20 })).toEqual({ x: 40, y: 60 });
  });

  it('is null outside the canvas box', () => {
    setup();
    expect(engine.clientToGraph({ x: 99, y: 100 })).toBeNull();
    expect(engine.clientToGraph({ x: 200, y: 351 })).toBeNull();
    expect(engine.clientToGraph({ x: 100, y: 50 })).not.toBeNull();
  });

  it('is null without a canvas', () => {
    engine = new MaxGraphEngine();
    expect(engine.clientToGraph({ x: 0, y: 0 })).toBeNull();
  });
});

describe('dropping an icon', () => {
  it('centres the icon (snapped to the grid) on the drop point', async () => {
    setup();
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    const router = (await loadIcons()).icons.find((i) => i.id === 'router')!;
    // Drop at graph (240, 160): with scale 1 and no translate, client = rect + graph - scroll.
    await controller.dropIcon(router.id, { x: 100 + 240 - 30, y: 50 + 160 - 20 });
    const [id] = engine.selectionIds();
    const cell = engine.getCells().find((c) => c.id === id)!;
    expect(cell.attrs).toEqual({ role: 'router' });
    const geo = (engine as unknown as { graph: Graph }).graph.getDataModel().getCell(id)!.getGeometry()!;
    expect({ x: geo.x, y: geo.y, w: geo.width }).toEqual({ x: 210, y: 130, w: 60 });
  });

  it('does nothing when dropped outside the canvas or with an unknown id', async () => {
    setup();
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    await controller.dropIcon('router', { x: 10, y: 10 });
    await controller.dropIcon('no-such-icon', { x: 200, y: 200 });
    expect(engine.getCells()).toHaveLength(0);
  });
});
