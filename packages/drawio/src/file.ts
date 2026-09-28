import type { DrawioFile } from './import';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const attrString = (attrs: Record<string, string>) =>
  Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');

/**
 * Writes an `<mxfile>` with every page uncompressed. The active page comes from the engine
 * (`activeModelXml`); other pages are written back as they were read, so opening and saving
 * a multi-page file does not lose the pages the editor is not showing.
 */
export function serializeDrawioFile(file: DrawioFile, activeIndex: number, activeModelXml: string): string {
  const pages = file.pages.map((page, i) => {
    let model = i === activeIndex ? activeModelXml : page.modelXml;
    // The engine writes a bare <mxGraphModel>; put the page settings back on it.
    if (i === activeIndex && Object.keys(page.modelAttrs).length) {
      model = model.replace(/^<mxGraphModel/, `<mxGraphModel${attrString(page.modelAttrs)}`);
    }
    const head = `${page.id ? ` id="${esc(page.id)}"` : ''}${page.name ? ` name="${esc(page.name)}"` : ''}`;
    return `<diagram${head}>${model}</diagram>`;
  });
  return `<mxfile${attrString({ host: 'graph', ...file.fileAttrs })}>${pages.join('')}</mxfile>\n`;
}
