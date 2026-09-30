import DOMPurify from 'dompurify';
import { DEFAULT_LIMITS } from './limits';

/**
 * Pack artwork comes from files the user picked, and it ends up as a `shape=image` cell in documents that are then
 * shared, so it is sanitised on the way in exactly like other untrusted markup (see engine/sanitize.ts): DOMPurify with
 * the SVG profile, plus rules for what the profile alone lets through. The result is a static drawing: no script, no
 * handlers, no foreignObject, no animation, and nothing that points outside the document. Colours and geometry are
 * never touched (vendor brand rules forbid recolouring, cropping, flipping or rotating).
 */

const FORBID_TAGS = [
  'script', 'foreignObject', 'animate', 'animateTransform', 'animateMotion', 'set', 'a', 'iframe', 'embed', 'object',
  'audio', 'video', 'canvas', 'link', 'meta', 'handler', 'listener',
];
/** Anything that could load a resource from the network or run code inside a CSS value or attribute. */
const EXTERNAL_URL = /url\(\s*['"]?\s*(?!#)|@import|expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:/i;
/**
 * CSS the sanitiser will not pass, on top of EXTERNAL_URL (which only sees the literal spelling). A CSS escape
 * (a backslash-hex spelling of `url(` or `@import`) writes a fetching construct past that pattern, so any backslash
 * is refused, as are all at-rules, the functions that can load an image, and comments.
 */
const UNSAFE_CSS = /[\\@]|\/\*|<!--|\b(?:image-set|-webkit-image-set|src|image|cross-fade|element|paint)\s*\(/i;
const cssUnsafe = (css: string): boolean => EXTERNAL_URL.test(css) || UNSAFE_CSS.test(css);
const RASTER_DATA_URI = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

let purifier: ReturnType<typeof DOMPurify> | undefined;
function instance() {
  if (purifier) return purifier;
  const p = DOMPurify(window);
  p.addHook('uponSanitizeElement', (node, data) => {
    const el = node as Element;
    if (data.tagName === 'style' && cssUnsafe(el.textContent ?? '')) el.parentNode?.removeChild(el);
    if (data.tagName === 'image') {
      const href = (el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').trim();
      if (!RASTER_DATA_URI.test(href)) el.parentNode?.removeChild(el); // only embedded rasters; nothing that fetches
    }
  });
  p.addHook('uponSanitizeAttribute', (node, data) => {
    const name = data.attrName;
    const value = data.attrValue;
    if (name === 'href' || name === 'xlink:href') {
      const internal = value.trim().startsWith('#');
      const raster = node.nodeName.toLowerCase() === 'image' && RASTER_DATA_URI.test(value.trim());
      if (!internal && !raster) data.keepAttr = false;
      return;
    }
    if (EXTERNAL_URL.test(value) || (name === 'style' && cssUnsafe(value))) data.keepAttr = false;
  });
  purifier = p;
  return p;
}

export interface SanitizeOptions {
  maxBytes?: number;
}

/** Returns the cleaned standalone SVG document, or null when the input is not a usable SVG. */
export function sanitizeSvg(text: string, opts: SanitizeOptions = {}): string | null {
  const max = opts.maxBytes ?? DEFAULT_LIMITS.maxSvgBytes;
  if (!text || text.length > max) return null;
  // XML entities can expand exponentially; an icon never needs a DTD.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return null;
  if (!/<svg[\s>]/i.test(text)) return null;
  const clean = (
    instance().sanitize(text, {
      USE_PROFILES: { svg: true },
      FORBID_TAGS,
      FORBID_ATTR: ['style-src'],
      ALLOW_DATA_ATTR: false,
    }) as string
  ).trim();
  const root = /^<svg\b([^>]*)>/i.exec(clean);
  if (!root || !/<\/svg>\s*$/i.test(clean)) return null;
  let attrs = root[1]!;
  if (!/\sxmlns\s*=/.test(` ${attrs}`)) attrs += ' xmlns="http://www.w3.org/2000/svg"';
  if (/\bxlink:/.test(clean) && !/xmlns:xlink=/.test(attrs)) attrs += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
  if (!/\sviewBox\s*=/i.test(` ${attrs}`)) {
    const w = /\swidth\s*=\s*"?\s*([\d.]+)(?:px)?\s*"?/i.exec(` ${attrs}`);
    const h = /\sheight\s*=\s*"?\s*([\d.]+)(?:px)?\s*"?/i.exec(` ${attrs}`);
    if (!w || !h || !(Number(w[1]) > 0) || !(Number(h[1]) > 0)) return null;
    attrs += ` viewBox="0 0 ${Number(w[1])} ${Number(h[1])}"`;
  }
  return `<svg${attrs.startsWith(' ') ? '' : ' '}${attrs}>${clean.slice(root[0].length)}`;
}
