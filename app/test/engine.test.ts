import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { EngineEvent } from '../src/engine/DiagramEngine';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';
import { newDocument, saveDocument } from '../src/io/document';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const cells = (e: MaxGraphEngine) => normalize(e.serialize());

const TWO_SHAPES_AND_EDGE = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;rounded=0;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

describe('MaxGraphEngine (headless)', () => {
  it('adds each shape kind with its size and a draw.io style', () => {
    engine = new MaxGraphEngine();
    const rect = engine.addShape('rectangle', { x: 13, y: 27 })!;
    const ell = engine.addShape('ellipse', { x: 300, y: 300 })!;
    const c = cells(engine);
    expect(c.get(rect)!.geometry).toEqual({ x: 10, y: 30, width: 120, height: 60 }); // snapped to the 10px grid
    expect(c.get(ell)!.style).toMatchObject({ shape: 'ellipse', perimeter: 'ellipsePerimeter' });
    expect(c.get(rect)!.vertex).toBe(true);
  });

  it('adds the extra shape kinds with draw.io styles and round-trips them', () => {
    engine = new MaxGraphEngine();
    const kinds = ['triangle', 'hexagon', 'cylinder', 'note', 'text'] as const;
    const ids = kinds.map((k, i) => engine.addShape(k, { x: i * 200, y: 0 })!);
    const before = cells(engine);
    expect(before.get(ids[0])!.style).toMatchObject({ shape: 'triangle', perimeter: 'trianglePerimeter' });
    expect(before.get(ids[1])!.style).toMatchObject({ shape: 'hexagon', perimeter: 'hexagonPerimeter' });
    expect(before.get(ids[2])!.style).toMatchObject({ shape: 'cylinder' });
    expect(before.get(ids[3])!.style).toMatchObject({ shape: 'note' });
    expect(before.get(ids[4])!.style).toMatchObject({ strokeColor: 'none', fillColor: 'none' });
    expect(engine.serialize()).not.toMatch(/=(true|false)/);
    const xml = engine.serialize();
    engine.destroy();
    engine = new MaxGraphEngine();
    engine.load(xml);
    const after = cells(engine);
    for (const id of ids) expect(after.get(id)!.style).toEqual(before.get(id)!.style);
  });

  it('writes style flags as 1/0, not true/false', () => {
    engine = new MaxGraphEngine();
    const id = engine.addShape('rounded', { x: 0, y: 0 })!;
    expect(cells(engine).get(id)!.style).toMatchObject({ rounded: '1', html: '1' });
    expect(engine.serialize()).not.toMatch(/=(true|false)/);
  });

  it('selects the new shape and deletes it, with undo and redo', () => {
    engine = new MaxGraphEngine();
    const id = engine.addShape('diamond', { x: 0, y: 0 })!;
    expect(engine.selectionIds()).toEqual([id]);
    expect(engine.deleteSelection()).toBe(1);
    expect(cells(engine).has(id)).toBe(false);
    expect(engine.canUndo()).toBe(true);
    engine.undo();
    expect(cells(engine).has(id)).toBe(true);
    expect(engine.canRedo()).toBe(true);
    engine.redo();
    expect(cells(engine).has(id)).toBe(false);
  });

  it('deleting a shape also deletes the edges attached to it, and undo brings both back', () => {
    engine = new MaxGraphEngine();
    engine.load(TWO_SHAPES_AND_EDGE);
    expect(cells(engine).has('e')).toBe(true);
    // Select `a` through the model by re-adding as a selection: use the graph via addShape's selection path.
    engine.select(['a']);
    engine.deleteSelection();
    const after = cells(engine);
    expect(after.has('a')).toBe(false);
    expect(after.has('e')).toBe(false);
    expect(after.has('b')).toBe(true);
    engine.undo();
    const back = cells(engine);
    expect(back.get('e')).toMatchObject({ source: 'a', target: 'b' });
  });

  it('load() clears history and does not report a change', () => {
    engine = new MaxGraphEngine();
    engine.addShape('rectangle', { x: 0, y: 0 });
    const events: EngineEvent[] = [];
    engine.subscribe((e) => events.push(e));
    engine.load(TWO_SHAPES_AND_EDGE);
    expect(engine.canUndo()).toBe(false);
    expect(events.some((e) => e.type === 'change')).toBe(false);
    expect(events).toContainEqual({ type: 'history', canUndo: false, canRedo: false });
  });

  it('reports a change for edits and history state for undo', () => {
    engine = new MaxGraphEngine();
    const events: EngineEvent[] = [];
    engine.subscribe((e) => events.push(e));
    engine.addShape('rectangle', { x: 0, y: 0 });
    expect(events.some((e) => e.type === 'change')).toBe(true);
    expect(events).toContainEqual({ type: 'history', canUndo: true, canRedo: false });
  });

  it('changing the edge preset restyles the selected edge, undoably, and keeps its other style', () => {
    engine = new MaxGraphEngine();
    engine.load(TWO_SHAPES_AND_EDGE.replace('rounded=0;', 'rounded=0;strokeColor=#ff0000;'));
    engine.select(['e']);
    engine.setEdgePreset('straight');
    const style = cells(engine).get('e')!.style;
    expect(style.edgeStyle).toBeUndefined();
    expect(style.strokeColor).toBe('#ff0000');
    engine.undo();
    expect(cells(engine).get('e')!.style.edgeStyle).toBe('orthogonalEdgeStyle');
  });

  it('does not change the saved file when only the theme changes', () => {
    engine = new MaxGraphEngine();
    const doc = newDocument(engine);
    engine.addShape('rectangle', { x: 0, y: 0 });
    const light = saveDocument(engine, doc);
    engine.setTheme('dark');
    expect(saveDocument(engine, doc)).toBe(light);
  });

  it('unsubscribe stops events', () => {
    engine = new MaxGraphEngine();
    let n = 0;
    const off = engine.subscribe(() => n++);
    off();
    engine.addShape('rectangle', { x: 0, y: 0 });
    expect(n).toBe(0);
  });

  describe('avoid preset', () => {
    class FakeWorker {
      posts: RouteRequest[] = [];
      terminated = false;
      onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
      postMessage(r: RouteRequest) {
        this.posts.push(r);
      }
      reply(res: Partial<RouteResponse> & { seq: number }) {
        this.onmessage?.({ data: { routes: [], degraded: false, ...res } } as MessageEvent<RouteResponse>);
      }
      terminate() {
        this.terminated = true;
      }
    }
    const setup = () => {
      const workers: FakeWorker[] = [];
      engine = new MaxGraphEngine({ createAvoidWorker: () => (workers.push(new FakeWorker()), workers.at(-1)!) });
      return workers;
    };
    const flush = () => new Promise<void>((r) => queueMicrotask(r));
    const AVOID = TWO_SHAPES_AND_EDGE.replace('edgeStyle=orthogonalEdgeStyle;rounded=0;', 'libavoid=1;');

    it('setEdgePreset(avoid) marks the edge, and switching back clears the marker and waypoints', async () => {
      const workers = setup();
      engine.load(TWO_SHAPES_AND_EDGE);
      engine.select(['e']);
      engine.setEdgePreset('avoid');
      expect(cells(engine).get('e')!.style).toMatchObject({ libavoid: '1' });
      expect(cells(engine).get('e')!.style.edgeStyle).toBeUndefined();
      await flush();
      workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 100, y: 20 }, { x: 240, y: 20 }] }] });
      expect(engine.serialize()).toContain('as="points"');
      engine.setEdgePreset('orthogonal');
      expect(cells(engine).get('e')!.style.libavoid).toBeUndefined();
      expect(engine.serialize()).not.toContain('as="points"');
    });

    it('undoing a switch to avoid leaves no stale route waypoints', async () => {
      const workers = setup();
      engine.load(TWO_SHAPES_AND_EDGE);
      engine.select(['e']);
      engine.setEdgePreset('avoid');
      await flush();
      workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }, { x: 240, y: 90 }] }] });
      expect(engine.serialize()).toContain('as="points"');
      engine.undo();
      expect(cells(engine).get('e')!.style.edgeStyle).toBe('orthogonalEdgeStyle');
      expect(engine.serialize()).not.toContain('as="points"');
    });

    it('redo of a switch to avoid re-requests routing', async () => {
      const workers = setup();
      engine.load(TWO_SHAPES_AND_EDGE);
      engine.select(['e']);
      engine.setEdgePreset('avoid');
      await flush();
      expect(workers[0].posts).toHaveLength(1);
      workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }, { x: 240, y: 90 }] }] });
      engine.undo();
      await flush();
      engine.redo();
      await flush();
      expect(workers[0].posts).toHaveLength(2);
    });

    it('keeps user waypoints on ordinary edges', async () => {
      setup();
      engine.load(TWO_SHAPES_AND_EDGE.replace('<mxGeometry relative="1" as="geometry"/>', '<mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="100" y="50"/></Array></mxGeometry>'));
      engine.addShape('rectangle', { x: 0, y: 200 });
      expect(engine.serialize()).toContain('as="points"');
    });

    it('stops respawning after repeated failures until an avoid preset is chosen again', async () => {
      const workers = setup();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      engine.load(AVOID);
      await flush();
      // each fatal cycle needs two error replies; the fresh worker's request has seq 1 again
      for (let i = 0; i < 5; i++) {
        const w = workers.at(-1)!;
        if (w.posts.length === 0) break;
        w.reply({ seq: 1, error: true });
        w.reply({ seq: 1, error: true });
      }
      expect(workers).toHaveLength(4); // original + 3 respawns, then gave up
      engine.addShape('rectangle', { x: 0, y: 300 });
      await flush();
      expect(workers).toHaveLength(4); // sticky: no new worker on ordinary edits
      engine.select(['e']);
      engine.setEdgePreset('avoid');
      await flush();
      expect(workers).toHaveLength(5);
      warn.mockRestore();
    });

    it('never constructs a worker without avoid edges, and survives having no Worker at all', async () => {
      const workers = setup();
      engine.load(TWO_SHAPES_AND_EDGE);
      engine.addShape('rectangle', { x: 0, y: 100 });
      await flush();
      expect(workers).toHaveLength(0);
      const plain = new MaxGraphEngine(); // default factory: no Worker in jsdom
      plain.load(AVOID);
      await flush();
      plain.destroy();
    });

    it('sends one snapshot per transaction, shapes as obstacles and only avoid edges as connectors', async () => {
      const workers = setup();
      engine.load(AVOID);
      await flush();
      expect(workers).toHaveLength(1);
      expect(workers[0].posts).toHaveLength(1);
      const req = workers[0].posts[0];
      expect(req.tier).toBe('full');
      expect(req.shapes.map((s) => s.id).sort()).toEqual(['a', 'b']);
      expect(req.shapes.find((s) => s.id === 'b')).toMatchObject({ x: 200, y: 0, w: 80, h: 40 });
      expect(req.edges).toEqual([{ id: 'e', from: 'a', to: 'b' }]);
      engine.addShape('rectangle', { x: 0, y: 200 });
      engine.addShape('rectangle', { x: 0, y: 300 });
      await flush();
      expect(workers[0].posts).toHaveLength(2); // two adds in one tick coalesce
      expect(workers[0].posts[1].shapes).toHaveLength(4);
    });

    it('uses absolute geometry for nested shapes and skips containers as obstacles', async () => {
      const workers = setup();
      engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="g" vertex="1" parent="1"><mxGeometry x="100" y="100" width="300" height="200" as="geometry"/></mxCell>
<mxCell id="a" vertex="1" parent="g"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="500" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="libavoid=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
      await flush();
      const req = workers[0].posts[0];
      expect(req.shapes.map((s) => s.id).sort()).toEqual(['a', 'b']);
      expect(req.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 110, y: 110 });
    });

    it('applies routes without their terminal points, outside undo history, and without re-requesting', async () => {
      const workers = setup();
      engine.load(AVOID);
      await flush();
      let changes = 0;
      engine.subscribe((e) => e.type === 'change' && changes++);
      workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }, { x: 240, y: 90 }] }] });
      expect(changes).toBe(1);
      expect(engine.serialize()).toMatch(/<mxPoint x="120" y="20"\/>\s*<mxPoint x="120" y="90"\/>/);
      expect(engine.serialize().match(/<mxPoint x=/g)).toHaveLength(2);
      expect(engine.canUndo()).toBe(false);
      await flush();
      expect(workers[0].posts).toHaveLength(1);
    });

    it('ignores routes for edges that are no longer avoid-preset, and error responses', async () => {
      const workers = setup();
      engine.load(AVOID);
      await flush();
      engine.select(['e']);
      engine.setEdgePreset('straight');
      await flush(); // no avoid edges left: nothing further is sent
      workers[0].posts.length = 0;
      workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 120, y: 20 }, { x: 240, y: 20 }] }] });
      expect(engine.serialize()).not.toContain('as="points"');
    });

    it('on a fatal worker error terminates it, spawns a fresh one and re-requests the current snapshot', async () => {
      const workers = setup();
      engine.load(AVOID);
      await flush();
      workers[0].reply({ seq: 1, error: true });
      expect(workers).toHaveLength(1);
      workers[0].reply({ seq: 1, error: true });
      expect(workers[0].terminated).toBe(true);
      expect(workers).toHaveLength(2);
      expect(workers[1].posts).toHaveLength(1);
      expect(workers[1].posts[0].edges).toHaveLength(1);
    });

    describe('pinned edges', () => {
      const PINNED = AVOID.replace('libavoid=1;', 'libavoid=1;libavoid_pinned=1;');
      const WITH_PIN = (extra = '') =>
        AVOID.replace('</root>', `<mxCell id="p" style="libavoid=1;libavoid_pinned=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry">${extra}</mxGeometry></mxCell></root>`);

      it('does not send pinned edges to the router; shapes are still sent', async () => {
        const workers = setup();
        engine.load(WITH_PIN());
        await flush();
        const req = workers[0].posts[0];
        expect(req.edges).toEqual([{ id: 'e', from: 'a', to: 'b' }]);
        expect(req.shapes.map((s) => s.id).sort()).toEqual(['a', 'b']);
      });

      it('sends no request at all when the only avoid edge is pinned', async () => {
        const workers = setup();
        engine.load(PINNED);
        await flush();
        expect(workers).toHaveLength(0);
      });

      it('ignores a route response for a pinned edge', async () => {
        const workers = setup();
        engine.load(WITH_PIN('<Array as="points"><mxPoint x="77" y="88"/></Array>'));
        await flush();
        const route = (id: string) => ({ edgeId: id, points: [{ x: 40, y: 20 }, { x: 120, y: 90 }, { x: 240, y: 20 }] });
        workers[0].reply({ seq: 1, routes: [route('p'), route('e')] });
        const xml = engine.serialize();
        expect(xml).toContain('x="77" y="88"');
        expect(xml.match(/<mxPoint x=/g)).toHaveLength(2); // p's own point + e's route
      });

      it('choosing another preset removes both the avoid and the pin marker', () => {
        setup();
        engine.load(PINNED);
        engine.select(['e']);
        engine.setEdgePreset('orthogonal');
        const style = cells(engine).get('e')!.style;
        expect(style.libavoid).toBeUndefined();
        expect(style.libavoid_pinned).toBeUndefined();
      });

      it('keeps the pin marker through serialize and reload', () => {
        setup();
        engine.load(PINNED);
        const xml = engine.serialize();
        engine.load(xml);
        expect(cells(engine).get('e')!.style).toMatchObject({ libavoid: '1', libavoid_pinned: '1' });
      });

      const PINNED_PTS_OUTER = PINNED.replace('<mxGeometry relative="1" as="geometry"/>', '<mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="77" y="88"/></Array></mxGeometry>');

      it('choosing the avoid preset again on a pinned edge un-pins it (the pin key is preset-owned) but keeps its points until routed', async () => {
        setup();
        engine.load(PINNED_PTS_OUTER);
        engine.select(['e']);
        engine.setEdgePreset('avoid');
        expect(cells(engine).get('e')!.style).toMatchObject({ libavoid: '1' });
        expect(cells(engine).get('e')!.style.libavoid_pinned).toBeUndefined();
        expect(engine.serialize()).toContain('x="77" y="88"');
      });

      it('hasPinnedSelection ignores a pin marker on an edge that is not avoid-routed', () => {
        setup();
        engine.load(AVOID.replace('libavoid=1;', 'libavoid_pinned=1;'));
        engine.select(['e']);
        expect(engine.hasPinnedSelection()).toBe(false);
        expect(engine.unpinSelection()).toBe(0);
      });

      describe('unpinSelection', () => {
        const PTS = '<Array as="points"><mxPoint x="77" y="88"/></Array>';
        const PINNED_PTS = PINNED.replace('<mxGeometry relative="1" as="geometry"/>', `<mxGeometry relative="1" as="geometry">${PTS}</mxGeometry>`);

        it('removes the pin and the waypoints, as one undo step, and asks the router again', async () => {
          const workers = setup();
          engine.load(PINNED_PTS);
          await flush();
          expect(workers).toHaveLength(0);
          engine.select(['e']);
          expect(engine.hasPinnedSelection()).toBe(true);
          expect(engine.unpinSelection()).toBe(1);
          expect(engine.hasPinnedSelection()).toBe(false);
          expect(cells(engine).get('e')!.style.libavoid_pinned).toBeUndefined();
          expect(cells(engine).get('e')!.style.libavoid).toBe('1');
          expect(engine.serialize()).not.toContain('as="points"');
          await flush();
          expect(workers[0].posts).toHaveLength(1);
          expect(workers[0].posts[0].edges).toEqual([{ id: 'e', from: 'a', to: 'b' }]);
          // a route arriving now is applied
          workers[0].reply({ seq: 1, routes: [{ edgeId: 'e', points: [{ x: 40, y: 20 }, { x: 120, y: 90 }, { x: 240, y: 20 }] }] });
          expect(engine.serialize()).toContain('x="120" y="90"');
          // one undo restores the pin and the hand-placed points
          engine.undo();
          expect(cells(engine).get('e')!.style.libavoid_pinned).toBe('1');
          expect(engine.serialize()).toContain('x="77" y="88"');
          expect(engine.canUndo()).toBe(false);
        });

        it('returns 0 and changes nothing when no pinned edge is selected', () => {
          setup();
          engine.load(AVOID);
          engine.select(['e']);
          expect(engine.hasPinnedSelection()).toBe(false);
          expect(engine.unpinSelection()).toBe(0);
          expect(engine.canUndo()).toBe(false);
          engine.select([]);
          expect(engine.unpinSelection()).toBe(0);
        });
      });
    });
  });
});

describe('line hops', () => {
  const style = (id: string) => cells(engine).get(id)!.style;

  it('setLineJumps turns jumpStyle on and off for the selected edge as one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(TWO_SHAPES_AND_EDGE);
    engine.select(['e']);
    engine.setLineJumps(true);
    expect(style('e')).toMatchObject({ jumpStyle: 'arc', jumpSize: '6' });
    engine.setLineJumps(false);
    expect(style('e').jumpStyle).toBeUndefined();
    expect(style('e').jumpSize).toBeUndefined();
    engine.undo();
    expect(style('e').jumpStyle).toBe('arc');
    engine.undo();
    expect(style('e').jumpStyle).toBeUndefined();
    expect(style('e').edgeStyle).toBe('orthogonalEdgeStyle'); // untouched
  });

  it('edges created afterwards inherit the setting', () => {
    engine = new MaxGraphEngine({ container: document.createElement('div') });
    engine.load(TWO_SHAPES_AND_EDGE);
    engine.setLineJumps(true);
    const graph = (engine as unknown as { graph: import('@maxgraph/core').Graph }).graph;
    const connections = graph.getPlugin<import('@maxgraph/core').ConnectionHandler>('ConnectionHandler')!;
    const model = graph.getDataModel();
    const edge = connections.insertEdge(graph.getDefaultParent(), 'n1', '', model.getCell('a')!, model.getCell('b')!, {});
    expect(edge.getStyle()).toMatchObject({ jumpStyle: 'arc', jumpSize: 6 });
    engine.setLineJumps(false);
    const edge2 = connections.insertEdge(graph.getDefaultParent(), 'n2', '', model.getCell('a')!, model.getCell('b')!, {});
    expect(edge2.getStyle()).not.toHaveProperty('jumpStyle');
  });

  it('setEdgePreset keeps the jump keys', () => {
    engine = new MaxGraphEngine();
    engine.load(TWO_SHAPES_AND_EDGE);
    engine.select(['e']);
    engine.setLineJumps(true);
    engine.setEdgePreset('straight');
    expect(style('e')).toMatchObject({ jumpStyle: 'arc', jumpSize: '6' });
    expect(style('e').edgeStyle).toBeUndefined();
  });

  it('survives a serialize and reload as native draw.io keys', () => {
    engine = new MaxGraphEngine();
    engine.load(TWO_SHAPES_AND_EDGE);
    engine.select(['e']);
    engine.setLineJumps(true);
    const xml = engine.serialize();
    expect(xml).toMatch(/jumpStyle=arc/);
    expect(xml).toMatch(/jumpSize=6/);
    engine.load(xml);
    expect(style('e')).toMatchObject({ jumpStyle: 'arc', jumpSize: '6' });
    expect(engine.serialize()).toBe(xml);
  });
});
