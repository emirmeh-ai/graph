import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { buildSchedule } from '../src/schedule/schedule';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" value="Base" parent="0"/>
<mxCell id="a" value="A" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="100" y="100" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="300" y="100" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

const cells = () => normalize(engine.serialize());
const load = () => {
  engine = new MaxGraphEngine();
  engine.load(MODEL);
};

describe('layers', () => {
  it('lists the layers of a loaded file, with a fallback name for unnamed ones', () => {
    engine = new MaxGraphEngine();
    engine.load(MODEL.replace('parent="0"/>', 'parent="0"/><mxCell id="L2" parent="0" visible="0" style="locked=1;"/>'));
    expect(engine.listLayers()).toEqual([
      { id: '1', name: 'Base', visible: true, locked: false },
      { id: 'L2', name: 'Layer 2', visible: false, locked: true },
    ]);
    expect(engine.activeLayerId()).toBe('1');
  });

  it('a new document has one layer', () => {
    engine = new MaxGraphEngine();
    expect(engine.listLayers()).toHaveLength(1);
  });

  it('addLayer appends, activates, is one undo step and survives serialize/load', () => {
    load();
    const id = engine.addLayer('Wiring');
    expect(engine.listLayers().map((l) => l.name)).toEqual(['Base', 'Wiring']);
    expect(engine.activeLayerId()).toBe(id);
    const xml = engine.serialize();
    expect(cells().get(id)!.parent).toBe('0');
    engine.undo();
    expect(engine.listLayers()).toHaveLength(1);
    expect(engine.activeLayerId()).toBe('1'); // active layer fell back, no dangling parent
    expect(engine.canUndo()).toBe(false);
    engine.redo();
    expect(engine.serialize()).toBe(xml);
    engine.load(xml);
    expect(engine.listLayers().map((l) => l.name)).toEqual(['Base', 'Wiring']);
    expect(engine.activeLayerId()).toBe('1'); // active layer is view state, reset by load
  });

  it('renameLayer', () => {
    load();
    engine.renameLayer('1', 'Core');
    expect(engine.listLayers()[0].name).toBe('Core');
    engine.undo();
    expect(engine.listLayers()[0].name).toBe('Base');
    engine.redo();
    engine.load(engine.serialize());
    expect(engine.listLayers()[0].name).toBe('Core');
  });

  it('setLayerVisible writes visible="0", undoes and round-trips', () => {
    load();
    const id = engine.addLayer('Two');
    engine.setLayerVisible(id, false);
    expect(engine.listLayers()[1].visible).toBe(false);
    expect(engine.serialize()).toContain('visible="0"');
    engine.setLayerVisible(id, true);
    expect(engine.serialize()).not.toContain('visible="0"');
    engine.undo();
    expect(engine.listLayers()[1].visible).toBe(false);
    engine.load(engine.serialize());
    expect(engine.listLayers()[1].visible).toBe(false);
  });

  it('setLayerLocked writes style locked=1 on the layer, undoes and round-trips', () => {
    load();
    engine.setLayerLocked('1', true);
    expect(cells().get('1')!.style).toMatchObject({ locked: '1' });
    engine.setLayerLocked('1', false);
    expect(cells().get('1')!.style.locked).toBeUndefined();
    engine.undo();
    expect(engine.listLayers()[0].locked).toBe(true);
    engine.load(engine.serialize());
    expect(engine.listLayers()[0].locked).toBe(true);
  });

  it('a locked or hidden layer makes its cells unselectable and clears them from the selection', () => {
    load();
    engine.select(['a', 'b']);
    engine.setLayerLocked('1', true);
    expect(engine.selectionIds()).toEqual([]);
    engine.select(['a']);
    expect(engine.selectionIds()).toEqual([]);
    engine.setLayerLocked('1', false);
    engine.select(['a']);
    expect(engine.selectionIds()).toEqual(['a']);
    engine.setLayerVisible('1', false);
    expect(engine.selectionIds()).toEqual([]);
    engine.select(['a']);
    expect(engine.selectionIds()).toEqual([]);
  });

  it('new shapes go into the active layer', () => {
    load();
    const id = engine.addLayer('Two');
    const s = engine.addShape('rectangle', { x: 0, y: 0 })!;
    expect(cells().get(s)!.parent).toBe(id);
    engine.setActiveLayer('1');
    const t = engine.addShape('ellipse', { x: 0, y: 0 })!;
    expect(cells().get(t)!.parent).toBe('1');
    expect(() => engine.setActiveLayer('nope')).toThrow();
  });

  it('removeLayer refuses the last layer and a non-empty one, and removes an empty one (undoable)', () => {
    load();
    expect(engine.removeLayer('1')).toEqual({ ok: false, reason: 'last' });
    const id = engine.addLayer('Two');
    expect(engine.removeLayer('1')).toEqual({ ok: false, reason: 'not-empty' });
    expect(engine.listLayers()).toHaveLength(2);
    expect(engine.removeLayer(id)).toEqual({ ok: true });
    expect(engine.listLayers()).toHaveLength(1);
    expect(engine.activeLayerId()).toBe('1');
    engine.undo();
    expect(engine.listLayers()).toHaveLength(2);
    expect(() => engine.removeLayer('nope')).toThrow();
  });

  it('moveSelectionToLayer moves cells, keeps absolute positions of grouped cells, one undo step', () => {
    load();
    const two = engine.addLayer('Two');
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!; // a and b are now relative to the group
    engine.select(['a']); // move one child out of its group and into layer Two
    engine.moveSelectionToLayer(two);
    let c = cells();
    expect(c.get('a')).toMatchObject({ parent: two, geometry: { x: 100, y: 100 } });
    expect(c.get('b')!.parent).toBe(g);
    engine.undo();
    c = cells();
    expect(c.get('a')).toMatchObject({ parent: g, geometry: { x: 10, y: 10 } });
    engine.redo();
    engine.select([g]);
    engine.moveSelectionToLayer(two); // moving the group carries its remaining child
    expect(cells().get(g)!.parent).toBe(two);
    expect(cells().get('b')!.parent).toBe(g);
    engine.load(engine.serialize());
    expect(cells().get(g)!.parent).toBe(two);
  });

  it('moving to the cells own layer is a no-op; moving to a hidden or locked layer is refused and changes nothing', () => {
    load();
    engine.select(['a']);
    expect(engine.moveSelectionToLayer('1')).toEqual({ ok: true });
    expect(engine.canUndo()).toBe(false);
    const two = engine.addLayer('Two');
    engine.setActiveLayer('1');
    engine.setLayerVisible(two, false);
    engine.select(['a']);
    expect(engine.moveSelectionToLayer(two)).toEqual({ ok: false, reason: 'hidden' });
    expect(engine.selectionIds()).toEqual(['a']);
    expect(cells().get('a')!.parent).toBe('1');
    engine.setLayerVisible(two, true);
    engine.setLayerLocked(two, true);
    expect(engine.moveSelectionToLayer(two)).toEqual({ ok: false, reason: 'locked' });
    expect(cells().get('a')!.parent).toBe('1');
  });

  it('setActiveLayer refuses a locked or hidden layer', () => {
    load();
    const two = engine.addLayer('Two');
    engine.setLayerLocked(two, true);
    expect(engine.setActiveLayer(two)).toBe(false);
    expect(engine.activeLayerId()).toBe('1');
    engine.setLayerLocked(two, false);
    engine.setLayerVisible(two, false);
    expect(engine.setActiveLayer(two)).toBe(false);
    engine.setLayerVisible(two, true);
    expect(engine.setActiveLayer(two)).toBe(true);
    expect(engine.activeLayerId()).toBe(two);
  });

  it('locking or hiding the active layer hands the role to the first usable layer, and the store follows', () => {
    load();
    const two = engine.addLayer('Two'); // active
    engine.setLayerLocked(two, true);
    expect(engine.activeLayerId()).toBe('1');
    engine.setLayerLocked(two, false);
    expect(engine.activeLayerId()).toBe('1'); // does not snap back
    engine.setActiveLayer(two);
    engine.setLayerVisible(two, false);
    expect(engine.activeLayerId()).toBe('1');
  });

  it('hiding the last usable layer behaves like locking it: creation is refused, and un-hiding restores it', () => {
    load();
    const two = engine.addLayer('Two'); // active
    engine.setLayerLocked('1', true);
    engine.setLayerVisible(two, false);
    const before = engine.serialize();
    expect(engine.addShape('rectangle')).toBeNull();
    expect(engine.addIcon({ id: 'x', label: 'X', category: 'Network', tags: [], svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' })).toBeNull();
    expect(engine.serialize()).toBe(before);
    expect(engine.setActiveLayer(two)).toBe(false);
    engine.setLayerVisible(two, true);
    expect(engine.activeLayerId()).toBe(two);
    expect(engine.addShape('rectangle')).not.toBeNull();
  });

  it('with no usable layer left, addShape returns null and creates nothing', () => {
    load();
    engine.setLayerLocked('1', true);
    const before = engine.serialize();
    expect(engine.addShape('rectangle')).toBeNull();
    expect(engine.serialize()).toBe(before);
    engine.setLayerLocked('1', false);
    expect(engine.addShape('rectangle')).not.toBeNull();
  });

  it('canUngroupSelection: false for plain shapes, true for a group or a child of one', () => {
    load();
    engine.select(['a']);
    expect(engine.canUngroupSelection()).toBe(false);
    engine.select(['a', 'b']);
    const g = engine.groupSelection()!;
    expect(engine.canUngroupSelection()).toBe(true);
    engine.select(['a']);
    expect(engine.canUngroupSelection()).toBe(true);
    engine.select([g]);
    engine.ungroupSelection();
    expect(engine.canUngroupSelection()).toBe(false); // released a and b are plain shapes
  });

  it('getCells flags cells of a hidden layer; the schedule leaves out their edges', () => {
    load();
    const two = engine.addLayer('Two');
    engine.select(['e']);
    expect(buildSchedule(engine.getCells())).toHaveLength(1);
    engine.moveSelectionToLayer(two);
    engine.setLayerVisible(two, false);
    const info = engine.getCells();
    expect(info.find((c) => c.id === 'e')!.hidden).toBe(true);
    expect(info.find((c) => c.id === 'a')!.hidden).toBeUndefined();
    expect(buildSchedule(info)).toHaveLength(0);
  });

  it('getCells names the layer each cell is on, also inside a group', () => {
    engine = new MaxGraphEngine();
    engine.load(
      MODEL.replace(
        '</root>',
        `<mxCell id="L2" value="Two" parent="0"/><mxCell id="g" style="group;" vertex="1" parent="L2"><mxGeometry x="0" y="300" width="200" height="100" as="geometry"/></mxCell>
<mxCell id="c" value="C" vertex="1" parent="g"><mxGeometry x="10" y="10" width="40" height="20" as="geometry"/></mxCell></root>`,
      ),
    );
    const layerOf = Object.fromEntries(engine.getCells().map((c) => [c.id, c.layer]));
    expect(layerOf).toEqual({ a: '1', b: '1', e: '1', g: 'L2', c: 'L2' });
    expect(engine.getCells().find((x) => x.id === 'c')!.parent).toBe('g');
    expect(engine.getCells().find((x) => x.id === 'g')!.parent).toBe('L2');
  });

  it('exportSvg leaves out hidden layers', () => {
    load();
    const full = engine.exportSvg()!;
    expect(full.svg).toContain('>A<');
    const two = engine.addLayer('Two');
    engine.select(['a']);
    engine.moveSelectionToLayer(two);
    engine.setLayerVisible(two, false);
    const partial = engine.exportSvg()!;
    expect(partial.svg).not.toContain('>A<');
    expect(partial.svg).toContain('>B<');
  });
});
