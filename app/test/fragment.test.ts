import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { extractFragment } from '../src/engine/fragment';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="300" y="200" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" vertex="1" parent="1"><mxGeometry x="500" y="200" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="c" value="C" vertex="1" parent="1"><mxGeometry x="900" y="600" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="ab" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="bc" edge="1" parent="1" source="b" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="g" style="group;" vertex="1" connectable="0" parent="1"><mxGeometry x="100" y="500" width="200" height="100" as="geometry"/></mxCell>
<mxCell id="g1" value="G1" vertex="1" parent="g"><mxGeometry x="10" y="10" width="60" height="30" as="geometry"/></mxCell>
<mxCell id="g2" value="G2" vertex="1" parent="g"><mxGeometry x="120" y="50" width="60" height="30" as="geometry"/></mxCell>
<mxCell id="free" style="endArrow=classic;free=1;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="400" y="400" as="sourcePoint"/><mxPoint x="460" y="430" as="targetPoint"/></mxGeometry></mxCell>
</root></mxGraphModel>`;

const load = () => {
  engine = new MaxGraphEngine();
  engine.load(MODEL);
};
const pick = (...ids: string[]) => {
  engine.select(ids);
  return engine.exportSelectionFragment();
};

describe('extractFragment', () => {
  it('moves the piece to the origin and keeps the connector between its shapes', () => {
    load();
    const f = pick('a', 'b')!;
    expect(f.w).toBe(280);
    expect(f.h).toBe(40);
    expect(f.xml).toContain('id="ab"');
    expect(f.xml).not.toContain('id="bc"'); // its other end is not in the piece
    expect(f.xml).not.toContain('id="c"');
    const geometry = /id="a"[\s\S]*?<mxGeometry x="([\d.-]+)" y="([\d.-]+)"/.exec(f.xml)!;
    expect([Number(geometry[1]), Number(geometry[2])]).toEqual([0, 0]);
  });

  it('takes the members of a selected group with it, relative to the group', () => {
    load();
    const f = pick('g')!;
    expect(f.xml).toContain('id="g1"');
    expect(f.xml).toContain('id="g2"');
    expect(f.xml).toMatch(/id="g1"[^>]*parent="g"/);
    expect(f.xml).toMatch(/id="g"[\s\S]*?x="0" y="0"/);
  });

  it('keeps a free stroke with its points shifted', () => {
    load();
    const f = pick('free')!;
    expect(f.xml).toContain('id="free"');
    expect(f.xml).toMatch(/x="0" y="0" as="sourcePoint"/);
    expect(f.xml).toMatch(/x="60" y="30" as="targetPoint"/);
  });

  it('returns null for nothing, and for a lone connector whose ends are not kept', () => {
    load();
    expect(pick()).toBeNull();
    expect(extractFragment(MODEL, ['ab'], engine.modelGeometry())).toBeNull();
  });
});

describe('insertFragment', () => {
  it('adds the piece with new ids at the given point in one undo step, and selects it', () => {
    load();
    const f = pick('a', 'b')!;
    const before = engine.getCells().length;
    const ids = engine.insertFragment(f.xml, f, { x: 1000, y: 1000 })!;
    expect(ids).toHaveLength(3); // two shapes and the connector
    expect(ids).not.toContain('a');
    expect(engine.getCells()).toHaveLength(before + 3);
    expect(engine.selectionIds().sort()).toEqual([...ids].sort());
    const placed = engine.modelGeometry().vertices.filter((v) => ids.includes(v.id));
    expect(Math.min(...placed.map((v) => v.x))).toBe(1000);
    expect(Math.min(...placed.map((v) => v.y))).toBe(1000);
    const edge = engine.getCells().find((c) => ids.includes(c.id) && c.kind === 'edge')!;
    expect(edge.source && ids.includes(edge.source)).toBe(true); // joined to the new shapes, not the old ones
    expect(edge.target && ids.includes(edge.target)).toBe(true);
    engine.undo();
    expect(engine.getCells()).toHaveLength(before);
  });

  it('refuses a locked layer and rejects a piece that is not a diagram, changing nothing', () => {
    load();
    const f = pick('a')!;
    const before = engine.serialize();
    expect(() => engine.insertFragment('<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>', f)).toThrow();
    engine.setLayerLocked(engine.activeLayerId(), true);
    expect(engine.insertFragment(f.xml, f)).toBeNull();
    engine.setLayerLocked(engine.activeLayerId(), false);
    expect(engine.serialize()).toBe(before);
  });

  it('rejects a piece with a parent loop or a DOCTYPE, changing nothing', () => {
    load();
    const before = engine.serialize();
    const loop = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" vertex="1" parent="b"><mxGeometry as="geometry"/></mxCell><mxCell id="b" vertex="1" parent="a"><mxGeometry as="geometry"/></mxCell></root></mxGraphModel>';
    expect(() => engine.insertFragment(loop, { w: 1, h: 1 })).toThrow(/own ancestor/);
    expect(() => engine.insertFragment('<!DOCTYPE x [<!ENTITY a "b">]>' + MODEL, { w: 1, h: 1 })).toThrow(/DOCTYPE/);
    expect(engine.serialize()).toBe(before);
  });

  it('adds the cells of every layer of the piece to the active layer', () => {
    load();
    const two = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" parent="0"/><mxCell id="p" vertex="1" parent="1"><mxGeometry x="0" y="0" width="10" height="10" as="geometry"/></mxCell><mxCell id="q" vertex="1" parent="2"><mxGeometry x="20" y="0" width="10" height="10" as="geometry"/></mxCell></root></mxGraphModel>';
    expect(engine.insertFragment(two, { w: 30, h: 10 }, { x: 0, y: 0 })).toHaveLength(2);
  });

  it('renders a preview of a piece without touching the open diagram', () => {
    load();
    const f = pick('a', 'b')!;
    const before = engine.serialize();
    const svg = engine.renderFragmentSvg(f.xml);
    expect(svg).not.toBeNull();
    expect(svg!.svg).toMatch(/<svg/);
    expect(engine.serialize()).toBe(before);
  });
});
