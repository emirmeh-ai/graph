import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf } from '../src/export/pdf';
import { buildSchedule } from '../src/schedule/schedule';
import type { CellInfo } from '../src/engine/DiagramEngine';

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

  it('wraps a very long note instead of cutting it off', async () => {
    const rows = buildSchedule(cells(1));
    const [text] = await read(await buildPdf({ title: 'Wrap', diagram: null, schedule: rows }));
    expect(text.match(/x/g)!.length).toBeGreaterThanOrEqual(200);
  });

  // The diagram page goes through svg2pdf, which needs real layout (getBBox, canvas) that jsdom lacks,
  // so it is checked in a browser, not here. See docs/decisions/p1b-status.md.
});
