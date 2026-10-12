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
  for (const n of b.nodes.values()) {
    if (c.nodes.has(n.id) && !used.has(n.id)) (map.set(n.id, n.id), used.add(n.id));
  }
  for (const n of b.nodes.values()) {
    if (map.has(n.id)) continue;
    const bs = bNames.get(n.name) ?? [];
    const cs = (cNames.get(n.name) ?? []).filter((id) => !used.has(id));
    if (bs.length === 1 && cs.length === 1) (map.set(n.id, cs[0]!), used.add(cs[0]!));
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

  for (const [key, es] of cLinks) {
    const old = bLinks.get(key) ?? [];
    es.forEach((e, i) => {
      const name = linkName(c, e.source, e.target);
      const was = old[i];
      if (!was) return added.push({ id: e.id, name, kind: 'link', what: [] });
      const what: string[] = [];
      if (was.bps !== e.bps) what.push(`speed ${was.cell.attrs.link_speed || 'none'} to ${e.cell.attrs.link_speed || 'none'}`);
      if (was.label !== e.label) what.push(`label "${was.label}" to "${e.label}"`);
      if ((was.cell.attrs.vlan ?? '') !== (e.cell.attrs.vlan ?? '')) what.push(`vlan ${was.cell.attrs.vlan || 'none'} to ${e.cell.attrs.vlan || 'none'}`);
      if (what.length) changed.push({ id: e.id, name, kind: 'link', what });
    });
    for (const was of old.slice(es.length)) removed.push({ id: was.id, name: linkName(b, was.source, was.target), kind: 'link', what: [] });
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
