import { afterEach, describe, expect, it } from 'vitest';
import { Rectangle } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { applyLabelClip } from '../src/engine/overlayClip';
import { SpeedBadgeLayer } from '../src/engine/speedBadgeLayer';

const NS = 'http://www.w3.org/2000/svg';
const xml = (value: string, style: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="html=1;" vertex="1" parent="1"><mxGeometry x="0" y="100" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="html=1;" vertex="1" parent="1"><mxGeometry x="300" y="100" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="e" value="${value}" style="${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

describe('applyLabelClip', () => {
  it('adds an even-odd clip with one hole per rect and removes it when there are none', () => {
    const g = document.createElementNS(NS, 'g');
    applyLabelClip(g, []);
    expect(g.hasAttribute('clip-path')).toBe(false);
    expect(g.querySelector('clipPath')).toBeNull();
    applyLabelClip(g, [{ x: 10, y: 20, w: 50, h: 20 }]);
    const path = g.querySelector('clipPath path')!;
    expect(g.getAttribute('clip-path')).toMatch(/^url\(#label-clip-\d+\)$/);
    expect(path.getAttribute('clip-rule')).toBe('evenodd');
    expect(path.getAttribute('d')).toContain('M10 20h50v20h-50Z');
    applyLabelClip(g, [{ x: 1, y: 2, w: 3, h: 4 }, { x: 5, y: 6, w: 7, h: 8 }]);
    expect(g.querySelectorAll('clipPath')).toHaveLength(1);
    expect(g.querySelector('clipPath path')!.getAttribute('d')).toContain('M5 6h7v8h-7Z');
    applyLabelClip(g, []);
    expect(g.hasAttribute('clip-path')).toBe(false);
    expect(g.querySelector('clipPath')).toBeNull();
  });
});

describe('engine label rects and pill on screen', () => {
  let engine: MaxGraphEngine | undefined;
  afterEach(() => engine?.destroy());
  const make = (value: string, style: string) => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load(xml(value, style));
    return engine;
  };

  it('lists one rect for a labelled edge and none without a label', () => {
    const e = make('SPRAT-2', 'html=1;');
    // jsdom has no layout, so the label measures 0x0; give it the box a browser would.
    const g = (e as unknown as { graph: { getView(): { getState(c: unknown): { text: { boundingBox: Rectangle } } }; } }).graph;
    const edge = (e as unknown as { allEdges(): unknown[] }).allEdges()[0];
    expect(e.labelRects()).toEqual([]);
    g.getView().getState(edge).text.boundingBox = new Rectangle(100, 50, 40, 14);
    const rects = e.labelRects();
    expect(rects).toHaveLength(1);
    expect(rects[0]).toEqual({ x: 100 - 6, y: 50 - 3, w: 40 + 12, h: 14 + 6 });
    engine!.destroy();
    expect(make('', 'html=1;').labelRects()).toEqual([]);
  });

  it('badge layer clips its group by the label rects and drops the clip without labels', () => {
    const host = document.createElementNS(NS, 'g');
    let rects = [{ x: 1, y: 2, w: 30, h: 20 }];
    const layer = new SpeedBadgeLayer(
      { overlayHost: () => host, getCells: () => [], edgePaths: () => [], subscribe: () => () => {}, labelRects: () => rects },
      { zoom: () => 1, theme: () => 'light', dragging: () => false },
    );
    layer.render();
    expect(host.querySelector('[data-speed-badges]')!.getAttribute('clip-path')).toContain('url(#label-clip-');
    rects = [];
    layer.render();
    expect(host.querySelector('[data-speed-badges]')!.hasAttribute('clip-path')).toBe(false);
  });

  it('a label without html=1 gets the padded rounded pill on screen too', () => {
    const e = make('SPRAT-2', 'endArrow=classic;');
    const rect = [...document.querySelectorAll('svg rect')].find((r) => r.getAttribute('stroke') === '#e1e6ee');
    expect(rect?.getAttribute('rx')).toBe('4');
  });
});
