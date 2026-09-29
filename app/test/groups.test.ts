import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="100" y="100" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="300" y="200" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="c" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="600" y="100" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="a" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

const cells = () => normalize(engine.serialize());

/** Moves a cell the way a canvas drag drop does, through maxGraph's own moveCells. */
function moveCell(id: string, dx: number, dy: number) {
  const graph = (engine as unknown as { graph: { moveCells(c: unknown[], dx: number, dy: number): void; getDataModel(): { getCell(id: string): unknown } } }).graph;
  graph.moveCells([graph.getDataModel().getCell(id)], dx, dy);
}

describe('groupSelection / ungroupSelection', () => {
  it('a new group is visible: dashed border, translucent fill, label top-left, still a draw.io group', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    expect(cells().get(g)!.style).toMatchObject({ group: '', dashed: '1', strokeColor: '#64748b', fillColor: '#94a3b8', fillOpacity: '15', verticalAlign: 'top', align: 'left' });
  });

  it('a plain group loaded from a draw.io file keeps its own style', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL.replace('<mxCell id="e"', '<mxCell id="grp" style="group" vertex="1" connectable="0" parent="1"><mxGeometry x="0" y="0" width="50" height="50" as="geometry"/></mxCell><mxCell id="e"'));
    expect(cells().get('grp')!.style).toEqual({ group: '' });
  });

  it('wraps the selected vertices in a group vertex with padding, children relative to it', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    const c = cells();
    expect(c.get(g)!.vertex).toBe(true);
    expect(c.get(g)!.style).toHaveProperty('group');
    expect(c.get(g)!.parent).toBe('1');
    // union of a (100,100,80,40) and b (300,200,80,40), 10px padding
    expect(c.get(g)!.geometry).toEqual({ x: 90, y: 90, width: 300, height: 160 });
    expect(c.get('a')!.parent).toBe(g);
    expect(c.get('a')!.geometry).toMatchObject({ x: 10, y: 10 });
    expect(c.get('b')!.geometry).toMatchObject({ x: 210, y: 110 });
    expect(engine.selectionIds()).toEqual([g]);
  });

  it('returns null and changes nothing when no vertex is selected', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['e']);
    expect(engine.groupSelection()).toBeNull();
    expect(engine.canUndo()).toBe(false);
  });

  it('is one undo step and redoes', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    const before = engine.serialize();
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    const grouped = engine.serialize();
    engine.undo();
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
    engine.redo();
    expect(engine.serialize()).toBe(grouped);
    expect(cells().get(g)).toBeDefined();
  });

  it('keeps edges to grouped children and lists the children in getCells', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    const info = engine.getCells();
    expect(info.find((x) => x.id === 'e')).toMatchObject({ source: 'a', target: 'c' });
    expect(info.map((x) => x.id)).toEqual(expect.arrayContaining([g, 'a', 'b', 'c', 'e']));
  });

  it('an edge between two grouped children stays in its layer with its waypoints untouched', () => {
    engine = new MaxGraphEngine();
    const pinned = MODEL.replace('<mxGeometry relative="1" as="geometry"/>', '<mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="400" y="50"/></Array></mxGeometry>');
    engine.load(pinned.replace('target="c"', 'target="b"'));
    engine.select(['a', 'b']);
    engine.groupSelection();
    expect(cells().get('e')).toMatchObject({ parent: '1', points: [{ x: 400, y: 50 }] });
    engine.undo();
    expect(cells().get('e')).toMatchObject({ parent: '1', points: [{ x: 400, y: 50 }] });
  });

  it('survives serialize/load', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    engine.groupSelection();
    const xml = engine.serialize();
    engine.load(xml);
    expect(engine.serialize()).toBe(xml);
  });

  it('a loaded group (style "group") is still recognised when a child is selected for ungroup', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    engine.load(engine.serialize());
    engine.select(['a']);
    expect(engine.ungroupSelection()).toEqual(['a', 'b']);
    expect(cells().get(g)).toBeUndefined();
  });

  it('ungroup restores absolute positions and removes the group, in one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    engine.select([g]);
    expect(engine.ungroupSelection()).toEqual(['a', 'b']);
    const c = cells();
    expect(c.get(g)).toBeUndefined();
    expect(c.get('a')).toMatchObject({ parent: '1', geometry: { x: 100, y: 100 } });
    expect(c.get('b')).toMatchObject({ parent: '1', geometry: { x: 300, y: 200 } });
    expect(c.get('e')).toBeDefined();
    expect(engine.selectionIds().sort()).toEqual(['a', 'b']);
    engine.undo();
    expect(cells().get(g)).toBeDefined();
    expect(cells().get('a')!.parent).toBe(g);
    engine.redo();
    expect(cells().get(g)).toBeUndefined();
  });

  it('ungrouping a selected child ungroups its parent group; a non-group selection is a no-op', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['c']);
    expect(engine.ungroupSelection()).toEqual([]);
    expect(engine.canUndo()).toBe(false);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    engine.select(['a']);
    engine.ungroupSelection();
    expect(cells().get(g)).toBeUndefined();
  });

  it('nested groups: grouping a group with a shape, then ungrouping keeps absolute positions', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const inner = engine.groupSelection()!;
    engine.select([inner, 'c']);
    const outer = engine.groupSelection()!;
    expect(cells().get(inner)!.parent).toBe(outer);
    engine.select([outer]);
    engine.ungroupSelection();
    expect(cells().get(inner)).toMatchObject({ parent: '1', geometry: { x: 90, y: 90 } });
    expect(cells().get('a')).toMatchObject({ parent: inner, geometry: { x: 10, y: 10 } });
  });

  it('moving the group moves the children (relative geometry)', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    moveCell(g, 50, 20);
    const c = cells();
    expect(c.get(g)!.geometry).toMatchObject({ x: 140, y: 110 });
    expect(c.get('a')!.geometry).toMatchObject({ x: 10, y: 10 }); // unchanged relative to the group
  });
});

describe('routing with grouped children', () => {
  class FakeWorker {
    posts: RouteRequest[] = [];
    onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
    postMessage(r: RouteRequest) {
      this.posts.push(r);
    }
    reply(res: Partial<RouteResponse> & { seq: number }) {
      this.onmessage?.({ data: { routes: [], degraded: false, ...res } } as MessageEvent<RouteResponse>);
    }
  }
  const flush = () => new Promise<void>((r) => queueMicrotask(r));
  const AVOID = MODEL.replace('edgeStyle=orthogonalEdgeStyle;', 'libavoid=1;');

  it('sends absolute child positions, no container obstacle, and writes waypoints relative to the edge parent', async () => {
    const workers: FakeWorker[] = [];
    engine = new MaxGraphEngine({ createAvoidWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!) });
    engine.load(AVOID);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    await flush();
    const post = workers[0].posts.at(-1)!;
    expect(post.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 100, y: 100 }); // not the relative 10,10
    expect(post.shapes.find((s) => s.id === g)).toBeUndefined();
    workers[0].reply({ seq: post.seq, routes: [{ edgeId: 'e', points: [{ x: 140, y: 120 }, { x: 400, y: 120 }, { x: 640, y: 120 }] }] });
    expect(cells().get('e')!.points).toEqual([{ x: 400, y: 120 }]); // the edge lives in the layer: absolute == relative
  });

  it('re-routes with the new absolute positions after the group moves', async () => {
    const workers: FakeWorker[] = [];
    engine = new MaxGraphEngine({ createAvoidWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!) });
    engine.load(AVOID);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    await flush();
    moveCell(g, 50, 20);
    await flush();
    expect(workers[0].posts.at(-1)!.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 150, y: 120 });
  });
});

describe('routes written after load are derived data', () => {
  it('a route response is announced as a derived change, a user edit is not', async () => {
    const posts: RouteRequest[] = [];
    let onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
    const worker = {
      postMessage: (r: RouteRequest) => posts.push(r),
      set onmessage(f: typeof onmessage) {
        onmessage = f;
      },
    };
    engine = new MaxGraphEngine({ createAvoidWorker: () => worker as never });
    const events: unknown[] = [];
    engine.subscribe((e) => e.type === 'change' && events.push(e));
    engine.load(MODEL.replace('edgeStyle=orthogonalEdgeStyle;', 'libavoid=1;'));
    await new Promise<void>((r) => queueMicrotask(r));
    onmessage!({ data: { seq: posts.at(-1)!.seq, degraded: false, routes: [{ edgeId: 'e', points: [{ x: 140, y: 120 }, { x: 400, y: 120 }, { x: 640, y: 120 }] }] } } as MessageEvent<RouteResponse>);
    expect(events).toEqual([{ type: 'change', derived: true }]);
    engine.select(['a']);
    engine.updateAttributes([{ id: 'a', attrs: { role: 'router' } }]);
    expect(events.at(-1)).toEqual({ type: 'change' });
  });
});
