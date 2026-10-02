/**
 * Splits a table into pages. Pure (text measuring is injected) so it can be tested without a PDF.
 * Cells wrap instead of truncating: a cable schedule must not silently lose text.
 */

export interface TableColumn {
  label: string;
  /** Cap for this column's ideal width in mm (overrides `maxColumn` when smaller). */
  maxWidth?: number;
}

export interface Measure {
  /** Width of `text` in mm at the table font size. */
  width(text: string): number;
  /** Wraps `text` to lines no wider than `maxWidth` mm. Always returns at least one line. */
  wrap(text: string, maxWidth: number): string[];
}

export interface LaidOutRow {
  index: number;
  lines: string[][];
  height: number;
}

export interface LaidOutTable {
  columnWidths: number[];
  headerHeight: number;
  headerLines: string[][];
  pages: LaidOutRow[][];
}

export interface TableOptions {
  /** Usable width in mm. */
  width: number;
  /** Usable height for the first page's table in mm (a title may take space above it). */
  firstPageHeight: number;
  /** Usable height for later pages in mm. */
  pageHeight: number;
  lineHeight: number;
  cellPadding: number;
  minColumn: number;
  maxColumn: number;
}

export function layoutTable(columns: TableColumn[], rows: string[][], measure: Measure, opt: TableOptions): LaidOutTable {
  const pad = opt.cellPadding * 2;
  // Ideal width: the widest cell (header included), clamped. Then scale everything to the page width.
  const ideal = columns.map((c, i) => {
    const widest = Math.max(measure.width(c.label), ...rows.map((r) => measure.width(r[i] ?? '')));
    return Math.min(c.maxWidth ?? opt.maxColumn, opt.maxColumn, Math.max(opt.minColumn, widest + pad));
  });
  const total = ideal.reduce((a, b) => a + b, 0);
  const factor = opt.width / total;
  const columnWidths = ideal.map((w) => w * factor);

  const cellLines = (text: string, i: number) => measure.wrap(text, Math.max(1, columnWidths[i] - pad));
  const rowHeight = (lines: string[][]) => Math.max(...lines.map((l) => l.length)) * opt.lineHeight + pad;

  const headerLines = columns.map((c, i) => cellLines(c.label, i));
  const headerHeight = rowHeight(headerLines);

  const pages: LaidOutRow[][] = [[]];
  let used = headerHeight;
  let limit = opt.firstPageHeight;
  rows.forEach((row, index) => {
    const lines = columns.map((_, i) => cellLines(row[i] ?? '', i));
    const height = rowHeight(lines);
    const current = pages[pages.length - 1];
    // A row that does not fit starts the next page (unless the page is still empty, so it always advances).
    if (used + height > limit && current.length > 0) {
      pages.push([]);
      used = headerHeight;
      limit = opt.pageHeight;
    }
    pages[pages.length - 1].push({ index, lines, height });
    used += height;
  });
  return { columnWidths, headerHeight, headerLines, pages };
}
