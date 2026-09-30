import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDrawioFile } from '@graph/drawio';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { boundaryPoint } from '../src/engine/modelGeometry';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const fixture = async (n: string) => (await parseDrawioFile(readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8'))).pages[0].modelXml;
const model = (...parts: string[]) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${parts.join('')}</root></mxGraphModel>`;

const onBoundary = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) => {
  const eps = 0.001;
  const inside = p.x >= r.x - eps && p.x <= r.x + r.w + eps && p.y >= r.y - eps && p.y <= r.y + r.h + eps;
  const edge = Math.abs(p.x - r.x) < eps || Math.abs(p.x - r.x - r.w) < eps || Math.abs(p.y - r.y) < eps || Math.abs(p.y - r.y - r.h) < eps;
  return inside && edge;
};

describe('modelGeometry', () => {
  it('network-datacenter: every cell is covered and every connected edge runs boundary to boundary', async () => {
    engine = new MaxGraphEngine();
    engine.load(await fixture('network-datacenter.drawio'));
    const cells = engine.getCells();
    const g = engine.modelGeometry();
    expect(g.vertices.map((v) => v.id).sort()).toEqual(cells.filter((c) => c.kind === 'vertex').map((c) => c.id).sort());
    expect(g.edges.map((e) => e.id).sort()).toEqual(cells.filter((c) => c.kind === 'edge').map((c) => c.id).sort());
    expect(g.vertices.length).toBeGreaterThan(10);
    const box = new Map(g.vertices.map((v) => [v.id, { x: v.x, y: v.y, w: v.w, h: v.h }]));
    let checked = 0;
    for (const e of g.edges) {
      if (!e.source || !e.target) continue;
      expect(e.points.length).toBeGreaterThanOrEqual(2);
      expect(onBoundary(e.points[0], box.get(e.source)!)).toBe(true);
      expect(onBoundary(e.points.at(-1)!, box.get(e.target)!)).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('nested groups: positions are absolute, parents run layer-first, waypoints follow the parent frame', () => {
    engine = new MaxGraphEngine();
    engine.load(
      model(
        `<mxCell id="g1" vertex="1" parent="1"><mxGeometry x="100" y="50" width="400" height="300" as="geometry"/></mxCell>`,
        `<mxCell id="g2" vertex="1" parent="g1"><mxGeometry x="20" y="30" width="300" height="200" as="geometry"/></mxCell>`,
        `<mxCell id="a" vertex="1" parent="g2" style="rotation=90;"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell>`,
        `<mxCell id="b" vertex="1" parent="g2"><mxGeometry x="200" y="10" width="80" height="40" as="geometry"/></mxCell>`,
        `<mxCell id="c" vertex="1" parent="1"><mxGeometry x="0" y="500" width="80" height="40" as="geometry"/></mxCell>`,
        // Edge lives in g2, so its waypoint is relative to g2.
        `<mxCell id="e1" edge="1" parent="g2" source="a" target="b"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="150" y="100"/></Array></mxGeometry></mxCell>`,
        `<mxCell id="e2" edge="1" parent="1" source="a" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>`,
      ),
    );
    const g = engine.modelGeometry();
    const v = new Map(g.vertices.map((x) => [x.id, x]));
    expect(v.get('g2')).toMatchObject({ x: 120, y: 80, parents: ['1', 'g1'] });
    expect(v.get('a')).toMatchObject({ x: 130, y: 90, w: 80, h: 40, parents: ['1', 'g1', 'g2'], rotation: 90 });
    expect(v.get('b')).toMatchObject({ x: 320, y: 90 });
    expect(v.get('c')).toMatchObject({ x: 0, y: 500, parents: ['1'] });
    const e1 = g.edges.find((e) => e.id === 'e1')!;
    expect(e1.parents).toEqual(['1', 'g1', 'g2']);
    expect(e1.points).toHaveLength(3);
    expect(e1.points[1]).toEqual({ x: 270, y: 180 });
    const e2 = g.edges.find((e) => e.id === 'e2')!;
    expect(e2.points).toHaveLength(2);
    expect(e2.points[1].y).toBe(500); // top edge of c
  });

  it('cloud-aws: nested icons resolve through three container levels', async () => {
    engine = new MaxGraphEngine();
    engine.load(await fixture('cloud-aws.drawio'));
    const v = new Map(engine.modelGeometry().vertices.map((x) => [x.id, x]));
    // vpc (40,40) > aza (20,40) > puba (20,40) > alba (30,40)
    expect(v.get('alba')).toMatchObject({ x: 40 + 20 + 20 + 30, y: 40 + 40 + 40 + 40, parents: ['1', 'vpc', 'aza', 'puba'] });
  });

  it('marks cells on a hidden layer, keeps dangling ends, and honours fixed anchors', () => {
    engine = new MaxGraphEngine();
    engine.load(
      `<mxGraphModel><root><mxCell id="0"/><mxCell id="L1" parent="0"/><mxCell id="L2" parent="0" visible="0"/>` +
        `<mxCell id="a" vertex="1" parent="L1"><mxGeometry x="0" y="0" width="100" height="50" as="geometry"/></mxCell>` +
        `<mxCell id="h" vertex="1" parent="L2"><mxGeometry x="0" y="200" width="100" height="50" as="geometry"/></mxCell>` +
        `<mxCell id="e" edge="1" parent="L1" source="a" style="exitX=1;exitY=0.5;"><mxGeometry relative="1" as="geometry"><mxPoint x="300" y="25" as="targetPoint"/></mxGeometry></mxCell>` +
        `</root></mxGraphModel>`,
    );
    const g = engine.modelGeometry();
    expect(g.vertices.find((x) => x.id === 'h')!.hidden).toBe(true);
    expect(g.vertices.find((x) => x.id === 'a')!.hidden).toBe(false);
    expect(g.edges[0].points).toEqual([
      { x: 100, y: 25 },
      { x: 300, y: 25 },
    ]);
  });
});

describe('boundaryPoint', () => {
  const r = { x: 0, y: 0, w: 100, h: 50 };
  it('leaves at the side facing the target, and stays at the centre for a point inside', () => {
    expect(boundaryPoint(r, { x: 300, y: 25 })).toEqual({ x: 100, y: 25 });
    expect(boundaryPoint(r, { x: 50, y: -100 })).toEqual({ x: 50, y: 0 });
    expect(boundaryPoint(r, { x: 60, y: 30 })).toEqual({ x: 50, y: 25 });
    expect(boundaryPoint(r, { x: 50, y: 25 })).toEqual({ x: 50, y: 25 });
  });
});
