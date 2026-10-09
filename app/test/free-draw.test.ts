import { afterEach, describe, expect, it } from 'vitest';
import { MAX_PEN_POINTS, constrainTo45, simplify, simplifyStroke } from '../src/engine/freeDraw';
import { fitMap } from '../src/ui/Minimap';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { buildSchedule } from '../src/schedule/schedule';
import { panelModel } from '../src/ui/properties';
import { normalize } from '@graph/drawio/diff';

describe('stroke maths', () => {
  it('drops points on a straight run and keeps the corners', () => {
    const pts = [{ x: 0, y: 0 }, { x: 5, y: 0.2 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 10, y: 10 }];
    expect(simplify(pts, 1)).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
  });

  it('keeps a long wobbly stroke within the point cap', () => {
    const pts = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: Math.sin(i / 3) * 20 }));
    expect(simplifyStroke(pts, 0.1).length).toBeLessThanOrEqual(MAX_PEN_POINTS);
    expect(simplifyStroke(pts, 0.1)[0]).toEqual(pts[0]);
  });

  it('snaps a drag to the nearest 45 degrees and keeps its length', () => {
    const end = constrainTo45({ x: 0, y: 0 }, { x: 100, y: 10 });
    expect(end.x).toBeCloseTo(Math.hypot(100, 10), 5);
    expect(end.y).toBeCloseTo(0, 5);
    const diag = constrainTo45({ x: 0, y: 0 }, { x: 50, y: 40 });
    expect(diag.x).toBeCloseTo(diag.y, 5);
  });
});

describe('minimap fit', () => {
  const geo = { vertices: [{ id: 'a', x: 0, y: 0, w: 100, h: 50, parents: [], rotation: 0, hidden: false }], edges: [] };
  it('always contains the visible area and round-trips points', () => {
    const view = { x: -500, y: -300, w: 1000, h: 600, scale: 1 };
    const m = fitMap(geo, view, 176, 112);
    const tl = m.toMap({ x: view.x, y: view.y });
    const br = m.toMap({ x: view.x + view.w, y: view.y + view.h });
    expect(tl.x).toBeGreaterThanOrEqual(0);
    expect(tl.y).toBeGreaterThanOrEqual(0);
    expect(br.x).toBeLessThanOrEqual(176);
    expect(br.y).toBeLessThanOrEqual(112);
    const p = m.toModel(m.toMap({ x: 40, y: 20 }));
    expect(p.x).toBeCloseTo(40);
    expect(p.y).toBeCloseTo(20);
  });
  it('copes with an empty diagram and no viewport', () => {
    const m = fitMap({ vertices: [], edges: [] }, null, 176, 112);
    expect(Number.isFinite(m.scale)).toBe(true);
  });
});

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

describe('free edges in the engine', () => {
  it('adds a line, an arrow and a pen stroke with no terminals and round-trips them', () => {
    engine = new MaxGraphEngine();
    const line = engine.addFreeEdge('line', [{ x: 0, y: 0 }, { x: 100, y: 0 }])!;
    const arrow = engine.addFreeEdge('arrow', [{ x: 0, y: 50 }, { x: 100, y: 50 }])!;
    const pen = engine.addFreeEdge('pen', [{ x: 0, y: 100 }, { x: 30, y: 120 }, { x: 60, y: 90 }, { x: 100, y: 100 }])!;
    const xml = engine.serialize();
    expect(xml).not.toMatch(/source=|target=/);
    expect(xml).toMatch(/sourcePoint/);
    expect(xml).toMatch(/targetPoint/);
    expect(xml).toMatch(/endArrow=classic/);
    const cells = normalize(xml);
    expect(cells.get(line)!.edge).toBe(true);
    expect(cells.get(arrow)!.style).toMatchObject({ endArrow: 'classic' });
    const before = engine.serialize();
    engine.destroy();
    engine = new MaxGraphEngine();
    engine.load(before);
    expect(engine.serialize()).toBe(before);
    const infos = engine.getCells().filter((c) => c.kind === 'edge');
    expect(infos).toHaveLength(3);
    expect(infos.every((c) => c.free)).toBe(true);
    expect(pen).toBeTruthy();
  });

  it('keeps pen waypoints in order', () => {
    engine = new MaxGraphEngine();
    engine.addFreeEdge('pen', [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 5 }, { x: 40, y: 0 }]);
    const edge = engine.modelGeometry().edges[0]!;
    expect(edge.points.map((p) => [p.x, p.y])).toEqual([[0, 0], [10, 20], [30, 5], [40, 0]]);
  });

  it('refuses without a usable layer, undoes in one step, and needs two points', () => {
    engine = new MaxGraphEngine();
    expect(engine.addFreeEdge('line', [{ x: 0, y: 0 }])).toBeNull();
    const id = engine.addFreeEdge('line', [{ x: 0, y: 0 }, { x: 10, y: 0 }])!;
    engine.undo();
    expect(engine.getCells().some((c) => c.id === id)).toBe(false);
    const layer = engine.activeLayerId();
    engine.setLayerLocked(layer, true);
    expect(engine.addFreeEdge('line', [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeNull();
  });

  it('is left out of the cable schedule and the properties of connectors', () => {
    engine = new MaxGraphEngine();
    const a = engine.addShape('rectangle', { x: 0, y: 0 })!;
    const free = engine.addFreeEdge('arrow', [{ x: 0, y: 200 }, { x: 100, y: 200 }])!;
    expect(buildSchedule(engine.getCells())).toEqual([]);
    expect(panelModel(engine.getCells(), [free]).kind).toBe('free');
    expect(panelModel(engine.getCells(), [free, a]).kind).toBe('multi');
  });

  it('sets every tool without a canvas and reports no viewport', () => {
    engine = new MaxGraphEngine();
    for (const t of ['hand', 'line', 'arrow', 'pen', 'connect', 'select'] as const) expect(() => engine.setTool(t)).not.toThrow();
    expect(engine.viewport()).toBeNull();
    expect(() => engine.panTo({ x: 1, y: 1 })).not.toThrow();
  });
});

describe('free edges in exports', () => {
  it('are drawn in the SVG export', () => {
    engine = new MaxGraphEngine();
    engine.addFreeEdge('arrow', [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
    const svg = engine.exportSvg();
    expect(svg).not.toBeNull();
    expect(svg!.svg).toMatch(/<path/);
    expect(svg!.width).toBeGreaterThan(150);
  });
});

describe('free edges keep their drawn style', () => {
  it('ignore edge presets, jumps and connector types set while they are selected', () => {
    engine = new MaxGraphEngine();
    const id = engine.addFreeEdge('pen', [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 40, y: 0 }])!;
    const before = engine.serialize();
    engine.select([id]);
    engine.setEdgePreset('orthogonal');
    engine.setLineJumps(true);
    engine.setConnectorType('fibre', { selectionOnly: true });
    expect(engine.serialize()).toBe(before);
  });

  it('an edge with one end on a shape is a connection, not a free line', () => {
    engine = new MaxGraphEngine();
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" edge="1" parent="1" source="a"><mxGeometry relative="1" as="geometry"><mxPoint x="300" y="20" as="targetPoint"/></mxGeometry></mxCell>
</root></mxGraphModel>`);
    expect(engine.getCells().find((c) => c.id === 'e')!.free).toBeUndefined();
  });
});

describe('tool switching', () => {
  const connectable = () => (engine as unknown as { graph: { isConnectable(): boolean } }).graph.isConnectable();
  it('only the connect tool lets a drag from a shape draw an edge, also after the hand tool or Space', () => {
    // The connection handler is a canvas plugin, so this needs a container.
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')), createAvoidWorker: () => undefined });
    expect(connectable()).toBe(false);
    engine.setTool('hand');
    expect(connectable()).toBe(false);
    engine.setTool('select');
    expect(connectable()).toBe(false);
    engine.setTool('connect');
    expect(connectable()).toBe(true);
    engine.setTool('hand');
    expect(connectable()).toBe(false);
    engine.setTool('connect');
    expect(connectable()).toBe(true);
    for (const t of ['line', 'arrow', 'pen', 'select'] as const) {
      engine.setTool(t);
      expect(connectable()).toBe(false);
    }
  });
});
