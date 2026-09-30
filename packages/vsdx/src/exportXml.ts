/** Small XML and number helpers for the `.vsdx` writer. Visio's file format is XML in an OPC (zip) package. */

/** Characters XML 1.0 cannot carry are dropped, so a stray control character in a label cannot make the file unreadable. */
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export const escapeXml = (s: string): string =>
  s
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** A number for a `V` attribute: at most six decimals, no exponent, no `-0`. */
export function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const s = (Math.round(n * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
}

/** `<Cell N="name" V="value"/>`; numbers are formatted, strings escaped. */
export const cell = (name: string, value: string | number, unit?: string): string =>
  `<Cell N="${name}" V="${typeof value === 'number' ? num(value) : escapeXml(value)}"${unit ? ` U="${unit}"` : ''}/>`;

export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const NS_MAIN = 'http://schemas.microsoft.com/office/visio/2012/main';
export const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** draw.io pixels are 96 per inch; Visio measures in inches. */
export const PX_PER_INCH = 96;
export const inch = (px: number): number => px / PX_PER_INCH;
