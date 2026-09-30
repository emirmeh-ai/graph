import { afterEach, describe, expect, it, vi } from 'vitest';
import { EdgeHandler, type Cell, type Graph } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { AvoidEdgeHandler } from '../src/engine/avoid/AvoidEdgeHandler';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const model = (style: string, pts = '') => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="300" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry">${pts}</mxGeometry></mxCell>
</root></mxGraphModel>`;

function setup(style: string, pts = '') {
  engine?.destroy();
  engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')), createAvoidWorker: () => undefined });
  engine.load(model(style, pts));
  const graph = (engine as unknown as { graph: Graph }).graph;
  const edge = graph.getDataModel().getCell('e')!;
  const state = graph.getView().getState(edge)!;
  return { graph, edge, state, handler: graph.createEdgeHandlerInstance(state) };
}
const style = (c: Cell) => c.getStyle() as Record<string, unknown>;

describe('AvoidEdgeHandler', () => {
  it('is only used for avoid edges', () => {
    expect(setup('libavoid=1;').handler).toBeInstanceOf(AvoidEdgeHandler);
    const plain = setup('edgeStyle=orthogonalEdgeStyle;').handler;
    expect(plain).toBeInstanceOf(EdgeHandler);
    expect(plain).not.toBeInstanceOf(AvoidEdgeHandler);
  });

  it('addPointAt writes the point and the pin as one undo step', () => {
    const { handler, edge, state } = setup('libavoid=1;');
    (handler as AvoidEdgeHandler).addPointAt(state, 150, 50);
    expect(edge.getGeometry()!.points).toHaveLength(1);
    expect(String(style(edge).libavoid_pinned)).toBe('1');
    engine.undo();
    expect(edge.getGeometry()!.points ?? []).toHaveLength(0);
    expect(style(edge).libavoid_pinned).toBeUndefined();
    expect(engine.canUndo()).toBe(false);
  });

  it('changePoints pins, also the clone of a ctrl-drag', () => {
    const { handler, edge } = setup('libavoid=1;');
    (handler as AvoidEdgeHandler).changePoints(edge, [{ x: 100, y: 60 } as never], false);
    expect(String(style(edge).libavoid_pinned)).toBe('1');
    engine.undo();
    expect(style(edge).libavoid_pinned).toBeUndefined();
    expect(engine.canUndo()).toBe(false);

    const { handler: h2, edge: e2, graph } = setup('libavoid=1;');
    // maxGraph's own cloneCell(edge) returns nothing for an edge without terminals (jsdom or not); stub it.
    graph.cloneCell = (c) => c.clone();
    const clone = (h2 as AvoidEdgeHandler).changePoints(e2, [{ x: 100, y: 60 } as never], true);
    expect(clone).not.toBe(e2);
    expect(String(style(clone).libavoid_pinned)).toBe('1');
    expect(style(e2).libavoid_pinned).toBeUndefined();
  });

  it('removePoint drops the waypoint and pins, in one undo step; a no-op does not pin', () => {
    const pts = '<Array as="points"><mxPoint x="100" y="60"/></Array>';
    const { handler, edge, state } = setup('libavoid=1;', pts);
    const h = handler as AvoidEdgeHandler;
    h.removePoint(state, 0); // terminal index: ignored
    expect(style(edge).libavoid_pinned).toBeUndefined();
    expect(engine.canUndo()).toBe(false);
    h.removePoint(state, 1);
    expect(edge.getGeometry()!.points).toHaveLength(0);
    expect(String(style(edge).libavoid_pinned)).toBe('1');
    engine.undo();
    expect(edge.getGeometry()!.points).toHaveLength(1);
    expect(style(edge).libavoid_pinned).toBeUndefined();
    expect(engine.canUndo()).toBe(false);
  });
  it('shift-click on the edge adds a waypoint, shift-click on a waypoint removes it', () => {
    const { handler, state } = setup('libavoid=1;', '<Array as="points"><mxPoint x="100" y="60"/></Array>');
    const h = handler as AvoidEdgeHandler;
    const add = vi.spyOn(h, 'addPoint').mockImplementation(() => {});
    const remove = vi.spyOn(h, 'removePoint').mockImplementation(() => {});
    const handle = vi.spyOn(h, 'getHandleForEvent');
    const me = (shiftKey: boolean, on: unknown = state) => ({ isConsumed: () => false, consume: vi.fn(), getEvent: () => ({ shiftKey }), getState: () => on }) as never;
    handle.mockReturnValue(null);
    const sup = vi.spyOn(EdgeHandler.prototype, 'mouseDown').mockImplementation(() => {});
    h.mouseDown({} as never, me(true, null)); // shift-press on the background or another cell: not a waypoint
    expect(add).not.toHaveBeenCalled();
    sup.mockRestore();
    h.mouseDown({} as never, me(true));
    expect(add).toHaveBeenCalledOnce();
    handle.mockReturnValue(1);
    h.mouseDown({} as never, me(true));
    expect(remove).toHaveBeenCalledWith(expect.anything(), 1);
    expect(add).toHaveBeenCalledOnce();
  });

  it('shift on a terminal or label handle falls through to the default behaviour', () => {
    const { handler } = setup('libavoid=1;', '<Array as="points"><mxPoint x="100" y="60"/></Array>');
    const h = handler as AvoidEdgeHandler;
    const remove = vi.spyOn(h, 'removePoint').mockImplementation(() => {});
    const sup = vi.spyOn(EdgeHandler.prototype, 'mouseDown').mockImplementation(() => {});
    const handle = vi.spyOn(h, 'getHandleForEvent');
    const me = { isConsumed: () => false, consume: vi.fn(), getEvent: () => ({ shiftKey: true }) } as never;
    const last = h.abspoints.length - 1;
    for (const idx of [0, last, -1000000000]) {
      handle.mockReturnValue(idx);
      h.mouseDown({} as never, me);
    }
    expect(remove).not.toHaveBeenCalled();
    expect(sup).toHaveBeenCalledTimes(3);
    handle.mockReturnValue(1);
    h.mouseDown({} as never, me);
    expect(remove).toHaveBeenCalledOnce();
    sup.mockRestore();
  });
});
