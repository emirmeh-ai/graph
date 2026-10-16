import { MAX_INLINE_CHARS } from '../viewer/input';

/** Largest portable page we write: the viewer script (about 0.6 MB) plus a diagram of at most MAX_INLINE_CHARS, with room to spare. */
export const PORTABLE_MAX_BYTES = 3 * 1024 * 1024;

/** The viewer script is read as text; a bigger answer is not ours (the build is about 0.6 MB). */
const VIEWER_SCRIPT_MAX_CHARS = 2 * 1024 * 1024;

export type EmbedKind = 'element' | 'iframe';

// Attribute values are written single-quoted: a .drawio file is full of double quotes, which would each cost six characters as &quot;.
const escapeAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/'/g, '&#39;');

const escapeText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The folder the viewer build is served from, beside the editor (`<editor folder>/viewer/`). */
export function viewerBase(documentBase: string): string {
  return new URL('viewer/', documentBase).href;
}

/**
 * Embed code for a diagram. `element` carries the whole diagram in a `data` attribute (needs the diagram to be within the
 * viewer's inline cap); `iframe` points at a file the page owner hosts, which this app cannot know, so it holds a placeholder.
 * Throws with a reason when the diagram cannot be embedded inline.
 */
export function embedSnippet(kind: EmbedKind, opts: { base: string; text: string; page: number }): string {
  if (kind === 'iframe') {
    const placeholder = encodeURIComponent('https://YOUR-SERVER/diagram.drawio');
    return `<iframe src='${escapeAttr(`${opts.base}viewer.html?src=${placeholder}`)}' title="Diagram" width="100%" height="480" style="border:0" loading="lazy"></iframe>`;
  }
  if (opts.text.length > MAX_INLINE_CHARS) {
    throw new Error(`the diagram is larger than ${Math.round(MAX_INLINE_CHARS / 1024)} KB, which is the most the embed element takes inline. Use the iframe code with a hosted file instead`);
  }
  const page = opts.page > 0 ? ` page="${Math.trunc(opts.page)}"` : '';
  return [
    `<script src='${escapeAttr(`${opts.base}graph-viewer.js`)}'></script>`,
    `<graph-viewer data='${escapeAttr(opts.text)}'${page} style="display:block;height:480px"></graph-viewer>`,
  ].join('\n');
}

/**
 * Checks that a response body is the viewer script and not something else served in its place (a single-page host answers a
 * missing file with the editor's HTML and status 200). Returns the script.
 */
export function checkViewerScript(text: string): string {
  if (text.length > VIEWER_SCRIPT_MAX_CHARS) throw new Error('the viewer file is larger than expected');
  const head = text.trimStart().slice(0, 1);
  // The build uses backtick strings, so look for the name itself, next to the registry it is defined in.
  if (head === '<' || !text.includes('customElements') || !text.includes('graph-viewer')) {
    throw new Error('the viewer build was not found next to the editor (it is made by "npm run build")');
  }
  return text;
}

/** A script body made safe for an inline `<script>`: the sequences the HTML parser would act on are broken up (same meaning in JS). */
const inlineScript = (js: string): string => js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--');

/**
 * The page's own policy: only the one inline script (by hash) may run, nothing may be fetched, framed-in forms and base changes are
 * off. A second layer in case the label sanitizer ever has a gap; inline styles stay allowed because maxGraph sets style attributes.
 */
async function portableCsp(script: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
  let bin = '';
  for (const b of digest) bin += String.fromCharCode(b);
  return [
    "default-src 'none'",
    `script-src 'sha256-${btoa(bin)}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * One self-contained HTML page: the viewer script and the diagram inside the file, no network use. Edges that are routed in the
 * editor keep their stored waypoints, so they look the same here (the page has no routing worker).
 */
export async function buildPortableHtml(opts: { title: string; text: string; page: number; viewerScript: string }): Promise<string> {
  if (opts.text.length > MAX_INLINE_CHARS) {
    throw new Error(`the diagram is larger than ${Math.round(MAX_INLINE_CHARS / 1024)} KB, which is the most a portable page holds`);
  }
  const page = opts.page > 0 ? ` page="${Math.trunc(opts.page)}"` : '';
  const script = inlineScript(opts.viewerScript);
  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${await portableCsp(script)}">`,
    `<title>${escapeText(opts.title)}</title>`,
    '<style>html,body{margin:0;height:100%}graph-viewer{display:block;height:100%}</style>',
    '</head>',
    '<body>',
    `<graph-viewer data='${escapeAttr(opts.text)}'${page}></graph-viewer>`,
    `<script>${script}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
  const bytes = new TextEncoder().encode(html).length;
  if (bytes > PORTABLE_MAX_BYTES) throw new Error(`the page would be ${(bytes / 1024 / 1024).toFixed(1)} MB, over the ${PORTABLE_MAX_BYTES / 1024 / 1024} MB limit`);
  return html;
}
