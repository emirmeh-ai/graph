/** Name, interface and capability normalisation for CDP/LLDP output. Pure; no DOM. */

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** Text from a pasted device: control characters and ANSI escapes removed, capped. Markup is kept as text (labels are plain). */
export function cleanText(s: string, max = 200): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(CONTROL, '').trim().slice(0, max);
}

const IFACE_PREFIX: Record<string, string> = {
  gi: 'GigabitEthernet',
  gig: 'GigabitEthernet',
  gigabitethernet: 'GigabitEthernet',
  fa: 'FastEthernet',
  fas: 'FastEthernet',
  fastethernet: 'FastEthernet',
  te: 'TenGigabitEthernet',
  ten: 'TenGigabitEthernet',
  tengigabitethernet: 'TenGigabitEthernet',
  tengige: 'TenGigabitEthernet',
  twe: 'TwentyFiveGigE',
  twentyfivegige: 'TwentyFiveGigE',
  fo: 'FortyGigabitEthernet',
  fortygigabitethernet: 'FortyGigabitEthernet',
  hu: 'HundredGigE',
  hundredgige: 'HundredGigE',
  eth: 'Ethernet',
  et: 'Ethernet',
  ethernet: 'Ethernet',
  po: 'Port-channel',
  'port-channel': 'Port-channel',
  portchannel: 'Port-channel',
  ma: 'Management',
  management: 'Management',
  lo: 'Loopback',
  loopback: 'Loopback',
  vl: 'Vlan',
  vlan: 'Vlan',
  tu: 'Tunnel',
  tunnel: 'Tunnel',
  mgmt: 'mgmt',
  serial: 'Serial',
  se: 'Serial',
};

/**
 * Canonical interface name: `Gi1/0/1` and `Gig 1/0/1` are `GigabitEthernet1/0/1`, `Et1` is `Ethernet1`.
 * Names that are not `<letters><number...>` (Junos `ge-0/0/1`, MAC addresses, plain numbers) only lose stray whitespace.
 */
export function normalizeInterface(raw: string): string {
  const s = cleanText(raw, 80).replace(/^"|"$/g, '').trim();
  const m = /^([A-Za-z]+(?:-[A-Za-z]+)?)\s*(\d[\w/.:-]*)$/.exec(s);
  if (!m) return s;
  const canon = IFACE_PREFIX[m[1].toLowerCase()];
  return canon ? canon + m[2] : s;
}

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-fA-F]{0,4}(?::[0-9a-fA-F]{0,4}){2,7}$/;
/** An IPv4/IPv6 literal, or undefined (Arista shows a MAC address as the management address). */
export function ipOrUndefined(s: string | undefined): string | undefined {
  const t = (s ?? '').trim().replace(/^"|"$/g, '');
  if (t.length > 45) return undefined;
  if (IPV4.test(t) && t.split('.').every((p) => Number(p) <= 255)) return t;
  if (IPV6.test(t) && !/^[0-9a-f]{4}\.[0-9a-f]{4}/i.test(t)) return t;
  return undefined;
}

const MACISH = /^(?:[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}|(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2})$/i;
export const isMac = (s: string) => MACISH.test(s.trim());

/** Lower-case chassis/MAC to a comparable form (`aabb.ccdd.eeff`). */
export function macKey(s: string): string {
  return s.toLowerCase().replace(/[^0-9a-f]/g, '');
}

/**
 * The identity a device is merged on: lower-case, quotes and the CDP `(serial)` suffix removed, and the DNS domain dropped
 * (`spine2.company.com` and the prompt `spine2` are one device). Two devices that differ only by domain therefore merge.
 */
export function deviceKey(name: string): string {
  const n = displayName(name);
  if (isMac(n)) return `mac:${macKey(n)}`;
  if (IPV4.test(n)) return n;
  return n.split('.')[0].toLowerCase();
}

/** The name shown on the canvas: no quotes, no `(SERIAL)`. Domain kept unless the caller strips it. */
export function displayName(name: string): string {
  return cleanText(name, 100)
    .replace(/^"|"$/g, '')
    .replace(/\([A-Za-z0-9]{6,}\)$/, '')
    .trim();
}

/** Short name for the canvas: the first DNS label, unless the name is an address. */
export function shortName(name: string): string {
  const n = displayName(name);
  return isMac(n) || IPV4.test(n) ? n : n.split('.')[0] || n;
}

export type Role = 'router' | 'switch' | 'firewall' | 'server' | 'workstation' | 'cloud' | 'other';

const WORDS: Record<string, string> = {
  router: 'router',
  switch: 'switch',
  bridge: 'bridge',
  'trans-bridge': 'bridge',
  'source-route-bridge': 'bridge',
  host: 'host',
  station: 'station',
  telephone: 'phone',
  'voip-phone': 'phone',
  phone: 'phone',
  'wlan-access-point': 'ap',
  wlan: 'ap',
  'wlan access point': 'ap',
  repeater: 'repeater',
  'docsis cable device': 'other',
  'remotely-managed-device': 'other',
  other: 'other',
};
// The same letter means different things: CDP `S` is Switch and `T` Trans-Bridge, LLDP `S` is Station and `T` Telephone.
const CDP_LETTERS: Record<string, string> = { R: 'router', S: 'switch', B: 'bridge', T: 'bridge', H: 'host', P: 'phone', r: 'repeater', V: 'phone', D: 'other' };
const LLDP_LETTERS: Record<string, string> = { R: 'router', B: 'bridge', T: 'phone', W: 'ap', P: 'repeater', S: 'station', C: 'other', O: 'other' };

/** Capability tokens as either full words (`Router`, `Switch`) or the letter codes (`R S I`, `B,R`). Unknown tokens are ignored. */
export function parseCaps(raw: string, protocol: 'cdp' | 'lldp' = 'cdp'): string[] {
  const out = new Set<string>();
  const s = raw.trim();
  const letters = protocol === 'cdp' ? CDP_LETTERS : LLDP_LETTERS;
  // NX-OS prints LLDP letter codes run together: `BR`.
  const tokens = s.split(/[\s,]+/).filter(Boolean).flatMap((t) => (protocol === 'lldp' && /^[A-Z]{2,4}$/.test(t) && [...t].every((c) => letters[c]) ? [...t] : [t]));
  const wordy = tokens.some((t) => t.length > 1);
  for (const t of tokens) {
    const w = wordy ? WORDS[t.toLowerCase()] : letters[t];
    if (w) out.add(w);
  }
  return [...out];
}

const SWITCH_PLATFORM = /\b(?:WS-C|C9\d|C\d{4}|N[3579]K|N\d{4}|Nexus|Catalyst|SG\d|EX\d|QFX|DCS-|switch)/i;
const FIREWALL_PLATFORM = /\b(?:ASA|FTD|Firepower|FPR|PA-\d|SRX|FortiGate|FG-|firewall)/i;

export interface RoleGuess {
  role?: Role;
  /** A palette icon id when the generic icon is more specific than the role (phone, access point). */
  icon?: string;
}

/** Palette role from advertised capabilities, using the platform to settle Router+Switch (an L3 switch advertises both). */
export function roleFromCaps(caps: string[], platform?: string): RoleGuess {
  const has = (c: string) => caps.includes(c);
  const p = platform ?? '';
  if (FIREWALL_PLATFORM.test(p)) return { role: 'firewall' };
  if (has('router') && (has('switch') || has('bridge'))) return { role: SWITCH_PLATFORM.test(p) ? 'switch' : 'router' };
  if (has('router')) return { role: 'router' };
  if (has('ap')) return { role: 'other', icon: 'access-point' };
  if (has('phone')) return { role: 'other', icon: 'ip-phone' };
  if (has('switch') || has('bridge')) return { role: 'switch' };
  if (has('host')) return { role: 'server' };
  if (has('station')) return { role: 'workstation' };
  return {};
}

/** A software version out of a CDP `Version:` block or an LLDP system description. */
export function osVersionFrom(text: string | undefined): string | undefined {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  const m = /\bversion\s+([^\s,;]+)/i.exec(t) ?? /\bsoftware\s+(\d[^\s,;]*)/i.exec(t) ?? /\bJUNOS\s+([\w.-]+)/i.exec(t) ?? /^(\d[\w.()-]*)/.exec(t);
  return m ? cleanText(m[1], 60) : undefined;
}
