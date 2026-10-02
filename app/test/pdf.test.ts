import { afterEach, describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf } from '../src/export/pdf';
import { buildSchedule } from '../src/schedule/schedule';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';

let engine: MaxGraphEngine | undefined;
afterEach(() => engine?.destroy());

async function read(blob: Blob) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  return pages;
}

const cells = (n: number): CellInfo[] => [
  { id: 'a', kind: 'vertex', label: 'core-1', attrs: { hostname: 'core-1' } },
  { id: 'b', kind: 'vertex', label: 'access-1', attrs: {} },
  ...Array.from({ length: n }, (_, i): CellInfo => ({
    id: `e${i}`,
    kind: 'edge',
    label: '',
    source: 'a',
    target: 'b',
    attrs: { cable_id: `C-${String(i + 1).padStart(3, '0')}`, port_a: `Te1/0/${i}`, notes: i === 0 ? 'x '.repeat(200) : '' },
  })),
];


describe('buildPdf Speed column', () => {
  it('prints the Speed header and the speed values with 16 columns, and never drops them', async () => {
    const base = cells(3).map((c) => (c.id === 'e0' ? { ...c, attrs: { ...c.attrs, link_speed: '100 Gbps', connector_type: 'fibre' } } : c));
    const rows = buildSchedule(base);
    const [page] = await read(await buildPdf({ title: 'Speeds', diagram: null, schedule: rows }));
    expect(page).toContain('Speed');
    expect(page).toContain('100 Gbps');
    expect(page).toContain('Connector');
  });
});

describe('buildPdf', () => {
  it('schedule only: one page for a short schedule, every value present', async () => {
    const rows = buildSchedule(cells(5));
    const blob = await buildPdf({ title: 'Test net', diagram: null, schedule: rows });
    expect(blob.type).toBe('application/pdf');
    const pages = await read(blob);
    expect(pages).toHaveLength(1);
    for (const r of rows) {
      expect(pages[0]).toContain(r.cableId);
      expect(pages[0]).toContain(r.fromPort);
    }
    expect(pages[0]).toContain('Cable schedule: Test net');
    expect(pages[0]).toContain('1 / 1');
  });

  it('a long schedule spans pages, keeps the header on each, and loses no row', async () => {
    const rows = buildSchedule(cells(120));
    const pages = await read(await buildPdf({ title: 'Big', diagram: null, schedule: rows }));
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((text, i) => {
      expect(text).toContain('Cable ID');
      expect(text).toContain(`${i + 1} / ${pages.length}`);
    });
    const all = pages.join(' ');
    for (const r of rows) expect(all).toContain(r.cableId);
  });

  it('names the scope in the schedule heading when it is not the whole diagram', async () => {
    const rows = buildSchedule(cells(2));
    const [text] = await read(await buildPdf({ title: 'Net', diagram: null, schedule: rows, scheduleNote: 'layer Core' }));
    expect(text).toContain('Cable schedule: Net (layer Core)');
    expect(text).toContain('From role');
  });

  it('wraps a very long note instead of cutting it off', async () => {
    const rows = buildSchedule(cells(1));
    const [text] = await read(await buildPdf({ title: 'Wrap', diagram: null, schedule: rows }));
    expect(text.match(/x/g)!.length).toBeGreaterThanOrEqual(200);
  });

  // The diagram page goes through svg2pdf, which needs real layout (getBBox, canvas) for text that jsdom lacks,
  // so labelled diagrams are checked in a browser. See docs/decisions/p1b-status.md. Unlabelled shapes convert here.
  it('keeps a line hop (jumpStyle=arc) as a curve on the diagram page', async () => {
    const load = (edgeStyle: string) => {
      engine?.destroy();
      engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
      engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="300" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="c" vertex="1" parent="1"><mxGeometry x="150" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="d" vertex="1" parent="1"><mxGeometry x="150" y="250" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="v" style="${edgeStyle}" edge="1" parent="1" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="h" style="${edgeStyle}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
      return engine;
    };
    const curves = async (e: MaxGraphEngine) => {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await (await buildPdf({ title: 'Hop', diagram: e.exportSvg() })).arrayBuffer()) }).promise;
      const ops = await (await doc.getPage(1)).getOperatorList();
      let n = 0;
      ops.fnArray.forEach((fn, i) => {
        if (fn !== pdfjs.OPS.constructPath) return;
        // Path data: an op code (0 moveTo, 1 lineTo, 2 curveTo, 4 closePath) followed by its coordinates.
        const d = Array.from(Object.values((ops.argsArray[i] as unknown[])[1] as ArrayLike<number>[])[0] ?? []);
        for (let k = 0; k < d.length; ) {
          const op = d[k];
          if (op === 2) n++;
          k += 1 + (op === 0 || op === 1 ? 2 : op === 2 ? 6 : op === 3 ? 4 : 0);
        }
      });
      return n;
    };
    expect(await curves(load('jumpStyle=arc;jumpSize=6;'))).toBe(1); // the later edge hops the earlier one, once
    expect(await curves(load(''))).toBe(0); // control: no jumpStyle, no curve
  });
});
