import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { alignBoxes, distributeBoxes } from '../src/engine/align';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';

const boxes = [
  { id: 'a', x: 0, y: 0, w: 20, h: 20 },
  { id: 'b', x: 100, y: 50, w: 40, h: 40 },
  { id: 'c', x: 30, y: 200, w: 10, h: 10 },
];

describe('alignBoxes', () => {
  it('aligns to each edge and centre line', () => {
    expect(alignBoxes(boxes, 'left').get('b')).toEqual({ dx: -100, dy: 0 });
    expect(alignBoxes(boxes, 'right').get('a')).toEqual({ dx: 120, dy: 0 });
    expect(alignBoxes(boxes, 'top').get('c')).toEqual({ dx: 0, dy: -200 });
    expect(alignBoxes(boxes, 'bottom').get('a')).toEqual({ dx: 0, dy: 190 });
    expect(alignBoxes(boxes, 'centerH').get('a')).toEqual({ dx: 60, dy: 0 });
    expect(alignBoxes(boxes, 'middle').get('a')).toEqual({ dx: 0, dy: 95 });
  });
  it('leaves boxes already in place out, and needs two boxes', () => {
    expect(alignBoxes(boxes, 'left').has('a')).toBe(false);
    expect(alignBoxes([boxes[0]], 'left').size).toBe(0);
  });
});

describe('distributeBoxes', () => {
  it('equalises gaps and keeps the outer boxes', () => {
    const s = distributeBoxes(
      [
        { id: 'a', x: 0, y: 0, w: 10, h: 10 },
        { id: 'b', x: 20, y: 0, w: 10, h: 10 },
        { id: 'c', x: 100, y: 0, w: 10, h: 10 },
      ],
      'h',
    );
    expect(s.get('b')).toEqual({ dx: 30, dy: 0 });
    expect(s.size).toBe(1);
  });
  it('works vertically, ignores input order, and needs three boxes', () => {
    const s = distributeBoxes(
      [
        { id: 'c', x: 0, y: 90, w: 10, h: 10 },
        { id: 'a', x: 0, y: 0, w: 10, h: 10 },
        { id: 'b', x: 0, y: 10, w: 10, h: 30 },
      ],
      'v',
    );
    expect(s.get('b')).toEqual({ dx: 0, dy: 25 });
    expect(distributeBoxes(boxes.slice(0, 2), 'h').size).toBe(0);
  });
});

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const cells = () => normalize(engine.serialize());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="100" y="100" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="250" y="200" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="c" vertex="1" parent="1"><mxGeometry x="500" y="120" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="g" style="group" vertex="1" parent="1"><mxGeometry x="50" y="400" width="200" height="100" as="geometry"/></mxCell>
<mxCell id="k" vertex="1" parent="g"><mxGeometry x="10" y="20" width="60" height="30" as="geometry"/></mxCell>
</root></mxGraphModel>`;

describe('alignSelection / distributeSelection', () => {
  it('aligns left in one undo step', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    const before = engine.serialize();
    engine.select(['a', 'b', 'c']);
    expect(engine.alignSelection('left')).toBe(2);
    expect(['a', 'b', 'c'].map((id) => cells().get(id)!.geometry!.x)).toEqual([100, 100, 100]);
    engine.undo();
    expect(engine.serialize()).toBe(before);
    expect(engine.canUndo()).toBe(false);
  });

  it('uses absolute coordinates for a child of a group', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'k']); // k is at absolute (60, 420)
    engine.alignSelection('left');
    expect(cells().get('k')!.geometry).toMatchObject({ x: 10, y: 20 }); // k is already the leftmost, at absolute 60
    expect(cells().get('a')!.geometry).toMatchObject({ x: 60 });
    engine.alignSelection('top');
    expect(cells().get('a')!.geometry!.y).toBe(100);
    expect(cells().get('k')!.geometry!.y).toBe(-300); // absolute 100 - g.y 400
  });

  it('moves only the group when a group and its child are both selected', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'g', 'k']);
    engine.alignSelection('left');
    expect(cells().get('g')!.geometry!.x).toBe(50);
    expect(cells().get('a')!.geometry!.x).toBe(50);
    expect(cells().get('k')!.geometry!.x).toBe(10);
  });

  it('distributes three vertices horizontally and refuses fewer', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select(['a', 'b']);
    expect(engine.distributeSelection('h')).toBe(0);
    expect(engine.alignSelection('left')).toBe(1);
    engine.undo();
    engine.select(['a', 'b', 'c']);
    expect(engine.distributeSelection('h')).toBe(1);
    expect(cells().get('b')!.geometry!.x).toBe(300);
  });

  it('does nothing with edges or an empty selection', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL);
    engine.select([]);
    expect(engine.alignSelection('top')).toBe(0);
    expect(engine.canUndo()).toBe(false);
  });
});
