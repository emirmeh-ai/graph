import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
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
          // Light keeps the plain default (black); dark picks black or white by fill luminance.
          if (theme === 'light') expect(font).toBe('#000000');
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
