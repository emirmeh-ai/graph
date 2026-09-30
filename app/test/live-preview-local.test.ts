import { afterEach, describe, expect, it } from 'vitest';
import type { Cell, Graph, SelectionHandler } from '@maxgraph/core';
import { LOCAL_PREVIEW_MIN_SHAPES, MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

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

/** A 20-wide grid of 80x40 shapes on a 160x120 pitch, each linked to its right neighbour by an avoid edge. */
function grid(n: number): string {
  const cells: string[] = [];
  for (let i = 0; i < n; i++) {
    cells.push(`<mxCell id="v${i}" vertex="1" parent="1"><mxGeometry x="${(i % 20) * 160}" y="${Math.floor(i / 20) * 120}" width="80" height="40" as="geometry"/></mxCell>`);
    if (i % 20 < 19 && i + 1 < n) cells.push(`<mxCell id="e${i}" style="libavoid=1;" edge="1" parent="1" source="v${i}" target="v${i + 1}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  }
  return `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
}

function setup(n: number) {
  const workers: FakeWorker[] = [];
  engine = new MaxGraphEngine({
    container: document.body.appendChild(document.createElement('div')),
    createAvoidWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!),
  });
  engine.load(grid(n));
  const graph = (engine as unknown as { graph: Graph }).graph;
  const selection = graph.getPlugin<SelectionHandler>('SelectionHandler')!;
  const beginDrag = (cells: Cell[]) => {
    selection.cells = cells;
    selection.cell = cells[0];
    for (const c of cells) selection.cellCount += selection.addStates(c, selection.allCells);
    selection.livePreviewActive = true;
    selection.livePreviewUsed = true;
  };
  return { workers, graph, selection, beginDrag, cell: (id: string) => graph.getDataModel().getCell(id)! };
}

describe('live preview on a large diagram', () => {
  it('sends only the neighbourhood of the dragged shape, marked local, with the shape shifted', async () => {
    const { workers, selection, beginDrag, cell } = setup(LOCAL_PREVIEW_MIN_SHAPES + 50);
    await flush();
    const w = workers[0];
    w.reply({ seq: 1 });
    beginDrag([cell('v45')]); // row 2, col 5
    selection.updateLivePreview(20, 10);
    const req = w.posts.at(-1)!;
    expect(req.tier).toBe('cheap');
    expect(req.scope).toBe('local');
    expect(req.shapes.find((s) => s.id === 'v45')).toMatchObject({ x: 5 * 160 + 20, y: 240 + 10 });
    const edgeIds = req.edges.map((e) => e.id);
    expect(edgeIds).toEqual(expect.arrayContaining(['e44', 'e45'])); // attached
    expect(edgeIds).not.toContain('e4'); // two rows up
    expect(edgeIds).not.toContain('e160'); // far below
    expect(edgeIds.length).toBeLessThan(15);
    expect(req.shapes.length).toBeLessThan(50); // of 200
    const ids = new Set(req.shapes.map((s) => s.id));
    for (const e of req.edges) expect(ids.has(e.from) && ids.has(e.to)).toBe(true);
  });

  it('does not re-send an unchanged frame, and the drop still routes the whole diagram at full quality', async () => {
    const { workers, selection, beginDrag, cell } = setup(LOCAL_PREVIEW_MIN_SHAPES + 50);
    await flush();
    const w = workers[0];
    w.reply({ seq: 1 });
    beginDrag([cell('v45')]);
    selection.updateLivePreview(20, 10);
    w.reply({ seq: w.posts.at(-1)!.seq });
    const posted = w.posts.length;
    selection.updateLivePreview(20, 10);
    expect(w.posts.length).toBe(posted);
    selection.reset();
    await flush();
    const last = w.posts.at(-1)!;
    expect(last.tier).toBe('full');
    expect(last.scope).toBeUndefined();
    expect(last.shapes).toHaveLength(LOCAL_PREVIEW_MIN_SHAPES + 50);
  });

  it('stays whole-graph below the threshold', async () => {
    const { workers, selection, beginDrag, cell } = setup(40);
    await flush();
    workers[0].reply({ seq: 1 });
    beginDrag([cell('v25')]);
    selection.updateLivePreview(20, 10);
    const req = workers[0].posts.at(-1)!;
    expect(req.scope).toBeUndefined();
    expect(req.shapes).toHaveLength(40);
  });

  it('lays out an edge that only routes around the dragged shape through its preview route, then back on cancel', async () => {
    const { workers, graph, selection, beginDrag, cell } = setup(40);
    await flush();
    const w = workers[0];
    w.reply({ seq: 1 });
    beginDrag([cell('v25')]);
    selection.updateLivePreview(20, 10);
    // e0 (v0 -> v1) is not attached to v25; the router moved it aside.
    w.reply({ seq: w.posts.at(-1)!.seq, routes: [{ edgeId: 'e0', points: [{ x: 40, y: 20 }, { x: 40, y: 70 }, { x: 200, y: 70 }, { x: 200, y: 20 }] }] });
    const pts = () => graph.getView().getState(cell('e0'))!.absolutePoints.map((p) => p && { x: p.x, y: p.y });
    expect(pts()).toEqual(expect.arrayContaining([{ x: 40, y: 70 }, { x: 200, y: 70 }]));
    selection.reset(); // Escape: no drop
    expect(pts()).not.toEqual(expect.arrayContaining([{ x: 40, y: 70 }]));
  });
});
