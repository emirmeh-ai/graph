/**
 * Visio shape data (Property rows) arrives on connectors as `<object>` attributes named after the row label. A row called
 * speed, bandwidth or link speed becomes `link_speed` + `link_speed_bps`, only when its value parses as a speed.
 * Other values are left as the plain attribute they already are. Pure string work plus a read-only DOMParser pass; the
 * XML is edited by inserting two attributes into the original start tag, so nothing else in the page changes.
 */
import { LINK_SPEED_ATTR, parseSpeed } from '../../engine/linkSpeed';
import { speedAttrs } from '../speedAttrs';

const SOURCE_NAMES = new Set(['speed', 'bandwidth', 'link-speed', 'linkspeed']);
const xmlAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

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
  if (!found.size) return { xml: modelXml, count: 0 };
  // One pass over the start tags: the id -> attributes map is looked up per tag (a regex per edge was quadratic).
  const byRaw = new Map<string, Record<string, string>>();
  for (const [id, attrs] of found) byRaw.set(xmlAttr(id), attrs);
  let count = 0;
  const xml = modelXml.replace(/<object(?=\s)[^>]*>/g, (tag) => {
    const m = /\sid="([^"]*)"/.exec(tag);
    const attrs = m && byRaw.get(m[1]);
    if (!m || !attrs) return tag;
    byRaw.delete(m[1]); // the first object with that id, as before
    count++;
    const add = Object.entries(attrs).map(([k, v]) => ` ${k}="${xmlAttr(v)}"`).join('');
    const end = m.index + m[0].length;
    return tag.slice(0, end) + add + tag.slice(end);
  });
  return { xml, count };
}
