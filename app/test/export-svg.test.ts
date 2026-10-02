import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';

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

  it('draws the badge as rect + plain text after the cells, light palette, in the translated space', () => {
    const svg = make('10 Gbps').exportSvg()!.svg;
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const g = doc.querySelector('g[data-speed-badges]')!;
    expect(g).not.toBeNull();
    expect(g.getAttribute('transform')).toMatch(/^translate\(-?\d+ -?\d+\)$/);
    expect(g.querySelector('text')!.textContent).toBe('10 Gbps');
    expect(g.querySelector('rect')!.getAttribute('fill')).toBe('#ffffff');
    expect(g.querySelector('text')!.getAttribute('fill')).toBe('#000000');
    expect(doc.documentElement.lastElementChild).toBe(g);
    expect(svg).not.toContain('foreignObject');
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
