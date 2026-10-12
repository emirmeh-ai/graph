import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABEL_TEXT_LIGHT, MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { autoInk, luminanceOf } from '../src/engine/contentColors';
import { openDocument } from '../src/io/document';
import type { Theme } from '../src/engine/DiagramEngine';
import { normalize } from '@graph/drawio/diff';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const fixture = (n: string) => readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8');

const contrast = (a: string, b: string) => {
  const [x, y] = [luminanceOf(a)!, luminanceOf(b)!].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Rendered style of every vertex/edge, read from the view the way the renderer does. */
function rendered(e: MaxGraphEngine) {
  const g = (e as unknown as { graph: import('@maxgraph/core').Graph }).graph;
  const out = new Map<string, Record<string, unknown>>();
  for (const [id, cell] of Object.entries((g.getDataModel() as unknown as { cells: Record<string, import('@maxgraph/core').Cell> }).cells)) {
    if (cell.isVertex() || cell.isEdge()) out.set(id, g.getCellStyle(cell) as Record<string, unknown>);
  }
  return out;
}

async function load(name: string, theme: Theme) {
  engine = new MaxGraphEngine();
  await openDocument(engine, fixture(name));
  engine.setTheme(theme);
  return { styles: rendered(engine), authored: normalize(engine.serialize()) };
}

describe('dark theme keeps diagram content colours', () => {
  it('picks black or white by fill luminance', () => {
    expect(autoInk('#dae8fc')).toBe('#000000');
    expect(autoInk('#1f2937')).toBe('#ffffff');
    expect(autoInk('none')).toBeNull();
  });

  for (const name of ['cloud-aws.drawio', 'network-datacenter.drawio', 'network-branch.drawio']) {
    it(`${name}: authored fills and strokes are identical in light and dark`, async () => {
      const light = await load(name, 'light');
      const dark = await load(name, 'dark');
      let authoredFills = 0;
      for (const [id, cell] of dark.authored) {
        const s = cell.style as Record<string, string>;
        for (const k of ['fillColor', 'strokeColor', 'fontColor'] as const) {
          if (s[k] !== undefined) {
            if (k === 'fillColor') authoredFills++;
            expect(dark.styles.get(id)![k], `${id} ${k}`).toBe(light.styles.get(id)![k]);
          }
        }
      }
      expect(authoredFills).toBeGreaterThan(0);
    });

    it(`${name}: default label colour on authored fills is readable in both themes`, async () => {
      for (const theme of ['light', 'dark'] as const) {
        const { styles, authored } = await load(name, theme);
        for (const [id, cell] of authored) {
          const s = cell.style as Record<string, string>;
          if (!cell.vertex || !luminanceOf(s.fillColor) || s.fontColor !== undefined) continue;
          const font = styles.get(id)!.fontColor as string;
          // Both themes pick black or white by fill luminance.
          if (theme === 'light') expect(contrast(font, s.fillColor), `${id} ${font} on ${s.fillColor}`).toBeGreaterThanOrEqual(4.5);
          else expect(contrast(font, s.fillColor), `${id} ${font} on ${s.fillColor}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('cloud-aws light fill #dae8fc style cells keep black-on-light contrast in dark', async () => {
    const { styles, authored } = await load('cloud-aws.drawio', 'dark');
    const hit = [...authored].filter(([, c]) => (c.style as Record<string, string>).fillColor?.toLowerCase() === '#dae8fc');
    for (const [id] of hit) expect(contrast(styles.get(id)!.fontColor as string, '#dae8fc')).toBeGreaterThanOrEqual(4.5);
  });

  it('cells without authored colours still take the dark defaults, and fill=none stays unfilled', () => {
    engine = new MaxGraphEngine();
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" style="rounded=1;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
<mxCell id="n" style="fillColor=none;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    engine.setTheme('dark');
    const s = rendered(engine);
    expect(s.get('a')).toMatchObject({ fillColor: '#1f2937', strokeColor: '#9ca3af', fontColor: '#e5e7eb' });
    expect(s.get('n')!.fillColor).toBeUndefined();
  });
});

describe('light theme ink on authored fills', () => {
  const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="dark" value="x" style="fillColor=#1f2937;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
<mxCell id="light" value="x" style="fillColor=#dae8fc;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
<mxCell id="own" value="x" style="fillColor=#1f2937;fontColor=#ff0000;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
<mxCell id="plain" value="x" style="rounded=1;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" edge="1" parent="1" source="dark" target="light"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

  it('authored dark fill with no fontColor gets white ink; light fills stay black; explicit colours win', () => {
    engine = new MaxGraphEngine();
    engine.load(xml);
    const s = rendered(engine);
    expect(s.get('dark')!.fontColor).toBe('#ffffff');
    expect(contrast(s.get('dark')!.fontColor as string, '#1f2937')).toBeGreaterThanOrEqual(4.5);
    expect(s.get('light')!.fontColor).toBe('#000000');
    expect(contrast('#000000', '#dae8fc')).toBeGreaterThanOrEqual(4.5);
    expect(s.get('own')!.fontColor).toBe('#ff0000');
    expect(s.get('plain')!.fontColor).toBe('#000000');
    // Connector labels use the GravelGraph pill ink in the light theme, not plain black.
    expect(s.get('e')!.fontColor).toBe(LABEL_TEXT_LIGHT);
  });

  it('screen ink matches in light and dark for the same authored fill', () => {
    engine = new MaxGraphEngine();
    engine.load(xml);
    const light = rendered(engine).get('dark')!.fontColor;
    engine.setTheme('dark');
    expect(rendered(engine).get('dark')!.fontColor).toBe(light);
  });

  it('getCellStyle stays cheap with 2000 cells (cache per raw style object)', () => {
    engine = new MaxGraphEngine();
    const cells = Array.from({ length: 2000 }, (_, i) =>
      `<mxCell id="v${i}" value="x" style="rounded=1;fillColor=${i % 2 ? '#1f2937' : '#dae8fc'};" vertex="1" parent="1"><mxGeometry x="${(i % 50) * 90}" y="${Math.floor(i / 50) * 50}" width="80" height="40" as="geometry"/></mxCell>`).join('');
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`);
    engine.setTheme('dark');
    const g = (engine as unknown as { graph: import('@maxgraph/core').Graph }).graph;
    const all = Object.values((g.getDataModel() as unknown as { cells: Record<string, import('@maxgraph/core').Cell> }).cells).filter((c) => c.isVertex());
    const run = () => { const t = performance.now(); for (const c of all) g.getCellStyle(c); return performance.now() - t; };
    (engine as unknown as { authoredCache: WeakMap<object, unknown> }).authoredCache = new WeakMap();
    const cold = run();
    const warm = Math.min(run(), run(), run());
    console.log(`getCellStyle x${all.length} dark: cold ${cold.toFixed(1)}ms, warm ${warm.toFixed(1)}ms`);
    expect(all.length).toBe(2000);
    expect(warm).toBeLessThan(cold * 2 + 50);
  }, 120_000);
});
