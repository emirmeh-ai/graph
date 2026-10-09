import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';
import { contrastRatio } from '../src/anim/contrast';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const fixture = (n: string) => readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8');

describe('exportSvg (headless)', () => {
  it('is null for an empty diagram', () => {
    engine = new MaxGraphEngine();
    expect(engine.exportSvg()).toBeNull();
  });

  it('exports a diagram', async () => {
    engine = new MaxGraphEngine();
    await openDocument(engine, fixture('network-branch.drawio'));
    const out = engine.exportSvg();
    expect(out).not.toBeNull();
  });
});

describe('exportSvg line hops', () => {
  it('draws a hop (quadratic command) where an edge with jumpStyle=arc crosses an earlier edge', () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="300" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="c" vertex="1" parent="1"><mxGeometry x="150" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="d" vertex="1" parent="1"><mxGeometry x="150" y="220" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="v" style="jumpStyle=arc;jumpSize=6;" edge="1" parent="1" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="h" style="jumpStyle=arc;jumpSize=6;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    const svg = engine.exportSvg()!.svg;
    expect(svg).toMatch(/ Q /);
  });
});

describe('exportSvg theme', () => {
  const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="Router A" style="whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="0" y="100" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="Switch B" style="ellipse;html=1;" vertex="1" parent="1"><mxGeometry x="300" y="100" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="e" value="uplink" style="html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

  it('uses the light palette in the dark theme: same output as the light theme, labels present, theme kept on screen', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(xml);
    const light = engine.exportSvg()!.svg;
    engine.setTheme('dark');
    const bg = container.style.background;
    const dark = engine.exportSvg()!.svg;
    expect(dark).toBe(light);
    for (const label of ['Router A', 'Switch B', 'uplink']) expect(dark).toContain(label);
    expect(dark).toContain('stroke="#000000"');
    for (const darkColour of ['#1f2937', '#9ca3af', '#e5e7eb', '#111827']) expect(dark).not.toContain(darkColour);
    expect(container.style.background).toBe(bg); // the canvas stays dark after the export
  });
});

describe('exportSvg link-speed badges', () => {
  const model = (speed: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="html=1;" vertex="1" parent="1"><mxGeometry x="0" y="100" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="html=1;" vertex="1" parent="1"><mxGeometry x="400" y="100" width="80" height="60" as="geometry"/></mxCell>
<object label="" link_speed="${speed}" id="e"><mxCell style="html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></object>
</root></mxGraphModel>`;
  const make = (speed: string, withContainer = true) => {
    engine = new MaxGraphEngine(withContainer ? { container: document.body.appendChild(document.createElement('div')) } : {});
    engine.load(model(speed));
    return engine;
  };

  it('draws the badge as plain text (no rect) with a white halo after the cells, light palette, in the translated space', () => {
    const svg = make('10 Gbps').exportSvg()!.svg;
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const g = doc.querySelector('g[data-speed-badges]')!;
    expect(g).not.toBeNull();
    expect(g.getAttribute('transform')).toMatch(/^translate\(-?\d+ -?\d+\)$/);
    expect(g.querySelector('text')!.textContent).toBe('10 Gbps');
    expect(g.querySelector('rect')).toBeNull();
    const t = g.querySelector('text')!;
    expect(t.getAttribute('stroke')).toBe('#ffffff');
    expect(t.getAttribute('paint-order')).toBe('stroke');
    expect(t.getAttribute('font-family')).toContain('monospace');
    const fill = t.getAttribute('fill')!;
    expect(fill).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(fill, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(doc.documentElement.lastElementChild).toBe(g);
    expect(svg).not.toContain('foreignObject');
  });

  it('colours the text with the flow colour (light palette result), also while the canvas is dark', () => {
    const e = make('10 Gbps');
    e.updateAttributes([{ id: 'e', attrs: { anim_flow_f1: 'color=#ffff00;speed=80;dir=forward;style=particle;offset=0' } }]);
    const read = () => new DOMParser().parseFromString(e.exportSvg()!.svg, 'image/svg+xml').querySelector('g[data-speed-badges] text')!.getAttribute('fill')!;
    const light = read();
    expect(light).not.toBe('#ffff00');
    expect(contrastRatio(light, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    e.setTheme('dark');
    expect(read()).toBe(light);
  });

  it('works headless (no canvas) and in the dark theme with the same output', () => {
    const headless = make('1 Gbps', false).exportSvg()!.svg;
    expect(headless).toContain('1 Gbps');
    const container = document.body.appendChild(document.createElement('div'));
    engine.destroy();
    engine = new MaxGraphEngine({ container });
    engine.load(model('1 Gbps'));
    const light = engine.exportSvg()!.svg;
    engine.setTheme('dark');
    const dark = engine.exportSvg()!.svg;
    expect(dark).toBe(light);
    expect(dark).not.toContain('#111827');
    expect(dark).not.toContain('#e5e7eb');
  });

  it('leaves the badge out when the toggle is off, and back in when it is on again', () => {
    const e = make('10 Gbps');
    e.setSpeedBadgesVisible(false);
    expect(e.exportSvg()!.svg).not.toContain('10 Gbps');
    expect(e.exportSvg()!.svg).not.toContain('data-speed-badges');
    e.setSpeedBadgesVisible(true);
    expect(e.exportSvg()!.svg).toContain('10 Gbps');
  });

  it('adds nothing for a diagram without link speeds', () => {
    const e = make('');
    expect(e.exportSvg()!.svg).not.toContain('data-speed-badges');
  });

  it('escapes a hostile value: it is text in the SVG, never an element', () => {
    const svg = make('&lt;img src=x onerror=alert(1)&gt;').exportSvg()!.svg;
    expect(svg).not.toContain('<img');
    expect(svg).toContain('&lt;img src=x onerror=alert(1)&gt;');
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('g[data-speed-badges] text')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('shows the on-canvas badge layer in the host group and follows the toggle', () => {
    const e = make('25 Gbps');
    const host = e.overlayHost()!;
    expect(host.querySelector('g[data-speed-badges]')).not.toBeNull();
    e.setSpeedBadgesVisible(false);
    expect(host.querySelector('g[data-speed-badges] text')).toBeNull();
  });
});

describe('exportSvg edge label pill', () => {
  it('draws a white rounded rect with the light border under the label, also while the canvas is dark', () => {
    const e = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    e.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="html=1;" vertex="1" parent="1"><mxGeometry x="0" y="100" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="html=1;" vertex="1" parent="1"><mxGeometry x="300" y="100" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="e" value="SPRAT-2" style="html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    e.setTheme('dark');
    const doc = new DOMParser().parseFromString(e.exportSvg()!.svg, 'image/svg+xml');
    const rect = [...doc.querySelectorAll('rect')].find((r) => r.getAttribute('stroke') === '#e1e6ee')!;
    expect(rect.getAttribute('fill')).toBe('#ffffff');
    expect(rect.getAttribute('rx')).toBe('4');
    e.destroy();
  });
});

describe('exportSvg under zoom and pan', () => {
  const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="100" y="100" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="400" y="300" width="120" height="60" as="geometry"/></mxCell>
</root></mxGraphModel>`;

  // Regression: the canvas translate was given in output pixels but applied before the shapes' own scale, so any view scale
  // other than 1 shifted the content (cropping it at the right and bottom).
  it('puts the content at the same place, inside the viewBox, whatever the view scale and translate', () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load(xml);
    const view = (engine as unknown as { graph: { getView(): { scaleAndTranslate(s: number, x: number, y: number): void } } }).graph.getView();
    const rects = (svg: string) =>
      [...svg.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1, 5).map(Number) as [number, number, number, number]);
    const margin = 10;
    for (const [scale, tx, ty] of [[1, 0, 0], [1, 50, 30], [2, 0, 0], [2, 50, 30], [0.5, 120, -40], [1.5, -30, 80]] as const) {
      view.scaleAndTranslate(scale, tx, ty);
      const out = engine.exportSvg(margin)!;
      const [a, b] = rects(out.svg);
      const tol = 1.5 / scale; // the canvas translate is floored to whole output pixels
      // In diagram units (viewBox px / scale) the first shape sits one margin in from the corner, the second keeps its distance.
      expect(Math.abs(a![0] / scale - margin)).toBeLessThanOrEqual(tol);
      expect(Math.abs(a![1] / scale - margin)).toBeLessThanOrEqual(tol);
      expect(Math.abs((b![0] - a![0]) / scale - 300)).toBeLessThanOrEqual(tol);
      expect(Math.abs((b![1] - a![1]) / scale - 200)).toBeLessThanOrEqual(tol);
      // Fully inside the viewBox (width/height are the svg's displayed size, the viewBox is scale times that).
      expect(b![0] + b![2] + margin * scale - 1).toBeLessThanOrEqual(out.width * scale + 1);
      expect(b![1] + b![3] + margin * scale - 1).toBeLessThanOrEqual(out.height * scale + 1);
    }
  });
});
