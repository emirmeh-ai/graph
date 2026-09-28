import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { EngineEvent } from '../src/engine/DiagramEngine';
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
    const rect = engine.addShape('rectangle', { x: 13, y: 27 });
    const ell = engine.addShape('ellipse', { x: 300, y: 300 });
    const c = cells(engine);
    expect(c.get(rect)!.geometry).toEqual({ x: 10, y: 30, width: 120, height: 60 }); // snapped to the 10px grid
    expect(c.get(ell)!.style).toMatchObject({ shape: 'ellipse', perimeter: 'ellipsePerimeter' });
    expect(c.get(rect)!.vertex).toBe(true);
  });

  it('writes style flags as 1/0, not true/false', () => {
    engine = new MaxGraphEngine();
    const id = engine.addShape('rounded', { x: 0, y: 0 });
    expect(cells(engine).get(id)!.style).toMatchObject({ rounded: '1', html: '1' });
    expect(engine.serialize()).not.toMatch(/=(true|false)/);
  });

  it('selects the new shape and deletes it, with undo and redo', () => {
    engine = new MaxGraphEngine();
    const id = engine.addShape('diamond', { x: 0, y: 0 });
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
});
