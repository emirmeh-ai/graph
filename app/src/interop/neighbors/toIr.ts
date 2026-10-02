/**
 * CDP/LLDP paste to the neutral IR: split into per-device blocks, parse each, merge devices and links.
 * Pure: the caller supplies icon styles. Everything keyed by device name uses Map, so names like `__proto__` are just names.
 */
import { inferSpeedFromInterface } from '../../engine/linkSpeed';
import { speedAttrs } from '../speedAttrs';
import { emptyGraph, type IrEdge, type IrGraph, type IrNode } from '../ir';
import { cleanText, deviceKey, displayName, normalizeInterface, roleFromCaps, shortName, type Role } from './normalize';
import { detectFormat, parseFormat, type FormatId, type RawNeighbor, type Vendor } from './parse';

export const MAX_INPUT_CHARS = 1_000_000;
export const MAX_LINES = 50_000;
export const MAX_NEIGHBORS = 2_000;
const MAX_LINE = 2_000;

export interface NeighborOptions {
  /** Local device name for output that has no prompt line. */
  hostname?: string;
  /** Force a vendor instead of detecting it from the output. */
  vendor?: Vendor;
}

export const VENDORS: readonly Vendor[] = ['cisco-ios', 'cisco-nxos', 'arista-eos', 'junos'];

interface Block {
  device?: string;
  command: string;
  lines: string[];
}

// `sw1#show cdp neighbors`, `sw1>sh lldp nei det`, `user@mx1> show lldp neighbors`, `sw1(config)#`. The name has no `/`, so `Gi1/0/1>` is not a prompt.
const PROMPT = /^\s*(?:[\w.-]+@)?([A-Za-z0-9][\w.-]{0,62})(?:\([\w -]{1,30}\))?[#>]\s*(.*)$/;

function splitBlocks(text: string, fallbackHost: string | undefined): Block[] {
  const blocks: Block[] = [];
  let cur: Block = { device: fallbackHost, command: '', lines: [] };
  blocks.push(cur);
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').slice(0, MAX_LINE);
    const m = PROMPT.exec(line);
    // A prompt needs a `show`/`terminal` command or nothing after it; anything else ("R1#not a command...") is content.
    if (m && (m[2].trim() === '' || /^(?:sh(?:ow)?|term(?:inal)?)\b/i.test(m[2].trim()))) {
      cur = { device: m[1], command: cleanText(m[2], 100), lines: [] };
      blocks.push(cur);
    } else if (!/^\{[\w:]+\}$/.test(line.trim())) cur.lines.push(line);
  }
  return blocks.filter((b) => b.lines.some((l) => l.trim()));
}

interface Device {
  id: string;
  name: string;
  attrs: Map<string, string>;
  /** Advertised capabilities, merged over every sighting. */
  caps: Set<string>;
  icon?: string;
  hadOutput: boolean;
}

interface Link {
  a: Device;
  b: Device;
  portA: string;
  portB: string;
  lag?: string;
}

const ROLE_ICON: Record<Role, string | undefined> = {
  router: 'router',
  switch: 'switch',
  firewall: 'firewall',
  server: 'server',
  workstation: 'workstation',
  cloud: 'internet',
  other: undefined,
};

export const SPEED_WARNING = 'Link speed was inferred from interface names; check it.';

/** Slower of the two ends' speeds by interface name; the known end when one is unknown; undefined for ambiguous names. */
function linkSpeed(l: Link): string | undefined {
  const ends = [l.portA, l.portB].map((p) => (p ? inferSpeedFromInterface(p) : null)).filter((x) => x !== null);
  if (!ends.length) return undefined;
  return ends.reduce((a, b) => (b.bps < a.bps ? b : a)).canonical;
}

export interface NeighborIr {
  graph: IrGraph;
  /** Icon id per node id, for the caller to turn into styles. */
  icons: Map<string, string>;
}

export function neighborsToIr(input: string, options: NeighborOptions = {}): NeighborIr {
  const text = input.length > MAX_INPUT_CHARS ? input : input.replace(/\r\n?/g, '\n');
  if (input.length > MAX_INPUT_CHARS) throw new Error(`Input is too large (${input.length} characters; the limit is ${MAX_INPUT_CHARS}).`);
  const lineCount = text.split('\n').length;
  if (lineCount > MAX_LINES) throw new Error(`Input has too many lines (${lineCount}; the limit is ${MAX_LINES}).`);
  const g = emptyGraph();
  const warn = (w: string) => g.warnings.length < 200 && g.warnings.push(w);
  const hostname = options.hostname ? displayName(options.hostname) : undefined;
  if (options.vendor && !VENDORS.includes(options.vendor)) throw new Error(`Unknown vendor "${options.vendor}"`);

  const devices = new Map<string, Device>();
  let nextId = 0;
  const device = (name: string): Device => {
    const key = deviceKey(name);
    let d = devices.get(key);
    if (!d) {
      d = { id: `d${++nextId}`, name: shortName(name) || 'unknown', attrs: new Map(), caps: new Set(), hadOutput: false };
      devices.set(key, d);
    }
    return d;
  };
  const links: Link[] = [];
  const formats = new Set<FormatId>();
  let total = 0;
  let unnamedLocal = false;
  const noLocal = new Map<string, number>();

  for (const block of splitBlocks(text, hostname)) {
    const body = block.lines.join('\n');
    if (block.command && !/\b(?:cdp|lldp)\b/i.test(block.command)) {
      if (/^sh/i.test(block.command)) warn(`Ignored the output of "${block.command}" on ${block.device ?? 'the device'}: only CDP and LLDP neighbour output is read.`);
      continue;
    }
    const found = detectFormat(body, options.vendor);
    if (!found) {
      warn(`No CDP/LLDP neighbour output recognised${block.device ? ` for ${block.device}` : ''}${options.vendor ? ` (vendor ${options.vendor})` : ''}.`);
      continue;
    }
    formats.add(found.format);
    let local: Device;
    if (block.device) local = device(block.device);
    else {
      local = device('This device');
      unnamedLocal = true;
    }
    local.hadOutput = true;
    for (const n of parseFormat(found.format, body)) {
      if (++total > MAX_NEIGHBORS) throw new Error(`Too many neighbours (more than ${MAX_NEIGHBORS}).`);
      addNeighbor(local, n);
    }
  }

  function addNeighbor(local: Device, n: RawNeighbor) {
    const remoteName = n.name || n.chassisId || '';
    if (!remoteName) return warn(`Skipped a neighbour on ${local.name} ${n.localInterface}: it advertises no name or chassis id.`);
    const remote = device(remoteName);
    const portA = normalizeInterface(n.localInterface);
    const portB = n.remotePort ? normalizeInterface(n.remotePort) : '';
    if (remote === local) return warn(`Skipped a link from ${local.name} ${portA} to itself.`);
    for (const c of n.caps) remote.caps.add(c);
    const guess = roleFromCaps([...remote.caps], n.platform ?? remote.attrs.get('platform'));
    if (guess.role) remote.attrs.set('role', guess.role);
    if (guess.icon) remote.icon = guess.icon;
    for (const [k, v] of [['mgmt_ip', n.mgmtIp], ['platform', n.platform], ['os_version', n.osVersion]] as const) {
      if (v && !remote.attrs.has(k)) remote.attrs.set(k, cleanText(v, 120));
    }
    // The same cable, seen from both ends, is one link. A link whose far port is unknown matches an existing link from this
    // port, and a link known from the far side matches when the ports agree.
    if (!portA) noLocal.set(local.name, (noLocal.get(local.name) ?? 0) + 1);
    const same = !portA ? undefined : links.find((l) => {
      const fwd = l.a === local && l.b === remote;
      const rev = l.a === remote && l.b === local;
      if (!fwd && !rev) return false;
      const [pl, pr] = fwd ? [l.portA, l.portB] : [l.portB, l.portA];
      return pl.toLowerCase() === portA.toLowerCase() && (!pr || !portB || pr.toLowerCase() === portB.toLowerCase());
    });
    if (same) {
      const fwd = same.a === local;
      if (fwd && !same.portB) same.portB = portB;
      if (!fwd && !same.portA) same.portA = portB;
      same.lag = same.lag ?? n.parent;
      return;
    }
    links.push({ a: local, b: remote, portA, portB, lag: n.parent });
  }

  // Parallel links: two or more links between one pair of devices.
  const pairs = new Map<string, Link[]>();
  for (const l of links) {
    const k = [l.a.id, l.b.id].sort().join('|');
    pairs.set(k, [...(pairs.get(k) ?? []), l]);
  }
  for (const ls of pairs.values()) {
    if (ls.length < 2) continue;
    const ports = ls.map((l) => `${l.portA || '?'} - ${l.portB || '?'}`).join(', ');
    warn(`${ls.length} parallel links between ${ls[0].a.name} and ${ls[0].b.name} (${ports}): possibly a LAG. Drawn as separate edges.`);
  }
  for (const [name, n] of noLocal) warn(`${n} neighbour${n === 1 ? '' : 's'} of ${name} ${n === 1 ? 'has' : 'have'} no local interface in the output (LLDP detail without "Local Intf"); the local port is left blank.`);
  if (unnamedLocal) warn('No prompt line or device name found for the local device; it is called "This device". Enter the device name in the import dialog to change it.');
  if (formats.size === 0 && g.warnings.length === 0) warn('No CDP/LLDP neighbour output recognised.');
  if (links.length === 0 && formats.size > 0) warn('The output held no neighbours.');
  const leaves = [...devices.values()].filter((d) => !d.hadOutput).length;
  if (leaves > 0 && devices.size > leaves) warn(`${leaves} neighbour${leaves === 1 ? '' : 's'} had no output pasted and appear as leaf devices.`);

  const icons = new Map<string, string>();
  const used = new Set<string>();
  const nodes: IrNode[] = [];
  for (const d of devices.values()) {
    const attrs: Record<string, string> = {};
    for (const k of ['role', 'mgmt_ip', 'platform', 'os_version']) {
      const v = d.attrs.get(k);
      if (v) attrs[k] = v;
    }
    const icon = d.icon ?? ROLE_ICON[(d.attrs.get('role') as Role | undefined) ?? 'other'];
    if (icon) icons.set(d.id, icon);
    used.add(d.id);
    nodes.push({ id: d.id, label: d.name, attrs, ...(icon ? { width: 60, height: 60 } : {}) });
  }
  let inferred = 0;
  const edges: IrEdge[] = links.map((l, i) => {
    const speed = linkSpeed(l);
    if (speed) inferred++;
    return {
      id: `e${i + 1}`,
      from: l.a.id,
      to: l.b.id,
      connectorType: undefined,
      attrs: { ...(l.portA ? { port_a: l.portA } : {}), ...(l.portB ? { port_b: l.portB } : {}), ...(speed ? speedAttrs(speed) : {}) },
    };
  });
  if (inferred > 0) warn(SPEED_WARNING);
  g.nodes = nodes;
  g.edges = edges;
  return { graph: g, icons };
}
