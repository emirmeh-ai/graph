import { afterEach, describe, expect, it } from 'vitest';
import type { Graph, SelectionHandler } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

function setup() {
  engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
  engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>`);
  const graph = (engine as unknown as { graph: Graph }).graph;
  const selection = graph.getPlugin<SelectionHandler>('SelectionHandler')!;
  const a = graph.getDataModel().getCell('a')!;
  return { selection, a };
}

describe('Escape during a drag', () => {
  it('cancels the drag: handler state reset, model untouched, no undo entry', () => {
    const { selection, a } = setup();
    const before = engine.serialize();
    // What SelectionHandler.start() leaves behind (our wrapper sets `dragging`).
    (engine as unknown as { dragging: boolean }).dragging = true;
    selection.cells = [a];
    selection.cell = a;
    selection.first = { x: 0, y: 0 } as never;
    key('Escape');
    expect(selection.cells).toBeNull();
    expect((engine as unknown as { dragging: boolean }).dragging).toBe(false);
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
  });

  it('does nothing when no drag is in progress, and other keys do not cancel', () => {
    const { selection, a } = setup();
    selection.cells = [a];
    key('Escape');
    expect(selection.cells).not.toBeNull();
    (engine as unknown as { dragging: boolean }).dragging = true;
    key('a');
    expect(selection.cells).not.toBeNull();
  });

  it('stops listening after destroy', () => {
    const { selection, a } = setup();
    engine.destroy();
    (engine as unknown as { dragging: boolean }).dragging = true;
    selection.cells = [a];
    key('Escape');
    expect(selection.cells).not.toBeNull();
  });
});
