import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { LayoutEngine, LayoutInput } from '../src/engine/arrange';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const cells = () => normalize(engine.serialize());

const v = (id: string, x: number, y: number, parent = '1', w = 80, h = 40) =>
  `<mxCell id="${id}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
const PTS = '<Array as="points"><mxPoint x="150" y="150"/></Array>';
const PIN = 'libavoid=1;libavoid_pinned=1;';
const e = (id: string, s: string, t: string, style = PIN, parent = '1') =>
  `<mxCell id="${id}" style="${style}" edge="1" parent="${parent}" source="${s}" target="${t}"><mxGeometry relative="1" as="geometry">${PTS}</mxGeometry></mxCell>`;
const model = (...parts: string[]) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${parts.join('')}</root></mxGraphModel>`;

const box = (id: string) => cells().get(id)!.geometry!;
const pt = (id: string) => cells().get(id)!.points ?? [];
const pinned = (id: string) => String(cells().get(id)!.style.libavoid_pinned) === '1';

/** A layout engine that answers with fixed positions after an async gap in which a test can edit the document. */
function fake(positions: Record<string, { x: number; y: number }>, during?: () => void): LayoutEngine {
  return {
    async layout(_: LayoutInput) {
      await Promise.resolve();
      during?.();
      await Promise.resolve();
      return new Map(Object.entries(positions));
    },
  };
}

describe('arrange races and serialisation', () => {
  it('drops the result when the diagram is edited while the layout runs', async () => {
    const events: string[] = [];
    engine = new MaxGraphEngine({
      layoutEngine: fake({ a: { x: 500, y: 500 }, b: { x: 0, y: 0 } }, () => {
        engine.select(['b', 'c']);
        engine.alignSelection('left');
      }),
    });
    engine.subscribe((ev) => ev.type === 'refused' && events.push(ev.text));
    engine.load(model(v('a', 0, 0), v('b', 300, 200), v('c', 100, 100)));
    engine.select([]);
    expect(await engine.arrange('DOWN')).toBe(0);
    expect(box('a')).toMatchObject({ x: 0, y: 0 });
    expect(events.join()).toMatch(/changed during arrange/);
  });

  it('drops the result when a file is loaded while the layout runs', async () => {
    const events: string[] = [];
    engine = new MaxGraphEngine({ layoutEngine: fake({ a: { x: 500, y: 500 } }, () => engine.load(model(v('a', 7, 8)))) });
    engine.subscribe((ev) => ev.type === 'refused' && events.push(ev.text));
    engine.load(model(v('a', 0, 0)));
    expect(await engine.arrange('DOWN')).toBe(0);
    expect(box('a')).toMatchObject({ x: 7, y: 8 });
    expect(events).toHaveLength(1);
  });

  it('refuses a second arrange while one is in flight', async () => {
    const events: string[] = [];
    engine = new MaxGraphEngine({ layoutEngine: fake({ a: { x: 10, y: 10 } }) });
    engine.subscribe((ev) => ev.type === 'refused' && events.push(ev.text));
    engine.load(model(v('a', 0, 0)));
    const first = engine.arrange('DOWN');
    expect(await engine.arrange('DOWN')).toBe(0);
    expect(events.join()).toMatch(/already running/);
    expect(await first).toBe(1);
    expect(events).toHaveLength(1);
    expect(await engine.arrange('DOWN')).toBe(1); // free again
  });
});

describe('arrange edge handling', () => {
  it('translates waypoints and keeps the pin when both ends moved by the same amount', async () => {
    // the origin cell stays put and anchors the block, a and b both move by (0, +50)
    engine = new MaxGraphEngine({ layoutEngine: fake({ c: { x: 0, y: 0 }, a: { x: 0, y: 100 }, b: { x: 400, y: 100 } }) });
    engine.load(model(v('c', 0, 0), v('a', 0, 50), v('b', 400, 50), e('e1', 'a', 'b')));
    await engine.arrange('DOWN');
    expect(box('a')).toMatchObject({ x: 0, y: 100 });
    expect(pt('e1')).toEqual([{ x: 150, y: 200 }]);
    expect(pinned('e1')).toBe(true);
  });

  it('clears and unpins an edge with one moved end, and leaves an edge with no moved end alone', async () => {
    engine = new MaxGraphEngine({ layoutEngine: fake({ a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, c: { x: 400, y: 0 } }) });
    engine.load(model(v('a', 0, 0), v('b', 300, 300), v('c', 400, 0), v('x', 900, 900), v('y', 1000, 900), e('moved', 'a', 'b'), e('still', 'x', 'y')));
    engine.select(['a', 'b', 'c']);
    await engine.arrange('DOWN');
    expect(box('b')).toMatchObject({ x: 0, y: 200 });
    expect(pt('moved')).toEqual([]);
    expect(pinned('moved')).toBe(false);
    expect(pt('still')).toEqual([{ x: 150, y: 150 }]);
    expect(pinned('still')).toBe(true);
    expect(box('x')).toMatchObject({ x: 900, y: 900 });
  });

  it('nested group with a non-zero origin: children keep relative geometry, an edge inside is untouched, one leaving it is released', async () => {
    engine = new MaxGraphEngine({ layoutEngine: fake({ x: { x: 0, y: 0 }, g: { x: 300, y: 300 } }) });
    engine.load(
      model(
        v('x', 0, 0),
        v('g', 200, 200, '1', 300, 200),
        v('inner', 20, 20, 'g', 250, 150),
        v('deep', 10, 10, 'inner', 50, 30),
        v('deep2', 100, 10, 'inner', 50, 30),
        e('ein', 'deep', 'deep2', PIN, 'g'),
        e('eout', 'x', 'deep'),
      ),
    );
    await engine.arrange('DOWN');
    expect(box('g')).toMatchObject({ x: 300, y: 300 });
    expect(box('inner')).toMatchObject({ x: 20, y: 20 });
    expect(box('deep')).toMatchObject({ x: 10, y: 10 });
    expect(pt('ein')).toEqual([{ x: 150, y: 150 }]);
    expect(pinned('ein')).toBe(true);
    expect(pt('eout')).toEqual([]);
    expect(pinned('eout')).toBe(false);
  });

  it('an edge parented in a moved group but reaching outside it is released, not skipped', async () => {
    engine = new MaxGraphEngine({ layoutEngine: fake({ x: { x: 0, y: 0 }, g: { x: 300, y: 300 } }) });
    engine.load(model(v('x', 0, 0), v('g', 200, 200, '1', 300, 200), v('k', 20, 20, 'g', 50, 30), e('ecross', 'k', 'x', PIN, 'g')));
    await engine.arrange('DOWN');
    expect(pt('ecross')).toEqual([]);
    expect(pinned('ecross')).toBe(false);
  });

  it('leaves vertices on locked and hidden layers alone', async () => {
    engine = new MaxGraphEngine({ layoutEngine: fake({ a: { x: 0, y: 0 }, b: { x: 0, y: 100 } }) });
    engine.load(
      `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="L" style="locked=1;" parent="0"/><mxCell id="H" visible="0" parent="0"/>${v('a', 0, 0)}${v('b', 50, 0)}${v('lk', 700, 700, 'L')}${v('hd', 800, 800, 'H')}</root></mxGraphModel>`,
    );
    expect(await engine.arrange('DOWN')).toBe(2);
    expect(box('lk')).toMatchObject({ x: 700, y: 700 });
    expect(box('hd')).toMatchObject({ x: 800, y: 800 });
  });
});

describe('align and distribute treat attached edges like arrange', () => {
  it('translates an edge whose ends moved equally, releases one whose ends moved apart', async () => {
    engine = new MaxGraphEngine();
    engine.load(model(v('a', 0, 100), v('b', 200, 100), v('c', 400, 0), e('same', 'a', 'b'), e('apart', 'b', 'c')));
    engine.select(['a', 'b', 'c']);
    expect(engine.canAlignSelection()).toBe(true);
    engine.alignSelection('top'); // a and b both move up by 100, c stays
    expect(pt('same')).toEqual([{ x: 150, y: 50 }]);
    expect(pinned('same')).toBe(true);
    expect(pt('apart')).toEqual([]);
    expect(pinned('apart')).toBe(false);
    engine.undo();
    expect(pt('apart')).toEqual([{ x: 150, y: 150 }]);
    expect(pinned('apart')).toBe(true);
    expect(engine.canUndo()).toBe(false);
  });

  it('can-methods follow the top-level rule: a child of a selected group does not count', () => {
    engine = new MaxGraphEngine();
    engine.load(model(v('g', 0, 0, '1', 200, 100), v('k', 10, 10, 'g'), v('z', 300, 0)));
    engine.select(['g', 'k']);
    expect(engine.canAlignSelection()).toBe(false);
    engine.select(['g', 'k', 'z']);
    expect(engine.canAlignSelection()).toBe(true);
    expect(engine.canDistributeSelection()).toBe(false);
  });

  it('rounds fractional shifts to whole pixels', () => {
    engine = new MaxGraphEngine();
    engine.load(model(v('a', 0, 0, '1', 31, 10), v('b', 100, 0, '1', 40, 10)));
    engine.select(['a', 'b']);
    engine.alignSelection('centerH');
    expect(Number.isInteger(box('a').x) && Number.isInteger(box('b').x)).toBe(true);
  });
});
