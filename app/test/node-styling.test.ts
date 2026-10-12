import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { BRANCHES, FILL_TINT, NODE_COLORS, PROTOCOLS, branchOf, branchPatch, nodeColorOf, nodeColorPatch, recolorIconImage, shapeOf, shapePatch, tint } from '../src/ui/styling';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;rounded=0;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="f" style="edgeStyle=orthogonalEdgeStyle;rounded=0;" edge="1" parent="1" source="b" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

const cell = (id: string) => normalize(engine.serialize()).get(id)!;
const info = (id: string) => engine.getCells().find((c) => c.id === id)!;
const load = () => {
  engine = new MaxGraphEngine();
  engine.load(MODEL);
};

describe('styling helpers', () => {
  it('offers the nine accent colors', () => {
    expect(NODE_COLORS).toHaveLength(9);
    expect(NODE_COLORS[0]).toBe('#22d3ee');
  });

  it('tint mixes toward white and keeps white as white', () => {
    expect(tint('#000000', 0.15)).toBe('#262626');
    expect(tint('#ffffff', 0.15)).toBe('#ffffff');
  });

  it('node color patch sets a tinted fill and a full-color stroke', () => {
    expect(nodeColorPatch('#22d3ee')).toEqual({ fillColor: tint('#22d3ee', FILL_TINT), strokeColor: '#22d3ee', fontColor: null });
  });

  it('recolors the tile of a built-in icon image and leaves other art alone', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="48" height="48" rx="11" fill="#2f6fed"/></svg>';
    const uri = `data:image/svg+xml,${btoa(svg)}`;
    const out = recolorIconImage(uri, '#f472b6')!;
    expect(atob(out.slice('data:image/svg+xml,'.length))).toContain('fill="#f472b6"');
    expect(recolorIconImage(`data:image/svg+xml,${btoa('<svg/>')}`, '#f472b6')).toBeNull();
    expect(recolorIconImage('https://x/y.png', '#f472b6')).toBeNull();
    expect(recolorIconImage(undefined, '#f472b6')).toBeNull();
  });

  it('icon nodes (shape=image) get the tile recolored, or a background and border for other art', () => {
    const svg = '<svg><rect width="48" height="48" rx="11" fill="#2f6fed"/></svg>';
    const built = nodeColorPatch('#f472b6', { shape: 'image', image: `data:image/svg+xml,${btoa(svg)}` });
    expect(built.image).toBeTruthy();
    expect(built).not.toHaveProperty('imageBackground');
    const other = nodeColorPatch('#f472b6', { shape: 'image', image: 'https://x/y.png' });
    expect(other).toMatchObject({ imageBorder: '#f472b6', imageBackground: tint('#f472b6', FILL_TINT) });
    expect(nodeColorPatch('#f472b6')).not.toHaveProperty('imageBorder');
    expect(nodeColorOf({ shape: 'image', imageBorder: '#f472b6', strokeColor: '#000000' })).toBe('#f472b6');
  });

  it('shape patch clears the keys of the old shape', () => {
    const p = shapePatch('ellipse');
    expect(p.shape).toBe('ellipse');
    expect(p.perimeter).toBe('ellipsePerimeter');
    expect(shapePatch('rectangle')).toMatchObject({ shape: null, perimeter: null, rounded: null });
    expect(shapePatch('rounded')).toMatchObject({ shape: null, rounded: 1 });
  });

  it('branch patch colors success and error and restores the connector type look on none', () => {
    expect(branchPatch('success', null)).toEqual({ strokeColor: BRANCHES.success });
    expect(branchPatch('error', 'wan')).toEqual({ strokeColor: BRANCHES.error });
    expect(branchPatch('none', null)).toEqual({ strokeColor: null });
    expect(branchPatch('none', 'copper')).toMatchObject({ strokeColor: '#2e7d32' });
  });

  it('shapeOf reports shapes the panel does not offer as other', () => {
    expect(shapeOf({ shape: 'note' })).toBe('other');
    expect(shapeOf({ shape: 'rhombus' })).toBe('diamond');
    expect(shapeOf({ rounded: '1' })).toBe('rounded');
    expect(shapeOf(undefined)).toBe('rectangle');
  });

  it('branchOf is null for a custom stroke so None stays clickable', () => {
    expect(branchOf(undefined, null)).toBe('none');
    expect(branchOf({ strokeColor: '#2e7d32' }, 'copper')).toBe('none');
    expect(branchOf({ strokeColor: BRANCHES.error }, null)).toBe('error');
    expect(branchOf({ strokeColor: PROTOCOLS[0].color }, 'copper')).toBeNull();
  });

  it('protocols carry a label and a stroke color', () => {
    expect(PROTOCOLS.map((p) => p.label)).toEqual(['HTTPS', 'HTTP', 'gRPC', 'SQL', 'Event', 'Success', 'Error']);
    for (const p of PROTOCOLS) expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('engine.styleSelection', () => {
  it('styles selected vertices only and leaves other cells alone', () => {
    load();
    engine.select(['a']);
    engine.styleSelection(nodeColorPatch('#22d3ee'), 'vertex');
    expect(cell('a').style).toMatchObject({ strokeColor: '#22d3ee', rounded: '1' });
    expect(cell('a').style.fillColor).toBe(tint('#22d3ee', FILL_TINT));
    expect(cell('b').style.strokeColor).toBeUndefined();
  });

  it('ignores cells of the other kind', () => {
    load();
    engine.select(['a', 'e']);
    engine.styleSelection({ strokeColor: '#ff0000' }, 'vertex');
    expect(cell('a').style.strokeColor).toBe('#ff0000');
    expect(cell('e').style.strokeColor).toBeUndefined();
  });

  it('null removes a key and numbers are written as text', () => {
    load();
    engine.select(['a']);
    engine.styleSelection({ strokeWidth: 3 }, 'vertex');
    expect(cell('a').style.strokeWidth).toBe('3');
    engine.styleSelection({ rounded: null }, 'vertex');
    expect(cell('a').style.rounded).toBeUndefined();
  });

  it('changes the shape and its perimeter together', () => {
    load();
    engine.select(['a']);
    engine.styleSelection(shapePatch('ellipse'), 'vertex');
    expect(cell('a').style).toMatchObject({ shape: 'ellipse', perimeter: 'ellipsePerimeter' });
    engine.styleSelection(shapePatch('rectangle'), 'vertex');
    expect(cell('a').style.shape).toBeUndefined();
  });

  it('applies a branch color to edges and sets the label in the same call', () => {
    load();
    engine.select(['e']);
    engine.styleSelection({ strokeColor: BRANCHES.success }, 'edge', { label: 'HTTPS' });
    expect(cell('e').style.strokeColor).toBe(BRANCHES.success);
    expect(info('e').label).toBe('HTTPS');
    expect(cell('f').style.strokeColor).toBeUndefined();
  });

  it('is one undo step', () => {
    load();
    engine.select(['a', 'b']);
    engine.styleSelection(nodeColorPatch('#f472b6'), 'vertex');
    engine.undo();
    expect(cell('a').style.strokeColor).toBeUndefined();
    expect(cell('b').style.strokeColor).toBeUndefined();
  });

  it('a patch that changes nothing adds no undo step', () => {
    load();
    engine.select(['a']);
    engine.styleSelection({ rounded: 1 }, 'vertex');
    expect(engine.canUndo()).toBe(false);
  });

  it('exposes the style on getCells for the panel', () => {
    load();
    engine.select(['a']);
    engine.styleSelection({ strokeColor: '#22d3ee' }, 'vertex');
    expect(info('a').style?.strokeColor).toBe('#22d3ee');
  });
});

describe('setEdgePreset selection-only', () => {
  it('changes the selected edge without changing the default for new edges', () => {
    load();
    engine.select(['e']);
    engine.setEdgePreset('straight', { selectionOnly: true });
    expect(cell('e').style.edgeStyle).toBeUndefined();
    expect(cell('f').style.edgeStyle).toBe('orthogonalEdgeStyle');
  });
});
