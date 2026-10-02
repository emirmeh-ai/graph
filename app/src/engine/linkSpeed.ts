import type { AttributeChange } from './DiagramEngine';

/**
 * Link speed of a connector (a fact about the cable, not an animation setting). Pure: no maxGraph, no React.
 *
 * Exported API (frozen; other modules depend on these signatures):
 *   LINK_SPEED_ATTR = 'link_speed'            free text, <= 32 chars; canonical form ("10 Gbps") when it parses
 *   LINK_SPEED_BPS_ATTR = 'link_speed_bps'    integer string, derived; absent when the text does not parse
 *   SPEED_PRESETS: { label: string; bps: number }[]          ascending
 *   parseSpeed(text): { bps: number; canonical: string } | null     decimal SI (1 Gbps = 1000 Mbps)
 *   formatSpeed(bps): string                  "10 Gbps"; '' for anything that is not an integer in [1, 1e15]
 *   speedChange(edgeId, text): AttributeChange       writes both attributes (or removes both on blank), one change
 *   speedOf(attrs): { text: string; bps: number | null }    bps is recomputed from the text, never trusted from the file
 *   inferSpeedFromInterface(name): { bps; canonical } | null   Cisco/Junos prefixes; null for ambiguous names
 *
 * parseSpeed is linear time: input over MAX_INPUT characters is refused first, then each pattern is anchored with
 * bounded repeats and no nested quantifiers.
 */

export const LINK_SPEED_ATTR = 'link_speed';
export const LINK_SPEED_BPS_ATTR = 'link_speed_bps';

export interface ParsedSpeed {
  bps: number;
  canonical: string;
}

/** Highest speed accepted, in bits per second. */
export const MAX_SPEED_BPS = 1e15;
/** Longest stored `link_speed` text. */
export const MAX_SPEED_TEXT = 32;
/** Longest input parseSpeed looks at; anything longer is not a speed. */
const MAX_INPUT = 64;

export const SPEED_PRESETS: ReadonlyArray<{ label: string; bps: number }> = [
  { label: '10 Mbps', bps: 10e6 },
  { label: '100 Mbps', bps: 100e6 },
  { label: '1 Gbps', bps: 1e9 },
  { label: '2.5 Gbps', bps: 2.5e9 },
  { label: '10 Gbps', bps: 10e9 },
  { label: '25 Gbps', bps: 25e9 },
  { label: '40 Gbps', bps: 40e9 },
  { label: '100 Gbps', bps: 100e9 },
  { label: '400 Gbps', bps: 400e9 },
];

const UNITS: ReadonlyArray<{ factor: number; name: string }> = [
  { factor: 1e12, name: 'Tbps' },
  { factor: 1e9, name: 'Gbps' },
  { factor: 1e6, name: 'Mbps' },
  { factor: 1e3, name: 'kbps' },
  { factor: 1, name: 'bps' },
];
const PREFIX_FACTOR: Record<string, number> = { k: 1e3, m: 1e6, g: 1e9, t: 1e12 };

export function formatSpeed(bps: number): string {
  if (!Number.isInteger(bps) || bps < 1 || bps > MAX_SPEED_BPS) return '';
  const unit = UNITS.find((u) => bps >= u.factor) ?? UNITS[UNITS.length - 1];
  return `${Number((bps / unit.factor).toFixed(12))} ${unit.name}`;
}

function result(bps: number): ParsedSpeed | null {
  const rounded = Math.round(bps);
  if (!Number.isFinite(rounded) || rounded < 1 || rounded > MAX_SPEED_BPS) return null;
  return { bps: rounded, canonical: formatSpeed(rounded) };
}

// "10G", "10 gbps", "10Gb/s", "1,5 Gbps", "10 Mbit/s". At most 3 spaces at each gap, so nothing here backtracks much.
const RATE_RE = /^(\d{1,20}(?:[.,]\d{1,12})?) {0,3}([kmgt])? {0,3}(bits?\/s|bits?|bps|b\/s|b)?$/i;
// "1000BASE-T", "10GBASE-SR", "2.5GBASE-T"
const BASE_RE = /^(\d{1,4}(?:\.\d)?)(g?)base-[\w./-]{1,24}$/i;
// An interface name: letters (and one dash), then an optional port number.
const IFACE_RE = /^([a-z]+-?)([\d/.:]{0,24})$/;

/** Full interface names. `parseSpeed` accepts these. */
const IFACE_FULL: Record<string, number> = {
  fastethernet: 100e6,
  gigabitethernet: 1e9,
  tengigabitethernet: 10e9,
  tengige: 10e9,
  twentyfivegige: 25e9,
  twentyfivegigabitethernet: 25e9,
  fortygigabitethernet: 40e9,
  fortygige: 40e9,
  hundredgige: 100e9,
  hundredgigabitethernet: 100e9,
};
/** Abbreviations that name a speed only with a port number after them (Cisco short names, Junos). */
const IFACE_ABBREV: Record<string, number> = {
  fa: 100e6,
  gi: 1e9,
  te: 10e9,
  twe: 25e9,
  fo: 40e9,
  hu: 100e9,
  'fe-': 100e6,
  'ge-': 1e9,
  'xe-': 10e9,
};

/** Parses a speed typed by a person. Null when it is not clearly a positive speed of at most 1e15 bps. */
export function parseSpeed(text: string): ParsedSpeed | null {
  if (typeof text !== 'string' || text.length > MAX_INPUT) return null;
  const t = text.trim();
  if (!t) return null;

  const rate = RATE_RE.exec(t);
  if (rate) {
    const [, num, prefix, unit] = rate;
    if (!prefix && !unit) return null; // a bare number is ambiguous
    if (unit === 'B' || unit === 'Bps' || unit === 'B/s') return null; // bytes, not bits
    if (/^\d+,\d{3}$/.test(num)) return null; // "1,000": thousands separator or decimal comma?
    const n = Number(num.replace(',', '.'));
    return result(n * (prefix ? PREFIX_FACTOR[prefix.toLowerCase()] : 1));
  }

  const base = BASE_RE.exec(t);
  if (base) return result(Number(base[1]) * (base[2] ? 1e9 : 1e6));

  const iface = IFACE_RE.exec(t.toLowerCase());
  if (iface && iface[1] in IFACE_FULL && !iface[1].endsWith('-')) return result(IFACE_FULL[iface[1]]);

  return null;
}

/**
 * Speed implied by an interface name, for importers. Knows the full names `parseSpeed` knows plus Cisco short names
 * (Fa, Gi, Te, Twe, Fo, Hu) and Junos `fe-`, `ge-`, `xe-`, the short ones only with a port number. Ambiguous names
 * (Arista `Ethernet1`, NX-OS `Eth1/1`, Junos `et-`) give null.
 */
export function inferSpeedFromInterface(name: string): ParsedSpeed | null {
  if (typeof name !== 'string' || name.length > MAX_INPUT) return null;
  const m = IFACE_RE.exec(name.trim().toLowerCase());
  if (!m) return null;
  const [, prefix, port] = m;
  if (prefix in IFACE_FULL && !prefix.endsWith('-')) return result(IFACE_FULL[prefix]);
  if (prefix in IFACE_ABBREV && /\d/.test(port)) return result(IFACE_ABBREV[prefix]);
  return null;
}

function cleanText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, MAX_SPEED_TEXT);
}

/** One change that sets (or, for blank text, removes) both link speed attributes. Parseable text is stored in canonical form. */
export function speedChange(edgeId: string, text: string): AttributeChange {
  const clean = cleanText(typeof text === 'string' ? text.slice(0, 4096) : '');
  if (!clean) return { id: edgeId, attrs: { [LINK_SPEED_ATTR]: null, [LINK_SPEED_BPS_ATTR]: null } };
  const parsed = parseSpeed(clean);
  return {
    id: edgeId,
    attrs: parsed
      ? { [LINK_SPEED_ATTR]: parsed.canonical, [LINK_SPEED_BPS_ATTR]: String(parsed.bps) }
      : { [LINK_SPEED_ATTR]: clean, [LINK_SPEED_BPS_ATTR]: null },
  };
}

/**
 * The speed stored on an edge. The text is authoritative: `bps` is recomputed from it, so a stale or edited
 * `link_speed_bps` is ignored. If only a valid `link_speed_bps` exists (a script wrote it), it is used and formatted.
 */
export function speedOf(attrs: Record<string, string>): { text: string; bps: number | null } {
  const text = attrs[LINK_SPEED_ATTR] ?? '';
  if (text) return { text, bps: parseSpeed(text)?.bps ?? null };
  const raw = attrs[LINK_SPEED_BPS_ATTR];
  if (raw && /^\d{1,16}$/.test(raw)) {
    const bps = Number(raw);
    const formatted = formatSpeed(bps);
    if (formatted) return { text: formatted, bps };
  }
  return { text: '', bps: null };
}
