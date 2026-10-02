import type { SvgExport } from '../engine/DiagramEngine';
import { COLUMNS, type ScheduleRow } from '../schedule/schedule';
import { layoutTable, type Measure } from './table-layout';

export interface PdfInput {
  title: string;
  /** Diagram page. Omitted when the diagram is empty. */
  diagram: SvgExport | null;
  /** Schedule pages. Omitted or empty: no schedule pages. */
  schedule?: ScheduleRow[];
  /** Added to the schedule heading, e.g. "layer Core" when the schedule is not the whole diagram. */
  scheduleNote?: string;
}

// A4 landscape, in mm.
const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN = 12;
const TITLE_H = 12;
const FOOTER_H = 6;
const FONT_SIZE = 8;
const LINE_H = 3.6;

/**
 * Page 1: the diagram (vector), scaled down to fit, never up. Then the cable schedule on as many
 * pages as it needs, header repeated. Loaded on demand so jsPDF is not in the editor's first bundle.
 */
export async function buildPdf({ title, diagram, schedule = [], scheduleNote }: PdfInput): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setProperties({ title });
  const heading = (text: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0);
    doc.text(text, MARGIN, MARGIN + 4);
  };

  let first = true;
  if (diagram) {
    const { svg2pdf } = await import('svg2pdf.js');
    heading(title);
    const availW = PAGE_W - 2 * MARGIN;
    const availH = PAGE_H - 2 * MARGIN - TITLE_H - FOOTER_H;
    const scale = Math.min(availW / (diagram.width * 0.2646), availH / (diagram.height * 0.2646), 1);
    // CSS px -> mm is 0.2646; `scale` only shrinks.
    const w = diagram.width * 0.2646 * scale;
    const h = diagram.height * 0.2646 * scale;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden';
    host.innerHTML = diagram.svg;
    document.body.appendChild(host);
    try {
      await svg2pdf(host.firstElementChild as SVGElement, doc, {
        x: MARGIN + (availW - w) / 2,
        y: MARGIN + TITLE_H,
        width: w,
        height: h,
      });
    } finally {
      host.remove();
    }
    first = false;
  }

  if (schedule.length) {
    if (!first) doc.addPage();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(FONT_SIZE);
    const measure: Measure = {
      width: (t) => doc.getTextWidth(t),
      wrap: (t, max) => {
        const lines = doc.splitTextToSize(t, max) as string[];
        return lines.length ? lines : [''];
      },
    };
    const usableH = PAGE_H - 2 * MARGIN - FOOTER_H;
    const table = layoutTable(
      // 16 columns on A4 landscape: the free-text columns are capped so Speed and the ports keep their width.
      COLUMNS.map((c) => ({ label: c.label, maxWidth: c.key === 'notes' || c.key === 'label' ? 34 : undefined })),
      schedule.map((r) => COLUMNS.map((c) => String(r[c.key] ?? ''))),
      measure,
      {
        width: PAGE_W - 2 * MARGIN,
        firstPageHeight: usableH - TITLE_H,
        pageHeight: usableH,
        lineHeight: LINE_H,
        cellPadding: 1.2,
        minColumn: 14,
        maxColumn: 60,
      },
    );
    const drawCells = (cells: string[][], x0: number, y: number, height: number, bold: boolean) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(FONT_SIZE);
      let x = x0;
      cells.forEach((lines, i) => {
        lines.forEach((line, n) => doc.text(line, x + 1.2, y + 1.2 + LINE_H * (n + 0.8)));
        x += table.columnWidths[i];
      });
      doc.setDrawColor(200);
      doc.setLineWidth(0.1);
      doc.line(x0, y + height, x0 + table.columnWidths.reduce((a, b) => a + b, 0), y + height);
    };
    table.pages.forEach((rows, p) => {
      if (p > 0) doc.addPage();
      let y = MARGIN;
      if (p === 0) {
        heading(`Cable schedule: ${title}${scheduleNote ? ` (${scheduleNote})` : ''}`);
        y += TITLE_H;
      }
      doc.setFillColor(238, 240, 243);
      doc.rect(MARGIN, y, PAGE_W - 2 * MARGIN, table.headerHeight, 'F');
      doc.setTextColor(0);
      drawCells(table.headerLines, MARGIN, y, table.headerHeight, true);
      y += table.headerHeight;
      for (const row of rows) {
        if (schedule[row.index].issues.length) {
          doc.setFillColor(255, 243, 205);
          doc.rect(MARGIN, y, PAGE_W - 2 * MARGIN, row.height, 'F');
        }
        drawCells(row.lines, MARGIN, y, row.height, false);
        y += row.height;
      }
    });
  }

  // Page numbers, once the page count is known.
  const pages = doc.getNumberOfPages();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(110);
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.text(`${i} / ${pages}`, PAGE_W - MARGIN, PAGE_H - MARGIN + 3, { align: 'right' });
  }
  return doc.output('blob');
}
