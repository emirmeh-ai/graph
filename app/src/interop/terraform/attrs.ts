/**
 * The only place resource values are read for output. An allow-list: `tf_address`, `tf_type`, name, region/location,
 * CIDR and id, each validated and size-capped. Values are never copied wholesale, and a value the state marks
 * sensitive (`sensitive_values`) is never read, even for an allow-listed key.
 */
import { own, type TfResource } from './parse';

export const TEXT_CAP = 200;
const LABEL_CAP = 80;

// eslint-disable-next-line no-control-regex
const CONTROL = new RegExp(`[\x00-\x1f\x7f-\x9f${String.fromCharCode(0x2028, 0x2029, 0xfeff)}${String.fromCharCode(0x202a)}-${String.fromCharCode(0x202e)}${String.fromCharCode(0x2066)}-${String.fromCharCode(0x2069)}]`, 'g');

/** Single-line plain text: control and bidi-override characters become spaces, then trimmed and capped. */
export function cleanText(s: string, cap = TEXT_CAP): string {
  const t = s.slice(0, cap * 4).replace(CONTROL, ' ').replace(/ {2,}/g, ' ').trim();
  return t.length > cap ? `${t.slice(0, cap - 1)}${String.fromCharCode(0x2026)}` : t;
}

const CIDR = /^[0-9a-fA-F:.]{2,45}\/\d{1,3}$/;
const PLACE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;
const CIDR_KEYS = ['cidr_block', 'ip_cidr_range', 'address_space', 'address_prefixes', 'address_prefix', 'ipv6_cidr_block'];

/** A string value of an allow-listed key, unless the state flags it sensitive. */
function readStr(r: TfResource, key: string): string | undefined {
  if (own(r.sensitive, key) === true) return undefined;
  const v = own(r.values, key);
  return typeof v === 'string' ? v : undefined;
}

function readCidr(r: TfResource): string | undefined {
  const found: string[] = [];
  for (const k of CIDR_KEYS) {
    if (own(r.sensitive, k) === true) continue;
    const v = own(r.values, k);
    const items = Array.isArray(v) ? v : [v];
    for (const x of items) if (typeof x === 'string' && CIDR.test(x)) found.push(x);
  }
  return found.length ? found.slice(0, 6).join(', ') : undefined;
}

export function displayName(r: TfResource): string {
  const name = readStr(r, 'name');
  if (name && cleanText(name)) return cleanText(name, LABEL_CAP);
  const tags = own(r.values, 'tags');
  const tag = own(tags, 'Name');
  if (own(r.sensitive, 'tags') !== true && own(own(r.sensitive, 'tags'), 'Name') !== true && typeof tag === 'string' && cleanText(tag)) return cleanText(tag, LABEL_CAP);
  return cleanText(`${r.name}${r.index !== undefined ? `[${r.index}]` : ''}`, LABEL_CAP);
}

export function allowedAttrs(r: TfResource, service: string): Record<string, string> {
  const out: Record<string, string> = { tf_address: cleanText(r.address), tf_type: cleanText(r.type), tf_service: service };
  const name = readStr(r, 'name');
  if (name && cleanText(name)) out.tf_name = cleanText(name);
  const region = readStr(r, 'region');
  if (region && PLACE.test(region)) out.tf_region = region;
  const location = readStr(r, 'location');
  if (location && PLACE.test(location)) out.tf_location = location;
  const cidr = readCidr(r);
  if (cidr) out.tf_cidr = cidr;
  const id = readStr(r, 'id');
  if (id && cleanText(id)) out.tf_id = cleanText(id);
  return out;
}
