import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cell, Graph, SelectionHandler } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="libavoid=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

class FakeWorker {
  posts: RouteRequest[] = [];
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
  postMessage(r: RouteRequest) {
    this.posts.push(r);
  }
  reply(res: Partial<RouteResponse> & { seq: number }) {
    this.onmessage?.({ data: { routes: [], degraded: false, ...res } } as MessageEvent<RouteResponse>);
  }
  terminate() {}
}
const flush = () => new Promise<void>((r) => queueMicrotask(r));

function setup() {
  const workers: FakeWorker[] = [];
  engine = new MaxGraphEngine({
    container: document.body.appendChild(document.createElement('div')),
    createAvoidWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!),
  });
  engine.load(MODEL);
  const graph = (engine as unknown as { graph: Graph }).graph;
  const selection = graph.getPlugin<SelectionHandler>('SelectionHandler')!;
  const a = graph.getDataModel().getCell('a')!;
  /** What maxGraph's start()/checkPreview() leave behind for a live-preview drag of `cells`. */
  const beginDrag = (cells: Cell[]) => {
    selection.cells = cells;
    selection.cell = cells[0];
    for (const c of cells) selection.cellCount += selection.addStates(c, selection.allCells);
    selection.livePreviewActive = true;
    selection.livePreviewUsed = true;
  };
  return { workers, graph, selection, a, beginDrag };
}
const ROUTE = [{ x: 40, y: 20 }, { x: 100, y: 90 }, { x: 240, y: 20 }];

describe('live preview routing', () => {
  it('enables maxGraph live preview', () => {
    expect(setup().selection.maxLivePreview).toBeGreaterThan(0);
  });

  it('a live-preview frame requests a cheap route with the dragged shape shifted, leaving the model alone', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    const w = workers[0];
    w.reply({ seq: 1 }); // the load-time full request; otherwise the router holds the cheap one
    const before = engine.serialize();
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    const req = w.posts.at(-1)!;
    expect(req.tier).toBe('cheap');
    expect(req.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 20, y: 10 });
    expect(req.shapes.find((s) => s.id === 'b')).toMatchObject({ x: 200, y: 0 });
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
  });

  it('feeds the preview route into edge layout during a frame without writing the model', async () => {
    const { workers, graph, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 }); // the load-time full request, so the cheap one is not held
    const before = engine.serialize();
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    const seen: { x: number; y: number }[][] = [];
    const view = graph.getView();
    const getEdgeStyle = view.getEdgeStyle.bind(view);
    view.getEdgeStyle = (edge, points, s, t) => {
      seen.push((points ?? []).map((p) => ({ x: p.x, y: p.y })));
      return getEdgeStyle(edge, points, s, t);
    };
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    expect(seen.some((pts) => pts.length === 1 && pts[0].x === 100 && pts[0].y === 90)).toBe(true);
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
    expect(workers[0].posts.filter((p) => p.tier === 'cheap')).toHaveLength(1); // the response handler did not re-request
  });

  it('reset clears the preview and follows with a full request for the model positions', async () => {
    const { workers, graph, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    selection.reset(); // Escape / cancel: model never changed
    await flush();
    const last = workers[0].posts.at(-1)!;
    expect(last.tier).toBe('full');
    expect(last.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 0, y: 0 });
    const seen: number[] = [];
    const view = graph.getView();
    const getEdgeStyle = view.getEdgeStyle.bind(view);
    view.getEdgeStyle = (edge, points, s, t) => (seen.push(points?.length ?? 0), getEdgeStyle(edge, points, s, t));
    view.invalidate(graph.getDataModel().getCell('e')!);
    view.validate();
    expect(seen.every((n) => n === 0)).toBe(true); // no preview points survive the reset
  });

  it('a drop routes at full quality and a late preview response is superseded', async () => {
    const { workers, graph, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    const previewSeq = workers[0].posts.at(-1)!.seq;
    selection.moveCells([a], 20, 10, false, null, new MouseEvent('mouseup')); // what mouseUp does
    selection.reset();
    await flush();
    const full = workers[0].posts.at(-1)!;
    expect(full.tier).toBe('full');
    expect(full.seq).toBeGreaterThan(previewSeq);
    expect(full.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 20, y: 10 });
    workers[0].reply({ seq: previewSeq, routes: [{ edgeId: 'e', points: ROUTE }] }); // late, stale
    expect(engine.serialize()).not.toContain('as="points"');
  });

  const probe = (graph: Graph) => {
    const seen: { x: number; y: number }[][] = [];
    const view = graph.getView();
    const getEdgeStyle = view.getEdgeStyle.bind(view);
    view.getEdgeStyle = (edge, points, s, t) => {
      seen.push((points ?? []).map((p) => ({ x: p.x, y: p.y })));
      return getEdgeStyle(edge, points, s, t);
    };
    const relayout = (id = 'e') => {
      seen.length = 0;
      view.invalidate(graph.getDataModel().getCell(id)!);
      view.validate();
      return seen.map((pts) => pts.length);
    };
    return { seen, relayout };
  };
  const priv = () => engine as unknown as { previewPoints: Map<string, unknown>; previewing: boolean; holdingPreview: boolean };

  it('keeps preview routes through the drop until the full response, then re-lays out from the model', async () => {
    const { workers, graph, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    selection.moveCells([a], 20, 10, false, null, new MouseEvent('mouseup'));
    selection.reset();
    const { relayout } = probe(graph);
    expect(relayout()).toContain(1); // still the preview route, not the stale model points
    await flush();
    const full = workers[0].posts.at(-1)!;
    expect(full.tier).toBe('full');
    workers[0].reply({ seq: full.seq, routes: [] }); // full response that writes nothing
    expect(priv().previewPoints.size).toBe(0);
    expect(priv().holdingPreview).toBe(false);
    expect(relayout().every((n) => n === 0)).toBe(true);
  });

  it('gives the held preview up after a timeout if the full response never comes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { workers, graph, selection, a, beginDrag } = setup();
      await flush();
      workers[0].reply({ seq: 1 });
      beginDrag([a]);
      selection.updateLivePreview(20, 10);
      workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
      selection.moveCells([a], 20, 10, false, null, new MouseEvent('mouseup'));
      selection.reset();
      expect(priv().holdingPreview).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(priv().holdingPreview).toBe(false);
      expect(priv().previewPoints.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('substitutes preview points only inside a live-preview frame', async () => {
    const { workers, graph, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    expect(priv().previewPoints.size).toBe(1);
    expect(probe(graph).relayout().every((n) => n === 0)).toBe(true); // an unrelated validate mid-drag uses model points
  });

  it('Escape drops the preview at once', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    selection.reset();
    expect(priv().previewPoints.size).toBe(0);
    expect(priv().holdingPreview).toBe(false);
  });

  it('does not preview a clone drag', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.cloning = true;
    selection.updateLivePreview(20, 10);
    expect(workers[0].posts).toHaveLength(1);
    expect(priv().previewing).toBe(false);
  });

  it('does no preview work when there are no avoid edges', async () => {
    const { workers, selection, a, beginDrag } = setup();
    engine.load(MODEL.replace('libavoid=1;', 'edgeStyle=orthogonalEdgeStyle;'));
    await flush();
    const n = workers[0]?.posts.length ?? 0;
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    expect(priv().previewing).toBe(false);
    expect(workers[0]?.posts.length ?? 0).toBe(n);
  });

  it('applies a full response that lands mid-drag to the model, not the preview', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    beginDrag([a]);
    selection.updateLivePreview(20, 10); // load-time full request still outstanding: this one is held
    workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: ROUTE }] });
    expect(engine.serialize()).toContain('as="points"');
    expect(priv().previewPoints.size).toBe(0);
  });

  it('a worker respawn mid-drag re-requests the shifted positions', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    const seq = workers[0].posts.at(-1)!.seq;
    workers[0].reply({ seq, error: true });
    workers[0].reply({ seq, error: true });
    expect(workers).toHaveLength(2);
    const req = workers[1].posts.at(-1)!;
    expect(req.tier).toBe('cheap');
    expect(req.shapes.find((sh) => sh.id === 'a')).toMatchObject({ x: 20, y: 10 });
  });

  it('load() mid-drag clears all preview state', async () => {
    const { workers, selection, a, beginDrag } = setup();
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([a]);
    selection.updateLivePreview(20, 10);
    workers[0].reply({ seq: workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    engine.load(MODEL);
    expect(priv().previewing).toBe(false);
    expect(priv().previewPoints.size).toBe(0);
    expect(priv().holdingPreview).toBe(false);
  });

  const dragAndDrop = async () => {
    const ctx = setup();
    await flush();
    ctx.workers[0].reply({ seq: 1 });
    ctx.beginDrag([ctx.a]);
    ctx.selection.updateLivePreview(20, 10);
    ctx.workers[0].reply({ seq: ctx.workers[0].posts.at(-1)!.seq, routes: [{ edgeId: 'e', points: ROUTE }] });
    return ctx;
  };

  it('a new drag starting during the hold clears the held routes', async () => {
    const { selection, a } = await dragAndDrop();
    selection.moveCells([a], 20, 10, false, null, new MouseEvent('mouseup'));
    selection.reset();
    expect(priv().holdingPreview).toBe(true);
    selection.start(a, 0, 0);
    expect(priv().holdingPreview).toBe(false);
    expect(priv().previewPoints.size).toBe(0);
  });

  it('a clone drop does not hold the preview', async () => {
    const { selection, a } = await dragAndDrop();
    selection.cloning = true;
    selection.moveCells([a], 20, 10, true, null, new MouseEvent('mouseup'));
    selection.reset();
    expect(priv().holdingPreview).toBe(false);
    expect(priv().previewPoints.size).toBe(0);
  });

  it('an unrelated model change mid-drag (undo, script) is not mistaken for a drop', async () => {
    const { selection, graph } = await dragAndDrop();
    graph.getDataModel().setStyle(graph.getDataModel().getCell('b')!, { fillColor: '#ff0000' });
    selection.reset();
    expect(priv().holdingPreview).toBe(false);
    expect(priv().previewPoints.size).toBe(0);
  });

  it('an edit during the hold ends it, so held routes do not override a pin or waypoint edit', async () => {
    const { selection, a, graph } = await dragAndDrop();
    selection.moveCells([a], 20, 10, false, null, new MouseEvent('mouseup'));
    selection.reset();
    expect(priv().holdingPreview).toBe(true);
    graph.getDataModel().setStyle(graph.getDataModel().getCell('b')!, { fillColor: '#ff0000' });
    expect(priv().holdingPreview).toBe(false);
    expect(priv().previewPoints.size).toBe(0);
  });

  describe('edges inside a dragged group, view scale 2', () => {
    const NESTED = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="g" vertex="1" parent="1"><mxGeometry x="100" y="100" width="200" height="100" as="geometry"/></mxCell>
<mxCell id="c" vertex="1" parent="g"><mxGeometry x="10" y="10" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="d" vertex="1" parent="g"><mxGeometry x="120" y="10" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="libavoid=1;" edge="1" parent="g" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;
    it('shifts the group once and lays out at the routed absolute position, in preview and after the drop', async () => {
      const { workers, graph, selection, beginDrag } = setup();
      engine.load(NESTED);
      graph.getView().setScale(2);
      await flush();
      workers[0].reply({ seq: workers[0].posts.at(-1)!.seq });
      const g = graph.getDataModel().getCell('g')!;
      beginDrag([g]);
      selection.updateLivePreview(40, 20); // screen px at scale 2 = model 20,10
      const req = workers[0].posts.at(-1)!;
      expect(req.shapes.find((sh) => sh.id === 'c')).toMatchObject({ x: 130, y: 120 }); // shifted once
      expect(req.shapes.find((sh) => sh.id === 'd')).toMatchObject({ x: 240, y: 120 });
      const route = [{ x: 150, y: 140 }, { x: 200, y: 200 }, { x: 260, y: 140 }];
      const { seen } = probe(graph);
      workers[0].reply({ seq: req.seq, routes: [{ edgeId: 'e', points: route }] });
      // during the frame the group's state origin is still (100,100)
      expect(seen.some((pts) => pts.length === 1 && pts[0].x === 100 && pts[0].y === 100)).toBe(true);
      selection.moveCells([g], 20, 10, false, null, new MouseEvent('mouseup'));
      selection.reset();
      seen.length = 0;
      graph.getView().invalidate(graph.getDataModel().getCell('e')!);
      graph.getView().validate();
      // after the drop the origin is (120,110): same absolute point, new relative one
      expect(seen.some((pts) => pts.length === 1 && pts[0].x === 80 && pts[0].y === 90)).toBe(true);
    });
  });
});
