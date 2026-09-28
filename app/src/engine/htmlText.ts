/**
 * draw.io labels are often HTML (`html=1`). Places that need text (the SVG/PDF export, the cable
 * schedule) convert with this. Line breaks and block boundaries become separators, entities are decoded.
 */
export function htmlToText(html: string, keepLines: boolean): string {
  if (!/[<&]/.test(html)) return html.trim();
  const sep = keepLines ? '\n' : ' ';
  // A block element starts on a new line, and so does whatever follows it.
  const spaced = html.replace(/<br\s*\/?>|<\/?(p|div|li|tr|h[1-6])\b[^>]*>/gi, sep);
  const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '';
  return keepLines
    ? text.replace(/[ \t ]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim()
    : text.replace(/\s+/g, ' ').trim();
}
