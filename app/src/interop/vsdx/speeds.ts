/**
 * Visio shape data (Property rows) arrives on connectors as `<object>` attributes named after the row label. A row called
 * speed, bandwidth or link speed becomes `link_speed` + `link_speed_bps`, only when its value parses as a speed.
 * Other values are left as the plain attribute they already are. Pure string work plus a read-only DOMParser pass; the
 * XML is edited by inserting two attributes into the original start tag, so nothing else in the page changes.
 */
import { LINK_SPEED_ATTR, parseSpeed } from '../../engine/linkSpeed';
import { speedAttrs } from '../speedAttrs';

const SOURCE_NAMES = new Set(['speed', 'bandwidth', 'link-speed', 'linkspeed']);
const esc = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Returns the page XML with link speed set on connectors that carry a parseable speed property, and how many were set. */
export function mapVisioSpeeds(modelXml: string): { xml: string; count: number } {
  if (!/edge="1"/.test(modelXml) || typeof DOMParser === 'undefined') return { xml: modelXml, count: 0 };
  const doc = new DOMParser().parseFromString(modelXml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) return { xml: modelXml, count: 0 };
  const found = new Map<string, Record<string, string>>();
  for (const obj of Array.from(doc.getElementsByTagName('object'))) {
    const id = obj.getAttribute('id');
    const cell = Array.from(obj.children).find((c) => c.tagName === 'mxCell');
    if (!id || cell?.getAttribute('edge') !== '1' || obj.hasAttribute(LINK_SPEED_ATTR)) continue;
    for (const a of Array.from(obj.attributes)) {
      if (!SOURCE_NAMES.has(a.name.toLowerCase()) || !parseSpeed(a.value)) continue;
      found.set(id, speedAttrs(a.value));
      break;
    }
  }
  let xml = modelXml;
  let count = 0;
  for (const [id, attrs] of found) {
    const re = new RegExp(`(<object[ \t\r\n][^>]*?[ \t\r\n]id="${esc(id.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'))}")`);
    if (!re.test(xml)) continue;
    const add = Object.entries(attrs).map(([k, v]) => ` ${k}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    xml = xml.replace(re, `$1${add}`);
    count++;
  }
  return { xml, count };
}
