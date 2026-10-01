/**
 * Parsers for `show cdp neighbors [detail]`, `show lldp neighbors [detail]` (Cisco IOS/NX-OS, Arista EOS, Junos).
 * Text in, plain records out. No regex here has nested quantifiers, and every input is capped by the caller.
 */
import { cleanText, ipOrUndefined, isMac, osVersionFrom, parseCaps } from './normalize';

export type Vendor = 'cisco-ios' | 'cisco-nxos' | 'arista-eos' | 'junos';
export type FormatId = 'cdp-detail' | 'cdp-short' | 'lldp-detail' | 'lldp-short' | 'eos-detail' | 'eos-short' | 'junos-detail' | 'junos-short';

export interface RawNeighbor {
  localInterface: string;
  /** System name / Device ID as advertised; may be empty (then `chassisId` identifies the device). */
  name: string;
  chassisId?: string;
  remotePort?: string;
  caps: string[];
  platform?: string;
  mgmtIp?: string;
  osVersion?: string;
  /** Junos: the aggregate this member port belongs to. */
  parent?: string;
}

const NA = /not advertised/i;
const val = (s: string | undefined) => {
  const t = cleanText(s ?? '').replace(/^"|"$/g, '').trim();
  return t && !NA.test(t) && t !== '-' ? t : '';
};

const FORMAT_VENDOR: Record<FormatId, Vendor[]> = {
  'cdp-detail': ['cisco-ios', 'cisco-nxos'],
  'cdp-short': ['cisco-ios', 'cisco-nxos'],
  'lldp-detail': ['cisco-ios', 'cisco-nxos'],
  'lldp-short': ['cisco-ios', 'cisco-nxos'],
  'eos-detail': ['arista-eos'],
  'eos-short': ['arista-eos'],
  'junos-detail': ['junos'],
  'junos-short': ['junos'],
};

/** Content-based detection. `vendor` (a user override) restricts the choice: a format of another vendor is not tried. */
export function detectFormat(text: string, vendor?: Vendor): { format: FormatId; vendor: Vendor } | undefined {
  // One linear pass over the lines. The per-line patterns are anchored at the start of a single line, so
  // leading whitespace can never run across newlines (the multi-line `^\s*` form was quadratic on blank lines).
  const tests: [FormatId, RegExp][] = [
    ['cdp-detail', /^[ \t]*Device ID[ \t]*:/i],
    ['eos-detail', /^[ \t]*Interface \S+ detected \d+ LLDP neighbors?/i],
    ['lldp-detail', /^[ \t]*(?:Local Intf|Chassis id)[ \t]*:/i],
    ['junos-short', /^[ \t]*Local Interface[ \t]+Parent Interface\b/i],
    ['eos-short', /^[ \t]*Port[ \t]+Neighbor Device ID[ \t]+Neighbor Port ID\b/i],
    ['lldp-short', /^[ \t]*Device[- ]?ID[ \t]+Local Intf[ \t]+Hold-?time\b/i],
    ['cdp-short', /^[ \t]*Device[- ]?ID[ \t]+Local Intrfce\b/i],
  ];
  const JUNOS_LOCAL = /^[ \t]*Local Interface[ \t]*:/i;
  const CHASSIS = /Chassis ID[ \t]*:/i;
  const hit = new Set<FormatId>();
  let junosLocal = false;
  for (const line of text.split('\n')) {
    if (line.length > 4096) continue;
    for (const [f, re] of tests) if (!hit.has(f) && re.test(line)) hit.add(f);
    if (junosLocal) {
      if (CHASSIS.test(line)) hit.add('junos-detail');
    } else if (JUNOS_LOCAL.test(line)) junosLocal = true;
  }
  const order: FormatId[] = ['cdp-detail', 'eos-detail', 'junos-detail', 'lldp-detail', 'junos-short', 'eos-short', 'lldp-short', 'cdp-short'];
  for (const format of order) {
    if (!hit.has(format)) continue;
    const allowed = FORMAT_VENDOR[format];
    if (vendor && !allowed.includes(vendor)) continue;
    const nxos = /Interface address\(es\)|IPv4 Address|Local Port id|Mgmt address|NX-OS|Nexus|\bEth\d+\/\d+/.test(text);
    return { format, vendor: vendor ?? (allowed.length === 1 ? allowed[0] : nxos ? 'cisco-nxos' : 'cisco-ios') };
  }
  return undefined;
}

export function parseFormat(format: FormatId, rawText: string): RawNeighbor[] {
  const text = rawText.replace(/\r\n?/g, '\n');
  switch (format) {
    case 'cdp-detail':
      return parseCdpDetail(text);
    case 'lldp-detail':
      return parseLldpDetail(text);
    case 'eos-detail':
      return parseEosDetail(text);
    case 'junos-detail':
      return parseJunosDetail(text);
    case 'junos-short':
      return parseColumns(text, /^\s*Local Interface\s+Parent Interface\b/i, ['Local Interface', 'Parent Interface', 'Chassis Id', 'Port info', 'System Name'], (c) => ({
        localInterface: c[0],
        parent: c[1] || undefined,
        chassisId: c[2],
        remotePort: c[3],
        name: c[4] || c[2],
        caps: [],
      }));
    case 'eos-short':
      return parseColumns(text, /^\s*Port\s+Neighbor Device ID\b/i, ['Port', 'Neighbor Device ID', 'Neighbor Port ID', 'TTL'], (c) => ({
        localInterface: c[0],
        name: c[1],
        remotePort: c[2],
        caps: [],
      }));
    case 'lldp-short':
      return parseColumns(text, /^\s*Device[- ]?ID\s+Local Intf\b/i, ['Device ID', 'Local Intf', 'Hold-time', 'Capability', 'Port ID'], (c) => ({
        localInterface: c[1],
        name: c[0],
        caps: parseCaps(c[3], 'lldp'),
        remotePort: c[4],
      }));
    case 'cdp-short':
      return parseCdpShort(text);
  }
}

// ---- detail formats --------------------------------------------------------

/** IP in an address line: `IP address: x`, `IPv4 Address: x`, `IP: x`. */
const IP_LINE = /^\s*IP(?:v4|v6)?(?: address)?\s*:\s*(\S+)/i;
/** Lines that end a CDP `Version:` block. */
const CDP_AFTER_VERSION = /^\s*(?:advertisement version|Duplex|VTP|Native VLAN|Protocol Hello|Holdtime|Management address|Mgmt address)/i;

type CdpRec = RawNeighbor & { entryIp?: string; sysName?: string };

function parseCdpDetail(text: string): RawNeighbor[] {
  const out: RawNeighbor[] = [];
  let cur: CdpRec | undefined;
  let section: 'entry' | 'mgmt' | 'version' | '' = '';
  let version: string[] = [];
  const flush = () => {
    if (cur && cur.localInterface) {
      const { entryIp, sysName, ...rec } = cur;
      rec.mgmtIp = rec.mgmtIp ?? entryIp;
      rec.osVersion = osVersionFrom(version.join(' ')) ?? rec.osVersion;
      if (sysName) rec.name = sysName;
      out.push(rec);
    }
    cur = undefined;
    version = [];
    section = '';
  };
  for (const line of text.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = /^\s*Device ID\s*:\s*(.*)$/i.exec(line))) {
      flush();
      cur = { localInterface: '', name: val(m[1]), caps: [] };
      continue;
    }
    if (!cur) continue;
    if (/^\s*-{5,}\s*$/.test(line)) {
      flush();
    } else if ((m = /^\s*System Name\s*:\s*(.*)$/i.exec(line))) {
      cur.sysName = val(m[1]);
    } else if ((m = /^\s*Platform\s*:\s*(.*?)(?:,\s*Capabilities\s*:\s*(.*))?$/i.exec(line))) {
      cur.platform = val(m[1].replace(/^cisco\s+/i, '')) || undefined;
      cur.caps = parseCaps(m[2] ?? '');
      section = '';
    } else if ((m = /^\s*Interface\s*:\s*([^,]+?)\s*,\s*Port ID \(outgoing port\)\s*:\s*(.*)$/i.exec(line))) {
      cur.localInterface = val(m[1]);
      cur.remotePort = val(m[2]) || undefined;
      section = '';
    } else if (/^\s*(?:Entry|Interface) address\(es\)/i.test(line)) {
      section = 'entry';
    } else if (/^\s*(?:Mgmt|Management) address\(es\)/i.test(line)) {
      section = 'mgmt';
    } else if ((m = /^\s*Version\s*:?\s*(.*)$/i.exec(line))) {
      section = 'version';
      if (m[1].trim()) version.push(m[1].trim());
    } else if (section === 'version') {
      if (!line.trim() || CDP_AFTER_VERSION.test(line)) section = '';
      else if (version.length < 3 && !/^\s*(?:Technical Support|Copyright|Compiled)/i.test(line)) version.push(line.trim());
    } else if (section === 'entry' || section === 'mgmt') {
      const ip = IP_LINE.exec(line);
      const v = ip ? ipOrUndefined(ip[1]) : undefined;
      if (v && section === 'mgmt') cur.mgmtIp = cur.mgmtIp ?? v;
      else if (v) cur.entryIp = cur.entryIp ?? v;
      else if (!ip && line.trim() && !/^\s/.test(line)) section = '';
    }
  }
  flush();
  return out;
}

interface LldpRec {
  local?: string;
  chassis?: string;
  portId?: string;
  portDesc?: string;
  name?: string;
  desc: string[];
  caps: string[];
  ip?: string;
  parent?: string;
}

const looksLikeInterface = (s: string) => /^[A-Za-z][A-Za-z-]*\s*\d/.test(s) && !isMac(s);

function lldpToRaw(r: LldpRec | undefined): RawNeighbor | undefined {
  if (!r || (r.local === undefined && r.chassis === undefined && !r.name)) return undefined;
  const portId = r.portId ?? '';
  // A port id that is a number or a MAC is no interface name; the description (`ge-0/0/0.0`, `13`) is the better label.
  const remotePort = portId && looksLikeInterface(portId) ? portId : r.portDesc || portId || undefined;
  return {
    localInterface: r.local ?? '',
    name: r.name ?? '',
    chassisId: r.chassis,
    remotePort,
    caps: r.caps,
    mgmtIp: r.ip,
    osVersion: osVersionFrom(r.desc.join(' ')),
    parent: r.parent,
  };
}

/** Cisco IOS (`Local Intf:` first) and NX-OS (`Chassis id:` first, `Local Port id:` later) `show lldp neighbors detail`. */
function parseLldpDetail(text: string): RawNeighbor[] {
  const out: RawNeighbor[] = [];
  let cur: LldpRec | undefined;
  let inDesc = false;
  let inMgmt = false;
  const flush = () => {
    const r = lldpToRaw(cur);
    if (r) out.push(r);
    cur = undefined;
    inDesc = inMgmt = false;
  };
  for (const line of text.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = /^\s*Local Intf\s*:\s*(.*)$/i.exec(line))) {
      flush();
      cur = { local: val(m[1]), desc: [], caps: [] };
      continue;
    }
    if ((m = /^\s*Chassis id\s*:\s*(.*)$/i.exec(line))) {
      if (!cur || cur.chassis !== undefined) {
        flush();
        cur = { desc: [], caps: [] };
      }
      cur.chassis = val(m[1]);
      inDesc = inMgmt = false;
      continue;
    }
    if (!cur) continue;
    if ((m = /^\s*Local Port id\s*:\s*(.*)$/i.exec(line))) cur.local = val(m[1]);
    else if ((m = /^\s*Port id\s*:\s*(.*)$/i.exec(line))) cur.portId = val(m[1]);
    else if ((m = /^\s*Port Description\s*:\s*(.*)$/i.exec(line))) cur.portDesc = val(m[1]);
    else if ((m = /^\s*System Name\s*(?::\s*(.*)|- not advertised.*)$/i.exec(line))) cur.name = val(m[1]);
    else if ((m = /^\s*System Description\s*:\s*(.*)$/i.exec(line))) {
      inDesc = true;
      inMgmt = false;
      if (m[1].trim()) cur.desc.push(m[1].trim());
    } else if ((m = /^\s*System Capabilities\s*:\s*(.*)$/i.exec(line))) {
      cur.caps = parseCaps(m[1], 'lldp');
      inDesc = false;
    } else if (/^\s*Time remaining/i.test(line)) inDesc = false;
    else if ((m = /^\s*Management Address(?:es)?\s*:\s*(.*)$/i.exec(line))) {
      inDesc = false;
      const ip = ipOrUndefined(m[1]);
      if (ip) cur.ip = cur.ip ?? ip;
      else inMgmt = !m[1].trim();
    } else if (inMgmt && (m = IP_LINE.exec(line))) cur.ip = cur.ip ?? ipOrUndefined(m[1]);
    else if (inDesc && line.trim() && cur.desc.length < 3) cur.desc.push(line.trim());
  }
  flush();
  return out;
}

function parseEosDetail(text: string): RawNeighbor[] {
  const out: RawNeighbor[] = [];
  let local = '';
  let cur: LldpRec | undefined;
  const flush = () => {
    const r = lldpToRaw(cur);
    if (r) out.push(r);
    cur = undefined;
  };
  for (const line of text.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = /^\s*Interface\s+(\S+)\s+detected\s+\d+\s+LLDP neighbors?/i.exec(line))) {
      flush();
      local = val(m[1]);
    } else if (/^\s*Neighbor\s+\S+/i.test(line)) {
      flush();
      cur = { local, desc: [], caps: [] };
    } else if (cur) {
      // First value wins: later `Port ID` lines belong to the link-aggregation and management TLVs.
      if ((m = /^\s*-?\s*Chassis ID\s*:\s*(.*)$/i.exec(line))) cur.chassis = cur.chassis ?? val(m[1]);
      else if ((m = /^\s*Port ID\s*:\s*(.*)$/i.exec(line))) cur.portId = cur.portId ?? val(m[1]);
      else if ((m = /^\s*-?\s*Port Description\s*:\s*(.*)$/i.exec(line))) cur.portDesc = cur.portDesc ?? val(m[1]);
      else if ((m = /^\s*-?\s*System Name\s*:\s*(.*)$/i.exec(line))) cur.name = val(m[1]);
      else if ((m = /^\s*-?\s*System Description\s*:\s*(.*)$/i.exec(line))) cur.desc = [val(m[1])];
      else if ((m = /^\s*-?\s*System Capabilities\s*:\s*(.*)$/i.exec(line))) cur.caps = parseCaps(m[1], 'lldp');
      else if ((m = /^\s*Management Address\s*:\s*(.*)$/i.exec(line))) cur.ip = cur.ip ?? ipOrUndefined(m[1]);
    }
  }
  flush();
  return out;
}

/** Junos `show lldp neighbors interface X` (layout from Juniper's documentation: `Local Interface :` ... `Neighbour Information:`). */
function parseJunosDetail(text: string): RawNeighbor[] {
  const out: RawNeighbor[] = [];
  let cur: LldpRec | undefined;
  let inNeighbour = false;
  let capMode = false;
  const flush = () => {
    const r = lldpToRaw(cur);
    if (r) out.push(r);
    cur = undefined;
    inNeighbour = capMode = false;
  };
  for (const line of text.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = /^\s*Local Interface\s*:\s*(.*)$/i.exec(line))) {
      flush();
      cur = { local: val(m[1]), desc: [], caps: [] };
    } else if (!cur) continue;
    else if ((m = /^\s*Parent Interface\s*:\s*(.*)$/i.exec(line))) cur.parent = val(m[1]) || undefined;
    else if (/^\s*Neighbour Information/i.test(line)) inNeighbour = true;
    else if (!inNeighbour) continue;
    // First value wins: the management-info block repeats `Port ID` and `Port Description` for the management interface.
    else if ((m = /^\s*Chassis ID\s*:\s*(.*)$/i.exec(line))) cur.chassis = cur.chassis ?? val(m[1]);
    else if ((m = /^\s*Port ID\s*:\s*(.*)$/i.exec(line))) cur.portId = cur.portId ?? val(m[1]);
    else if ((m = /^\s*Port description\s*:\s*(.*)$/i.exec(line))) cur.portDesc = cur.portDesc ?? val(m[1]);
    else if ((m = /^\s*System name\s*:\s*(.*)$/i.exec(line))) cur.name = val(m[1]);
    else if ((m = /^\s*System Description\s*:\s*(.*)$/i.exec(line))) cur.desc = [val(m[1])];
    else if (/^\s*System capabilities/i.test(line)) capMode = true;
    else if (capMode && (m = /^\s*Enabled\s*:\s*(.*)$/i.exec(line))) {
      cur.caps = parseCaps(m[1], 'lldp');
      capMode = false;
    } else if (capMode && (m = /^\s*Supported\s*:\s*(.*)$/i.exec(line))) cur.caps = cur.caps.length ? cur.caps : parseCaps(m[1], 'lldp');
    else if ((m = /^\s*Address\s*:\s*(.*)$/i.exec(line))) cur.ip = cur.ip ?? ipOrUndefined(m[1]);
  }
  flush();
  return out;
}

// ---- table formats ---------------------------------------------------------

/**
 * Rows sliced at the header's column starts; the last column runs to the end of the line. A device id that wrapped onto its own
 * line is joined to the next line. When a row does not line up with the header (spacing lost in a paste) it is read as words.
 */
function parseColumns(text: string, headerRe: RegExp, headers: string[], make: (cols: string[]) => RawNeighbor): RawNeighbor[] {
  const lines = text.split('\n');
  const hi = lines.findIndex((l) => headerRe.test(l));
  if (hi < 0) return [];
  const header = lines[hi];
  const starts: number[] = [];
  let from = 0;
  for (const h of headers) {
    const i = header.toLowerCase().indexOf(h.toLowerCase(), from);
    if (i < 0) return [];
    starts.push(i);
    from = i + h.length;
  }
  const out: RawNeighbor[] = [];
  let pending = '';
  for (let i = hi + 1; i < lines.length; i++) {
    let line = lines[i].replace(/\s+$/, '');
    if (!line.trim() || /^total entries/i.test(line.trim())) {
      pending = '';
      continue;
    }
    if (pending) {
      line = pending.padEnd(starts[1]) + line.slice(starts[1]);
      pending = '';
    } else if (!/\s/.test(line.trim()) && (lines[i + 1] ?? '').startsWith(' ')) {
      pending = line.trim();
      continue;
    }
    const aligned = starts.slice(1).every((s) => line[s - 1] === undefined || line[s - 1] === ' ' || line[s] === undefined || line[s] === ' ');
    let cols: string[];
    if (aligned) cols = starts.map((s, k) => val(line.slice(s, starts[k + 1] ?? line.length)));
    else {
      const w = line.trim().split(/\s+/);
      cols = headers.map((_, k) => val(k === 0 ? w[0] : k === headers.length - 1 ? w[w.length - 1] : (w[k] ?? '')));
    }
    if (!cols[0] && !cols[1]) continue;
    const n = make(cols);
    if (n.localInterface) out.push(n);
  }
  return out;
}

const CAP_LETTER = /^[RTBSHIrPDVsCWOM]$/;

/** `show cdp neighbors`: Device ID, Local Intrfce (may hold a space: `Gig 1/0/10`), Holdtme, capability letters, Platform, Port ID. Word-based: long device ids wrap and pastes lose alignment. */
function parseCdpShort(text: string): RawNeighbor[] {
  const lines = text.split('\n');
  const hi = lines.findIndex((l) => /^\s*Device[- ]?ID\s+Local Intrfce\b/i.test(l));
  if (hi < 0) return [];
  const out: RawNeighbor[] = [];
  let pending = '';
  for (let i = hi + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || /^total entries/i.test(raw)) {
      pending = '';
      continue;
    }
    let w = raw.split(/\s+/);
    if (pending) {
      w = [pending, ...w];
      pending = '';
    } else if (w.length === 1) {
      pending = w[0];
      continue;
    }
    if (w.length < 4) continue;
    let k = 1;
    let local = w[k++];
    if (/^[A-Za-z-]+$/.test(local) && /^\d/.test(w[k] ?? '') && /^\d+$/.test(w[k + 1] ?? '')) local += ` ${w[k++]}`;
    if (!/^\d+$/.test(w[k] ?? '')) continue; // hold time
    const rest = w.slice(k + 1);
    if (!rest.length) continue;
    let port = rest.pop()!;
    if (rest.length && /^[A-Za-z-]+$/.test(rest[rest.length - 1]) && /^\d/.test(port)) port = `${rest.pop()!} ${port}`;
    const caps: string[] = [];
    while (rest.length && CAP_LETTER.test(rest[0])) caps.push(rest.shift()!);
    out.push({
      localInterface: cleanText(local, 60),
      name: cleanText(w[0], 100),
      remotePort: cleanText(port, 60),
      caps: parseCaps(caps.join(' ')),
      platform: cleanText(rest.join(' '), 80) || undefined,
    });
  }
  return out;
}
