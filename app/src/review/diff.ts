import type { CellInfo } from '../engine/DiagramEngine';
import { buildGraph, type Graph } from './graph';
import { runReview } from './run';
import type { Finding } from './types';

export interface Change {
  /** Cell id in the current diagram; for a removed item, in the baseline. */
  id: string;
  /** Device name, or "A to B" for a link. */
  name: string;
  kind: 'device' | 'link';
  /** What differs, one short phrase each ("role access to core", "speed 1 Gbps to 10 Gbps"). Empty for added and removed. */
  what: string[];
}

export interface Comparison {
  added: Change[];
  removed: Change[];
  changed: Change[];
  /** Findings the current diagram has and the baseline did not, and the other way round. */
  newFindings: Finding[];
  resolvedFindings: Finding[];
}

const linkName = (g: Graph, source: string, target: string): string => `${g.nodes.get(source)?.name ?? source} to ${g.nodes.get(target)?.name ?? target}`;

/** Findings are the same when the rule and the title (which names the devices) are: ids differ when the files were saved apart. */
const findingKey = (f: Finding): string => `${f.ruleId}|${f.title}`;

/**
 * Compares a baseline diagram with the current one. Devices match by id, then by name when that name is unique on both
 * sides, so two files that were drawn apart still line up. Links match by the pair of devices they join (and then by order
 * for parallel links), not by their own ids. Pure and in memory: neither diagram is touched.
 */
export function compareDiagrams(baseline: readonly CellInfo[], current: readonly CellInfo[]): Comparison {
  const b = buildGraph(baseline);
  const c = buildGraph(current);

  const byName = (g: Graph) => {
    const m = new Map<string, string[]>();
    for (const n of g.nodes.values()) m.set(n.name, [...(m.get(n.name) ?? []), n.id]);
    return m;
  };
  const bNames = byName(b);
  const cNames = byName(c);
  /** Baseline device id -> current device id. */
  const map = new Map<string, string>();
  const used = new Set<string>();
  // Names first: files drawn apart often number their cells alike, so a shared id alone proves nothing.
  for (const n of b.nodes.values()) {
    const bs = bNames.get(n.name) ?? [];
    const cs = cNames.get(n.name) ?? [];
    if (bs.length === 1 && cs.length === 1) (map.set(n.id, cs[0]!), used.add(cs[0]!));
  }
  // Then the same id, but only for a device whose name the other side lacks and whose role is unchanged (a rename).
  for (const n of b.nodes.values()) {
    if (map.has(n.id) || used.has(n.id)) continue;
    const other = c.nodes.get(n.id);
    if (other && other.guess.role === n.guess.role && !bNames.has(other.name) && !cNames.has(n.name)) (map.set(n.id, n.id), used.add(n.id));
  }

  const added: Change[] = [];
  const removed: Change[] = [];
  const changed: Change[] = [];

  for (const n of c.nodes.values()) if (!used.has(n.id)) added.push({ id: n.id, name: n.name, kind: 'device', what: [] });
  for (const n of b.nodes.values()) if (!map.has(n.id)) removed.push({ id: n.id, name: n.name, kind: 'device', what: [] });
  for (const [bid, cid] of map) {
    const bn = b.nodes.get(bid)!;
    const cn = c.nodes.get(cid)!;
    const what: string[] = [];
    if (bn.guess.role !== cn.guess.role) what.push(`role ${bn.guess.role} to ${cn.guess.role}`);
    const bv = (bn.cell.attrs.vlan ?? '').trim();
    const cv = (cn.cell.attrs.vlan ?? '').trim();
    if (bv !== cv) what.push(`vlan ${bv || 'none'} to ${cv || 'none'}`);
    if (bn.name !== cn.name) what.push(`renamed from ${bn.name}`);
    if (what.length) changed.push({ id: cid, name: cn.name, kind: 'device', what });
  }

  // Links, grouped by the pair of current-side device ids they join (order-free).
  const pair = (s: string, t: string) => (s < t ? `${s}|${t}` : `${t}|${s}`);
  const bLinks = new Map<string, typeof b.edges>();
  for (const e of b.edges) {
    const s = map.get(e.source);
    const t = map.get(e.target);
    const key = s && t ? pair(s, t) : `gone:${e.id}`;
    bLinks.set(key, [...(bLinks.get(key) ?? []), e]);
  }
  const cLinks = new Map<string, typeof c.edges>();
  for (const e of c.edges) cLinks.set(pair(e.source, e.target), [...(cLinks.get(pair(e.source, e.target)) ?? []), e]);

  const sig = (e: { bps: number | null; label: string; cell: CellInfo }) => `${e.bps ?? ''}|${e.label.trim()}|${(e.cell.attrs.vlan ?? '').trim()}`;
  for (const [key, es] of cLinks) {
    const old = [...(bLinks.get(key) ?? [])];
    // Parallel links: pair identical ones first, so deleting or reordering one does not blame its neighbour.
    const pairs = new Map<(typeof es)[number], (typeof old)[number] | undefined>();
    for (const e of es) {
      const i = old.findIndex((o) => sig(o) === sig(e));
      if (i >= 0) pairs.set(e, old.splice(i, 1)[0]);
    }
    for (const e of es) if (!pairs.has(e)) pairs.set(e, old.shift());
    for (const [e, was] of pairs) {
      const name = linkName(c, e.source, e.target);
      if (!was) {
        added.push({ id: e.id, name, kind: 'link', what: [] });
        continue;
      }
      const what: string[] = [];
      if (was.bps !== e.bps) what.push(`speed ${was.cell.attrs.link_speed || 'none'} to ${e.cell.attrs.link_speed || 'none'}`);
      if (was.label.trim() !== e.label.trim()) what.push(`label "${was.label}" to "${e.label}"`);
      const wv = (was.cell.attrs.vlan ?? '').trim();
      const ev = (e.cell.attrs.vlan ?? '').trim();
      if (wv !== ev) what.push(`vlan ${wv || 'none'} to ${ev || 'none'}`);
      if (what.length) changed.push({ id: e.id, name, kind: 'link', what });
    }
    for (const was of old) removed.push({ id: was.id, name: linkName(b, was.source, was.target), kind: 'link', what: [] });
  }
  for (const [key, es] of bLinks) {
    if (cLinks.has(key)) continue;
    for (const was of es) removed.push({ id: was.id, name: linkName(b, was.source, was.target), kind: 'link', what: [] });
  }

  const before = runReview(baseline).findings;
  const now = runReview(current).findings;
  const beforeKeys = new Set(before.map(findingKey));
  const nowKeys = new Set(now.map(findingKey));
  return {
    added,
    removed,
    changed,
    newFindings: now.filter((f) => !beforeKeys.has(findingKey(f))),
    resolvedFindings: before.filter((f) => !nowKeys.has(findingKey(f))),
  };
}
