import { afterEach, describe, expect, it } from 'vitest';
import type { EdgeHandler, Graph, SelectionCellsHandler } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="g" style="group;" vertex="1" connectable="0" parent="1"><mxGeometry x="100" y="100" width="260" height="80" as="geometry"/></mxCell>
<mxCell id="c1" value="c1" vertex="1" parent="g"><mxGeometry x="10" y="20" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="c2" value="c2" vertex="1" parent="g"><mxGeometry x="170" y="20" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="o" value="o" vertex="1" parent="1"><mxGeometry x="100" y="300" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="p" value="p" vertex="1" parent="1"><mxGeometry x="300" y="300" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="outer" style="group;" vertex="1" connectable="0" parent="1"><mxGeometry x="500" y="100" width="300" height="200" as="geometry"/></mxCell>
<mxCell id="inner" style="group;" vertex="1" connectable="0" parent="outer"><mxGeometry x="20" y="20" width="200" height="100" as="geometry"/></mxCell>
<mxCell id="leaf" value="leaf" vertex="1" parent="inner"><mxGeometry x="20" y="30" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="libavoid=1;" edge="1" parent="1" source="o" target="p"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

function setup() {
  engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')), createAvoidWorker: () => undefined });
  engine.load(MODEL);
  const graph = (engine as unknown as { graph: Graph }).graph;
  /** A press and release on the cell's shape (its centre), as DOM events through maxGraph's own listeners, as a real click does. */
  const click = (id: string, mods: { shiftKey?: boolean; ctrlKey?: boolean } = {}) => {
    const state = graph.getView().getState(graph.getDataModel().getCell(id)!)!;
    const node = state.shape!.node;
    const at = { clientX: state.getCenterX(), clientY: state.getCenterY() };
    for (const type of ['pointerdown', 'pointerup']) node.dispatchEvent(new PointerEvent(type, { ...at, ...mods, button: 0, bubbles: true, pointerType: 'mouse' }));
  };
  return { graph, click, sel: () => engine.selectionIds().sort() };
}

describe('click selection (draw.io behaviour)', () => {
  it('a first click on a group member selects the group, a second click selects the member', () => {
    const { click, sel } = setup();
    click('c1');
    expect(sel()).toEqual(['g']);
    click('c1');
    expect(sel()).toEqual(['c1']);
    click('c2'); // a sibling of the selected member: select it directly
    expect(sel()).toEqual(['c2']);
  });

  it('nested groups: each click goes one level deeper, starting from the outermost group', () => {
    const { click, sel } = setup();
    click('leaf');
    expect(sel()).toEqual(['outer']);
    click('leaf');
    expect(sel()).toEqual(['inner']);
    click('leaf');
    expect(sel()).toEqual(['leaf']);
  });

  it('shift-click adds a shape to the selection and removes it again, like ctrl-click', () => {
    const { click, sel } = setup();
    click('o');
    click('p', { shiftKey: true });
    expect(sel()).toEqual(['o', 'p']);
    click('p', { shiftKey: true });
    expect(sel()).toEqual(['o']);
    click('p', { ctrlKey: true });
    expect(sel()).toEqual(['o', 'p']);
  });

  it('shift-click on a group member adds the whole group', () => {
    const { click, sel } = setup();
    click('o');
    click('c1', { shiftKey: true });
    expect(sel()).toEqual(['g', 'o']);
  });

  it('shift-click on a shape while an avoid edge is selected extends the selection and leaves the edge alone', () => {
    const { graph, click, sel } = setup();
    engine.select(['e']);
    const edge = graph.getDataModel().getCell('e')!;
    click('p', { shiftKey: true });
    expect(sel()).toEqual(['e', 'p']);
    expect(edge.getGeometry()!.points ?? []).toHaveLength(0);
    expect(String((edge.getStyle() as Record<string, unknown>).libavoid_pinned ?? '')).toBe('');
  });

  it('dragging a member of an unselected group moves the whole group; after a drill-down only the member moves', () => {
    const { graph, sel } = setup();
    const model = graph.getDataModel();
    const drag = (id: string, dx: number, dy: number) => {
      const state = graph.getView().getState(model.getCell(id)!)!;
      const node = state.shape!.node;
      const x = state.getCenterX();
      const y = state.getCenterY();
      const fire = (type: string, px: number, py: number) =>
        node.dispatchEvent(new PointerEvent(type, { clientX: px, clientY: py, button: 0, bubbles: true, pointerType: 'mouse' }));
      fire('pointerdown', x, y);
      for (let i = 1; i <= 4; i++) fire('pointermove', x + (dx * i) / 4, y + (dy * i) / 4);
      fire('pointerup', x + dx, y + dy);
    };
    const geo = (id: string) => {
      const g = model.getCell(id)!.getGeometry()!;
      return { x: g.x, y: g.y };
    };
    drag('c1', 100, 50);
    expect(sel()).toEqual(['g']);
    expect(geo('g')).toEqual({ x: 200, y: 150 });
    expect(geo('c1')).toEqual({ x: 10, y: 20 }); // relative to the group, unchanged
    engine.select(['c1']); // drilled down
    drag('c1', 20, 0);
    expect(geo('g')).toEqual({ x: 200, y: 150 });
    expect(geo('c1')).toEqual({ x: 30, y: 20 });
  });
});

describe('shift-click on a selected avoid edge', () => {
  it('adds a waypoint and keeps the edge selected; shift-click on the waypoint removes it, still selected', () => {
    const { graph, sel } = setup();
    engine.select(['e']);
    const edge = graph.getDataModel().getCell('e')!;
    const press = (x: number, y: number, node: Element) => {
      for (const type of ['pointerdown', 'pointerup'])
        node.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, shiftKey: true, button: 0, bubbles: true, pointerType: 'mouse' }));
    };
    const state = graph.getView().getState(edge)!;
    const [a, b] = [state.absolutePoints[0]!, state.absolutePoints[state.absolutePoints.length - 1]!];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    press(mid.x, mid.y, state.shape!.node);
    expect(edge.getGeometry()!.points ?? []).toHaveLength(1);
    expect(sel()).toEqual(['e']);
    // The waypoint's bend handle: press on it.
    const handler = graph.getPlugin<SelectionCellsHandler>('SelectionCellsHandler')!.getHandler(edge) as EdgeHandler;
    const pt = edge.getGeometry()!.points![0]!;
    press(pt.x, pt.y, handler.bends[1]!.node);
    expect(edge.getGeometry()!.points ?? []).toHaveLength(0);
    expect(sel()).toEqual(['e']);
  });
});
