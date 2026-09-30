/**
 * Dependencies between resources: `depends_on`, the plan's configuration references (followed through module
 * variables and outputs), and, for state, exact id/arn matches between one resource's values and another's identity.
 * Direction is dependent to dependency. Deduplicated, no self edges, data sources never appear (the parser drops them).
 * Attribute values are only compared here, never copied.
 */
import { containerLevel } from './typeMap';
import { own, parseAddress, scopeKey, splitDots, type TfParsed, type TfResource } from './parse';

export interface TfEdge {
  from: number;
  to: number;
}

const MAX_TARGETS_PER_REF = 20;
const MAX_STRINGS_PER_RESOURCE = 4000;
const MAX_REF_DEPTH = 8;

const stripIndex = (seg: string) => {
  const i = seg.indexOf('[');
  return i < 0 ? seg : seg.slice(0, i);
};

interface Target {
  scope: string[];
  key: string;
}

/** Follows `var.x` up through the module call and `module.m.out` down through the outputs, to resource references. */
function resolveRef(parsed: TfParsed, scope: string[], ref: string, depth: number, out: Target[]): void {
  const cfg = parsed.config;
  if (!cfg || depth > MAX_REF_DEPTH) return;
  const seg = splitDots(ref).map(stripIndex);
  const head = seg[0];
  if (head === 'var') {
    if (scope.length === 0 || !seg[1]) return;
    const refs = cfg.calls.get(scopeKey(scope))?.get(seg[1]) ?? [];
    for (const r of refs) resolveRef(parsed, scope.slice(0, -1), r, depth + 1, out);
  } else if (head === 'module') {
    if (!seg[1] || !seg[2]) return;
    const child = [...scope, seg[1]];
    for (const r of cfg.outputs.get(`${scopeKey(child)}:${seg[2]}`) ?? []) resolveRef(parsed, child, r, depth + 1, out);
  } else if (head === 'data') {
    // A data source is not drawn, but it is often the indirection to the real resource (`data.azurerm_resource_group.x`
    // whose name comes from a variable). Follow its own references.
    if (!seg[1] || !seg[2]) return;
    for (const r of cfg.resources.get(`${scopeKey(scope)}|data.${seg[1]}.${seg[2]}`)?.refs ?? []) resolveRef(parsed, scope, r, depth + 1, out);
  } else if (['local', 'each', 'count', 'path', 'terraform', 'self'].includes(head)) {
    return;
  } else if (seg.length >= 2 && head && seg[1]) {
    out.push({ scope, key: `${head}.${seg[1]}` });
  }
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((x, i) => x === b[i]);

export function buildEdges(parsed: TfParsed): { edges: TfEdge[]; warnings: string[] } {
  const rs = parsed.resources;
  const warnings: string[] = [];
  const seen = new Set<string>();
  const edges: TfEdge[] = [];
  const add = (from: number, to: number) => {
    if (from === to) return;
    const k = `${from}>${to}`;
    if (seen.has(k)) return;
    seen.add(k);
    edges.push({ from, to });
  };

  const byConfig = new Map<string, number[]>();
  const byAddress = new Map<string, number[]>();
  rs.forEach((r, i) => {
    const ck = `${scopeKey(r.scope)}|${r.type}.${r.name}`;
    byConfig.set(ck, [...(byConfig.get(ck) ?? []), i]);
    const base = `${r.modules.join('.')}${r.modules.length ? '.' : ''}${r.type}.${r.name}`;
    byAddress.set(base, [...(byAddress.get(base) ?? []), i]);
  });

  const link = (fromIdx: number, targets: Target[]) => {
    const a = rs[fromIdx];
    for (const t of targets) {
      let cands = (byConfig.get(`${scopeKey(t.scope)}|${t.key}`) ?? []).filter((c) => {
        const b = rs[c];
        return isPrefix(a.modules, b.modules) || isPrefix(b.modules, a.modules);
      });
      const same = cands.filter((c) => rs[c].index === a.index && rs[c].modules.join('.') === a.modules.join('.'));
      if (a.index !== undefined && same.length) cands = same;
      if (cands.length > MAX_TARGETS_PER_REF) {
        warnings.push(`${a.address} refers to more than ${MAX_TARGETS_PER_REF} instances of ${t.key}; only the first ${MAX_TARGETS_PER_REF} are linked.`);
        cands = cands.slice(0, MAX_TARGETS_PER_REF);
      }
      for (const c of cands) add(fromIdx, c);
    }
  };

  let moduleDeps = 0;
  const explicit = (i: number, deps: string[]) => {
    const a = rs[i];
    for (const d of deps) {
      const p = parseAddress(d);
      if (!p) {
        moduleDeps++;
        continue;
      }
      if (p.mode === 'data') continue;
      // `depends_on` holds config-relative addresses; in state they are absolute. Try relative to the resource's module first.
      const rel = `${a.modules.join('.')}${a.modules.length ? '.' : ''}${p.type}.${p.name}`;
      const hit = byAddress.get(rel) ?? byAddress.get(`${p.modules.join('.')}${p.modules.length ? '.' : ''}${p.type}.${p.name}`) ?? [];
      for (const c of hit.slice(0, MAX_TARGETS_PER_REF)) add(i, c);
    }
  };

  const cfg = parsed.config;
  rs.forEach((r, i) => {
    explicit(i, r.dependsOn);
    if (cfg) {
      const c = cfg.resources.get(`${scopeKey(r.scope)}|${r.type}.${r.name}`);
      if (c) {
        explicit(i, c.dependsOn);
        const targets: Target[] = [];
        for (const ref of c.refs) resolveRef(parsed, r.scope, ref, 0, targets);
        link(i, targets);
      }
    }
  });
  if (moduleDeps) warnings.push(`${moduleDeps} module-level depends_on entr${moduleDeps === 1 ? 'y' : 'ies'} ignored.`);

  if (parsed.source === 'state') matchIds(rs, add);
  matchNames(rs, add);
  return { edges, warnings };
}

const isSensitive = (sens: unknown, key: string) => own(sens, key) === true;

/** Exact id/arn/self_link matches. Ids owned by more than one resource, or shorter than 6 chars, are ignored. */
function matchIds(rs: TfResource[], add: (from: number, to: number) => void): void {
  const owner = new Map<string, number>();
  const dup = new Set<string>();
  rs.forEach((r, i) => {
    for (const k of ['id', 'arn', 'self_link']) {
      const v = own(r.values, k);
      if (typeof v !== 'string' || v.length < 6 || isSensitive(r.sensitive, k)) continue;
      if (owner.has(v) && owner.get(v) !== i) dup.add(v);
      else owner.set(v, i);
    }
  });
  for (const d of dup) owner.delete(d);
  if (!owner.size) return;
  rs.forEach((r, i) => {
    let budget = MAX_STRINGS_PER_RESOURCE;
    const walk = (v: unknown, sens: unknown, depth: number) => {
      if (budget <= 0 || depth > 10 || sens === true) return;
      if (typeof v === 'string') {
        budget--;
        const o = owner.get(v);
        if (o !== undefined) add(i, o);
      } else if (Array.isArray(v)) {
        v.forEach((x, n) => walk(x, Array.isArray(sens) ? sens[n] : undefined, depth + 1));
      } else if (typeof v === 'object' && v !== null) {
        for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k], own(sens, k), depth + 1);
      }
    };
    walk(r.values, r.sensitive, 0);
  });
}

/** Keys that name a container by its `name` (Azure and GCP refer to networks that way), and the container types they may name. */
const NAME_KEYS: Record<string, string[]> = {
  resource_group_name: ['azurerm_resource_group'],
  virtual_network_name: ['azurerm_virtual_network'],
  network: ['google_compute_network'],
  network_name: ['google_compute_network'],
  subnetwork: ['google_compute_subnetwork'],
};

function matchNames(rs: TfResource[], add: (from: number, to: number) => void): void {
  const byName = new Map<string, number[]>();
  rs.forEach((r, i) => {
    if (containerLevel(r.type) === undefined) return;
    const n = own(r.values, 'name');
    if (typeof n === 'string' && n && own(r.sensitive, 'name') !== true) byName.set(n, [...(byName.get(n) ?? []), i]);
  });
  if (!byName.size) return;
  rs.forEach((r, i) => {
    for (const key of Object.keys(NAME_KEYS)) {
      const v = own(r.values, key);
      if (typeof v !== 'string' || own(r.sensitive, key) === true) continue;
      const cands = (byName.get(v.slice(v.lastIndexOf('/') + 1)) ?? []).filter((c) => NAME_KEYS[key].includes(rs[c].type));
      if (cands.length === 1) add(i, cands[0]);
    }
  });
}
