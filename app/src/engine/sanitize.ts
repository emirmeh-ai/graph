import DOMPurify from 'dompurify';

/**
 * HTML labels (`html=1`) come from files anyone can send, and maxGraph puts them into the page with innerHTML.
 * Everything goes through this before it is rendered: draw.io's formatting survives, anything that can run script,
 * embed content or fetch something does not. The stored label is not changed, only what is rendered.
 */
const ALLOWED_TAGS = [
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'hr', 'div', 'span', 'font', 'p', 'sup', 'sub',
  'ul', 'ol', 'li', 'a', 'pre', 'code', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'td', 'th',
];
const ALLOWED_ATTR = ['style', 'href', 'title', 'color', 'face', 'size', 'align', 'colspan', 'rowspan'];
/** http(s), mailto, and relative or fragment links; no javascript:, data:, vbscript: ... */
const SAFE_URI = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

/** Functions and at-rules that fetch something or run script. */
const DANGEROUS_CSS = /url\s*\(|image(?:-set)?\s*\(|src\s*\(|element\s*\(|cross-fade\s*\(|expression\s*\(|@import|javascript:|-moz-binding|behavior\s*:/i;

/**
 * Keeps the declarations of an inline style that are safe. A declaration with a backslash is dropped: CSS escapes
 * (`u\72l(`) spell the same function names, and no label needs them. Comments are removed first so they cannot split a name.
 */
export function cleanStyle(style: string): string {
  const plain = style.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '');
  return plain
    .split(';')
    .filter((d) => !d.includes('\\') && !DANGEROUS_CSS.test(d))
    .join(';');
}

let purifier: ReturnType<typeof DOMPurify> | undefined;
function instance() {
  if (purifier) return purifier;
  purifier = DOMPurify(window);
  // CSS can load resources via url() or image-set, or in old engines run script via expression(). Drop those declarations.
  purifier.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName === 'style') data.attrValue = cleanStyle(data.attrValue);
  });
  return purifier;
}

export function sanitizeLabelHtml(html: string): string {
  if (!/[<&]/.test(html)) return html; // plain text: nothing to do (the common case, and cheap)
  return instance().sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: SAFE_URI,
    ALLOW_DATA_ATTR: false,
  }) as string;
}

/** Plain text typed for an HTML label: shown literally, line breaks kept. */
export function escapeLabelText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
}
