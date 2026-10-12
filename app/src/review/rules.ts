import { inferSpeedFromInterface, formatSpeed } from '../engine/linkSpeed';
import { components, type GEdge, type GNode, type Graph } from './graph';
import { TIER, type Role } from './roles';
import type { Finding, Level, Lens } from './types';

export type Rule = (g: Graph) => Finding[];

function finding(
  ruleId: string,
  lens: Lens,
  severity: Level,
  confidence: Level,
  title: string,
  detail: string,
  investigate: string,
  cellIds: string[],
  evidence: string[],
): Finding {
  const ids = [...new Set(cellIds)].sort();
  return { id: `${ruleId}:${ids.join(',')}`, ruleId, lens, severity, confidence, title, detail, investigate, cellIds: ids, evidence };
}

const roleNote = (n: GNode): string => `${n.name}: role ${n.guess.role} (from ${n.guess.source === 'attribute' ? 'role attribute' : n.guess.source === 'label' ? 'label' : 'nothing, unknown'})`;
const tierOf = (n: GNode): number | undefined => TIER[n.guess.role];
const noun = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const lower = (a: Level, b: Level): Level => (a === 'low' || b === 'low' ? 'low' : a === 'medium' || b === 'medium' ? 'medium' : 'high');

/** Devices whose removal splits the diagram (iterative Tarjan, so a long chain cannot overflow the stack). */
function cutVertices(g: Graph): Set<string> {
  const disc = new Map<string, number>();
  const low = new Map<string, number>();
  const cuts = new Set<string>();
  let time = 0;
  for (const root of g.nodes.keys()) {
    if (disc.has(root)) continue;
    let rootChildren = 0;
    disc.set(root, ++time);
    low.set(root, time);
    const stack: { id: string; parent: string | null; i: number }[] = [{ id: root, parent: null, i: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const nbrs = g.adj.get(top.id)!;
      if (top.i < nbrs.length) {
        const { other } = nbrs[top.i++]!;
        if (other === top.parent) continue;
        if (disc.has(other)) low.set(top.id, Math.min(low.get(top.id)!, disc.get(other)!));
        else {
          disc.set(other, ++time);
          low.set(other, time);
          if (top.id === root) rootChildren++;
          stack.push({ id: other, parent: top.id, i: 0 });
        }
      } else {
        stack.pop();
        const parent = stack[stack.length - 1];
        if (parent) {
          low.set(parent.id, Math.min(low.get(parent.id)!, low.get(top.id)!));
          if (parent.id !== root && low.get(top.id)! >= disc.get(parent.id)!) cuts.add(parent.id);
        }
      }
    }
    if (rootChildren > 1) cuts.add(root);
  }
  return cuts;
}

const BACKBONE: ReadonlySet<Role> = new Set(['core', 'distribution', 'firewall', 'router', 'wan']);

export const singlePointOfFailure: Rule = (g) => {
  const out: Finding[] = [];
  const whole = components(g);
  for (const id of cutVertices(g)) {
    const n = g.nodes.get(id)!;
    // Only the diagram this device is part of: other islands and loose devices are not stranded by it.
    const mine = new Set(whole.find((c) => c.includes(id)));
    const parts = components(g, id).filter((c) => mine.has(c[0]!));
    const stranded = parts.slice(1).reduce((s, c) => s + c.length, 0);
    // A switch that only strands a couple of end devices is how access layers look; say nothing unless it matters.
    if (stranded < 2 && !BACKBONE.has(n.guess.role)) continue;
    const share = stranded / Math.max(1, mine.size - 1);
    const severity: Level = BACKBONE.has(n.guess.role) && (share >= 0.25 || stranded >= 5) ? 'high' : share >= 0.25 ? 'medium' : 'low';
    const f = finding(
      'spof',
      'reliability',
      severity,
      n.guess.confidence === 'high' ? 'medium' : 'low',
      `${n.name} is a single point of failure`,
      `Every path to ${noun(stranded, 'device')} runs through ${n.name}. If it fails, ${stranded === 1 ? 'that device is' : 'those devices are'} cut off from the rest of the diagram.`,
      'Check whether a second device or path exists that this diagram does not show, and whether one is needed.',
      [id, ...parts.slice(1).flat()],
      [roleNote(n), `Removing it leaves ${noun(parts.length, 'separate part')}; ${noun(stranded, 'device')} outside the largest.`],
    );
    // Keyed by the device alone: the stranded list would make the id as long as the diagram.
    out.push({ ...f, id: `spof:${id}` });
  }
  return out;
};

export const disconnected: Rule = (g) => {
  const out: Finding[] = [];
  const parts = components(g);
  for (const part of parts.slice(1)) {
    if (part.length === 1) {
      const n = g.nodes.get(part[0]!)!;
      out.push(finding('isolated', 'reliability', 'low', 'medium', `${n.name} has no links`, `${n.name} is not connected to anything.`, 'Connect it, or remove it if it is not part of the design.', part, [roleNote(n)]));
    } else {
      out.push(
        finding('island', 'reliability', 'medium', 'medium', `${noun(part.length, 'device')} are not connected to the main diagram`, `This group of ${noun(part.length, 'device')} has no link to the largest connected part.`, 'Check whether a link is missing.', part, [part.map((id) => g.nodes.get(id)!.name).join(', ')]),
      );
    }
  }
  return out;
};

/** Distinct neighbours that sit higher in the tiers, with the links to each. */
function uplinks(g: Graph, n: GNode): Map<string, GEdge[]> {
  const mine = tierOf(n);
  const up = new Map<string, GEdge[]>();
  if (mine === undefined) return up;
  for (const { edge, other } of g.adj.get(n.id)!) {
    const t = tierOf(g.nodes.get(other)!);
    if (t !== undefined && t < mine) up.set(other, [...(up.get(other) ?? []), edge]);
  }
  return up;
}

export const singleUplink: Rule = (g) => {
  const out: Finding[] = [];
  for (const n of g.nodes.values()) {
    if (n.guess.role !== 'access' && n.guess.role !== 'distribution') continue;
    const up = uplinks(g, n);
    if (up.size !== 1) continue;
    const [[parentId, links]] = [...up];
    const parent = g.nodes.get(parentId)!;
    const down = (g.adj.get(n.id) ?? []).filter((a) => !up.has(a.other)).length;
    if (down === 0) continue;
    const linkRedundant = links.length > 1;
    out.push(
      finding(
        'single-uplink',
        'reliability',
        linkRedundant ? 'low' : 'medium',
        lower(n.guess.confidence, parent.guess.confidence) === 'high' ? 'medium' : 'low',
        linkRedundant ? `${n.name} has one uplink device` : `${n.name} has a single uplink`,
        linkRedundant
          ? `${n.name} reaches the upper layer through ${parent.name} only, over ${links.length} links. The link is covered, the device is not.`
          : `${n.name} reaches the upper layer through one link to ${parent.name}.`,
        'Check whether a second uplink to another device is planned.',
        [n.id, parentId, ...links.map((l) => l.id)],
        [roleNote(n), roleNote(parent), `${noun(links.length, 'link')} to ${parent.name}`],
      ),
    );
  }
  return out;
};

const GBPS = 1e9;
const RATIO: Partial<Record<Role, number>> = { access: 20, distribution: 4, core: 4 };

export const oversubscription: Rule = (g) => {
  const out: Finding[] = [];
  for (const n of g.nodes.values()) {
    const limit = RATIO[n.guess.role];
    if (!limit) continue;
    const up = uplinks(g, n);
    if (!up.size) continue;
    const upLinks = [...up.values()].flat();
    // Links to peers on the same tier (core to core) are neither up nor down.
    const mine = tierOf(n)!;
    const downLinks = (g.adj.get(n.id) ?? [])
      .filter((a) => {
        const t = tierOf(g.nodes.get(a.other)!);
        return !up.has(a.other) && (t === undefined || t > mine);
      })
      .map((a) => a.edge);
    if (!downLinks.length || [...upLinks, ...downLinks].some((l) => l.bps === null)) continue;
    const upBps = upLinks.reduce((s, l) => s + l.bps!, 0);
    const downBps = downLinks.reduce((s, l) => s + l.bps!, 0);
    const ratio = downBps / upBps;
    if (ratio <= limit) continue;
    out.push(
      finding(
        'oversubscription',
        'performance',
        ratio > limit * 2 ? 'high' : 'medium',
        n.guess.confidence === 'high' ? 'medium' : 'low',
        `${n.name} is oversubscribed ${ratio.toFixed(ratio >= 10 ? 0 : 1)}:1`,
        `${n.name} has ${formatSpeed(downBps) || `${downBps / GBPS} Gbps`} of downlinks sharing ${formatSpeed(upBps) || `${upBps / GBPS} Gbps`} of uplink. Above ${limit}:1 is usually too much for a ${n.guess.role} device.`,
        'Compare with the traffic this layer really carries; peak load decides, not link speeds.',
        [n.id, ...upLinks.map((l) => l.id), ...downLinks.map((l) => l.id)],
        [roleNote(n), `uplink ${formatSpeed(upBps)}, downlink ${formatSpeed(downBps)}, limit ${limit}:1`],
      ),
    );
  }
  return out;
};

export const speedConflict: Rule = (g) => {
  const out: Finding[] = [];
  for (const e of g.edges) {
    const seen = new Map<number, string>();
    const add = (bps: number | null | undefined, where: string) => bps != null && !seen.has(bps) && seen.set(bps, where);
    add(inferSpeedFromInterface(e.cell.attrs.port_a ?? '')?.bps, `port ${e.cell.attrs.port_a}`);
    add(inferSpeedFromInterface(e.cell.attrs.port_b ?? '')?.bps, `port ${e.cell.attrs.port_b}`);
    add(e.bps, `link speed ${formatSpeed(e.bps ?? 0)}`);
    if (seen.size < 2) continue;
    const a = g.nodes.get(e.source)!;
    const b = g.nodes.get(e.target)!;
    out.push(
      finding(
        'speed-conflict',
        'network',
        'medium',
        'medium',
        `Speeds disagree on the link ${a.name} to ${b.name}`,
        'The port names and the link speed on this link do not describe the same speed.',
        'Check the cable and both ports; a link runs at the speed of the slower end.',
        [e.id, e.source, e.target],
        [...seen].map(([bps, where]) => `${where} means ${formatSpeed(bps)}`),
      ),
    );
  }
  return out;
};

export const missingSpeed: Rule = (g) => {
  const known = g.edges.filter((e) => e.bps !== null).length;
  const missing = g.edges.filter((e) => e.bps === null);
  if (!missing.length || known === 0 || known < missing.length) return [];
  return [
    finding(
      'missing-speed',
      'network',
      'low',
      'high',
      `${noun(missing.length, 'link')} without a speed`,
      `${known} of ${g.edges.length} links have a speed and ${missing.length} do not, so the speed checks skip the devices around them.`,
      'Set a link speed on these links to include them.',
      missing.map((e) => e.id),
      [`${noun(known, 'link')} with a speed, ${noun(missing.length, 'link')} without`],
    ),
  ];
};

const MAX_VLAN = 4094;

/** VLAN numbers in a free-text value ("10, 20", "VLAN 30", "100-110"); null when it says all/trunk or holds no number. */
function vlanSet(text: string): Set<number> | null {
  if (/\b(all|any|trunk)\b/i.test(text)) return null;
  const set = new Set<number>();
  for (const m of text.matchAll(/(\d{1,4})\s*-\s*(\d{1,4})|(\d{1,4})/g)) {
    const lo = Number(m[1] ?? m[3]);
    const hi = m[2] === undefined ? lo : Math.min(Number(m[2]), MAX_VLAN);
    for (let v = lo; v <= hi && set.size < MAX_VLAN; v++) set.add(v);
  }
  return set.size ? set : null;
}

export const vlanMismatch: Rule = (g) => {
  const out: Finding[] = [];
  for (const e of g.edges) {
    const a = g.nodes.get(e.source)!;
    const b = g.nodes.get(e.target)!;
    const va = (a.cell.attrs.vlan ?? '').trim();
    const vb = (b.cell.attrs.vlan ?? '').trim();
    if (!va || !vb || e.cell.attrs.vlan) continue;
    const sa = vlanSet(va);
    const sb = vlanSet(vb);
    if (!sa || !sb || [...sb].some((v) => sa.has(v))) continue;
    out.push(
      finding(
        'vlan-mismatch',
        'network',
        'low',
        'low',
        `${a.name} and ${b.name} share no VLAN`,
        `${a.name} is on VLAN ${va} and ${b.name} on VLAN ${vb}, and nothing on the link says which VLAN it carries.`,
        'If this is a trunk, put its VLANs on the link; otherwise check which VLAN is right.',
        [e.id, e.source, e.target],
        [`${a.name}: vlan ${va}`, `${b.name}: vlan ${vb}`],
      ),
    );
  }
  return out;
};

const CLEARTEXT = /\b(http|telnet|ftp|tftp|rsh|vnc|snmpv?[12]c?)\b/i;

export const cleartext: Rule = (g) => {
  const out: Finding[] = [];
  for (const e of g.edges) {
    const text = `${e.label} ${e.cell.attrs.link_type ?? ''} ${e.cell.attrs.protocol ?? ''}`;
    const m = CLEARTEXT.exec(text);
    if (!m) continue;
    const a = g.nodes.get(e.source)!;
    const b = g.nodes.get(e.target)!;
    out.push(
      finding('cleartext', 'security', 'medium', 'medium', `${m[1]!.toUpperCase()} between ${a.name} and ${b.name}`, `${m[1]!.toUpperCase()} sends data without encryption.`, 'Check whether this link crosses a network you do not control; use an encrypted protocol if it does.', [e.id, e.source, e.target], [`label "${text.trim()}"`]),
    );
  }
  return out;
};

/** Shortest path from `from` to `to` that does not pass through a node for which `blocked` is true, as node ids. */
function pathAvoiding(g: Graph, from: string, to: string, blocked: (n: GNode) => boolean): string[] | null {
  const prev = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    if (id === to) {
      const path: string[] = [];
      for (let c: string | null = to; c; c = prev.get(c) ?? null) path.unshift(c);
      return path;
    }
    for (const { other } of g.adj.get(id)!) {
      if (prev.has(other) || (other !== to && blocked(g.nodes.get(other)!))) continue;
      prev.set(other, id);
      queue.push(other);
    }
  }
  return null;
}

export const exposedServer: Rule = (g) => {
  const outside = [...g.nodes.values()].filter((n) => n.guess.role === 'wan');
  const servers = [...g.nodes.values()].filter((n) => n.guess.role === 'server');
  if (!outside.length || !servers.length) return [];
  const hasFirewall = [...g.nodes.values()].some((n) => n.guess.role === 'firewall');
  const out: Finding[] = [];
  for (const s of servers) {
    for (const w of outside) {
      const path = pathAvoiding(g, w.id, s.id, (n) => n.guess.role === 'firewall');
      if (!path) continue;
      out.push(
        finding(
          'exposed-server',
          'security',
          'high',
          lower(w.guess.confidence, s.guess.confidence) === 'high' ? 'medium' : 'low',
          `${s.name} can be reached from ${w.name} without a firewall`,
          hasFirewall
            ? `A path from ${w.name} to ${s.name} exists that does not pass any firewall in the diagram.`
            : `The diagram has no firewall, and ${w.name} connects to ${s.name}.`,
          'Check whether something filters this path that the diagram does not show.',
          path,
          [roleNote(w), roleNote(s), `path: ${path.map((id) => g.nodes.get(id)!.name).join(' > ')}`],
        ),
      );
      break;
    }
  }
  return out;
};

export const RULES: readonly Rule[] = [
  singlePointOfFailure,
  disconnected,
  singleUplink,
  oversubscription,
  speedConflict,
  missingSpeed,
  vlanMismatch,
  cleartext,
  exposedServer,
];
