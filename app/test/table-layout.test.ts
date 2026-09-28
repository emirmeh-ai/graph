import { describe, expect, it } from 'vitest';
import { layoutTable, type Measure, type TableOptions } from '../src/export/table-layout';

// 1 mm per character, wrap on spaces then hard-break.
const measure: Measure = {
  width: (t) => t.length,
  wrap: (t, max) => {
    if (!t) return [''];
    const out: string[] = [];
    let line = '';
    for (const word of t.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (next.length <= max) line = next;
      else {
        if (line) out.push(line);
        let rest = word;
        while (rest.length > max) {
          out.push(rest.slice(0, max));
          rest = rest.slice(max);
        }
        line = rest;
      }
    }
    out.push(line);
    return out;
  },
};

const opt: TableOptions = {
  width: 100,
  firstPageHeight: 30,
  pageHeight: 50,
  lineHeight: 4,
  cellPadding: 1,
  minColumn: 5,
  maxColumn: 60,
};
const cols = [{ label: 'A' }, { label: 'B' }];

describe('layoutTable', () => {
  it('scales column widths to the page width', () => {
    const t = layoutTable(cols, [['aaaa', 'bbbbbbbb']], measure, opt);
    expect(t.columnWidths.reduce((a, b) => a + b, 0)).toBeCloseTo(100);
    expect(t.columnWidths[1]).toBeGreaterThan(t.columnWidths[0]);
  });

  it('puts every row on some page, in order, exactly once', () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`r${i}`, `value ${i}`]);
    const t = layoutTable(cols, rows, measure, opt);
    expect(t.pages.flat().map((r) => r.index)).toEqual(rows.map((_, i) => i));
    expect(t.pages.length).toBeGreaterThan(1);
  });

  it('respects the page height, with a shorter first page', () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`r${i}`, 'x']);
    const t = layoutTable(cols, rows, measure, opt);
    t.pages.forEach((page, p) => {
      const used = t.headerHeight + page.reduce((n, r) => n + r.height, 0);
      expect(used).toBeLessThanOrEqual(p === 0 ? opt.firstPageHeight : opt.pageHeight);
    });
  });

  it('wraps long text into extra lines instead of dropping it', () => {
    const long = Array(8).fill('one two three four five six seven eight nine ten').join(' ');
    const t = layoutTable(cols, [[long, 'x']], measure, opt);
    const cell = t.pages[0][0].lines[0];
    expect(cell.length).toBeGreaterThan(1);
    expect(cell.join(' ')).toBe(long);
    expect(t.pages[0][0].height).toBeGreaterThan(opt.lineHeight + 2);
  });

  it('never loops forever on a row taller than a page: it gets its own page', () => {
    const huge = Array.from({ length: 80 }, (_, i) => `w${i}`).join(' ');
    const t = layoutTable(cols, [['a', 'b'], [huge, 'c'], ['d', 'e']], measure, opt);
    expect(t.pages.flat().map((r) => r.index)).toEqual([0, 1, 2]);
  });

  it('handles an empty table and missing cells', () => {
    expect(layoutTable(cols, [], measure, opt).pages).toEqual([[]]);
    const t = layoutTable(cols, [['only-first']], measure, opt);
    expect(t.pages[0][0].lines[1]).toEqual(['']);
  });
});
