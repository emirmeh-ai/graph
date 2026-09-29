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
    graph.moveCells([a], 20, 10); // what mouseUp does
    selection.reset();
    await flush();
    const full = workers[0].posts.at(-1)!;
    expect(full.tier).toBe('full');
    expect(full.seq).toBeGreaterThan(previewSeq);
    expect(full.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 20, y: 10 });
    workers[0].reply({ seq: previewSeq, routes: [{ edgeId: 'e', points: ROUTE }] }); // late, stale
    expect(engine.serialize()).not.toContain('as="points"');
  });
});
