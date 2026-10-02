import DOMPurify from 'dompurify';
import { importVsdx } from '@graph/vsdx/import';
import { mapVisioSpeeds } from './speeds';
import type { ImportInput, ImportOutput, Importer } from '../registry';

/**
 * The importer only ever builds SVG made of `<path>` elements with numeric and colour attributes; this is the second
 * lock on that door. Everything outside that list, including script, links, styles and foreign content, is removed.
 */
const TAGS = ['svg', 'path'];
const ATTRS = ['xmlns', 'width', 'height', 'viewBox', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linejoin'];

let purifier: ReturnType<typeof DOMPurify> | undefined;

export function sanitizeSvg(svg: string): string {
  purifier ??= DOMPurify(window);
  let out = purifier.sanitize(svg, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, KEEP_CONTENT: false }) as string;
  if (!/<path[\s>]/i.test(out)) return '';
  if (!/xmlns\s*=/.test(out)) out = out.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return out;
}

/** Visio `.vsdx` to draw.io pages. Loaded lazily by the registry. */
export const vsdxImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    if (!input.bytes) throw new Error('vsdx import needs the file contents');
    const { pages, warnings } = await importVsdx(input.bytes, { sanitizeSvg });
    // Shape data on connectors named speed or bandwidth becomes the link speed, when it parses.
    const mapped = pages.map((p) => ({ ...p, modelXml: mapVisioSpeeds(p.modelXml).xml }));
    return { pages: mapped, warnings };
  },
};
