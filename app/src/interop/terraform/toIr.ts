/** Parsed Terraform to the neutral IR: units (resources, or collapsed modules), containment, module groups, edges. */
import { iconDataUri } from '../../icons';
import { emptyGraph, type IrEdge, type IrGraph, type IrGroup, type IrNode } from '../ir';
import { speedAttrs } from '../speedAttrs';
import { allowedAttrs, cleanText, displayName, explicitBandwidth } from './attrs';
import { assignParents } from './containment';
import { buildEdges, type TfEdge } from './edges';
import type { TfParsed, TfResource } from './parse';
import { containerLevel, typeInfo } from './typeMap';

export type ModuleMode = 'none' | 'groups' | 'collapsed';
export interface TfOptions {
  /** `groups`: draw modules as frames. `collapsed`: draw each top-level module as one box. Default `none`. */
  modules?: ModuleMode;
}

export const GUARD_RESOURCES = 500;

interface Unit {
  res?: TfResource;
  moduleName?: string;
  count: number;
}

const ICON_STYLE = {
  shape: 'image',
  verticalLabelPosition: 'bottom',
  verticalAlign: 'top',
  labelPosition: 'center',
  align: 'center',
  fillColor: 'none',
  strokeColor: 'none',
  imageAspect: 1,
} as const;

export function parseModuleMode(v: string | undefined): ModuleMode {
  return v === 'groups' || v === 'collapsed' ? v : 'none';
}

/** `icons` maps a built-in icon id to its SVG. */
export function tfToIr(parsed: TfParsed, icons: ReadonlyMap<string, string>, opts: TfOptions = {}): IrGraph {
  const mode = opts.modules ?? 'none';
  const g = emptyGraph();
  g.warnings.push(...parsed.warnings);
  const rs = parsed.resources;
  if (!rs.length) throw new Error('No managed resources found (data sources are not drawn).');

  const { edges: resEdges, warnings: edgeWarnings } = buildEdges(parsed);
  g.warnings.push(...edgeWarnings);
  if (parsed.dataSkipped) g.warnings.push(`${parsed.dataSkipped} data source(s) not drawn.`);
  if (rs.length > GUARD_RESOURCES && mode !== 'collapsed') {
    g.warnings.push(`${rs.length} resources: the diagram will be crowded. Import again with modules=collapsed to draw each top-level module as one box.`);
  }

  // Units: one per resource, or (collapsed) one per top-level module.
  const units: Unit[] = [];
  const unitOf: number[] = [];
  const moduleUnit = new Map<string, number>();
  rs.forEach((r, i) => {
    if (mode === 'collapsed' && r.modules.length) {
      const key = r.modules[0];
      let u = moduleUnit.get(key);
      if (u === undefined) {
        u = units.push({ moduleName: key, count: 0 }) - 1;
        moduleUnit.set(key, u);
      }
      units[u].count++;
      unitOf[i] = u;
    } else {
      unitOf[i] = units.push({ res: r, count: 1 }) - 1;
    }
  });
  const seen = new Set<string>();
  const unitEdges: TfEdge[] = [];
  for (const e of resEdges) {
    const from = unitOf[e.from];
    const to = unitOf[e.to];
    const k = `${from}>${to}`;
    if (from === to || seen.has(k)) continue;
    seen.add(k);
    unitEdges.push({ from, to });
  }

  const levels = units.map((u) => (u.res ? containerLevel(u.res.type) : undefined));
  const { parent, edges } = assignParents(levels, unitEdges);

  // Module frames (optional): only for units not already inside a network container.
  const moduleGroups = new Map<string, IrGroup>();
  const moduleParentOf = (u: Unit, i: number): string | undefined => {
    if (mode !== 'groups' || parent[i] !== undefined || !u.res || !u.res.modules.length) return undefined;
    let above: string | undefined;
    for (let d = 1; d <= u.res.modules.length; d++) {
      const path = u.res.modules.slice(0, d);
      const key = path.join('.');
      if (!moduleGroups.has(key)) {
        moduleGroups.set(key, { id: `m${moduleGroups.size + 1}`, label: cleanText(key), attrs: { tf_address: cleanText(key), tf_type: 'module' }, ...(above ? { group: above } : {}) });
      }
      above = moduleGroups.get(key)!.id;
    }
    return above;
  };

  const groupId = new Map<number, string>();
  units.forEach((_, i) => {
    if (levels[i] !== undefined) groupId.set(i, `g${groupId.size + 1}`);
  });
  const nodeId = new Map<number, string>();
  units.forEach((_, i) => {
    if (levels[i] === undefined) nodeId.set(i, `n${nodeId.size + 1}`);
  });
  const idOf = (i: number) => (groupId.get(i) ?? nodeId.get(i)) as string;

  let unknown = 0;
  units.forEach((u, i) => {
    const parentId = parent[i] !== undefined ? idOf(parent[i] as number) : moduleParentOf(u, i);
    const grp = parentId !== undefined ? { group: parentId } : {};
    if (!u.res) {
      const attrs = { tf_address: cleanText(u.moduleName!), tf_type: 'module', tf_resources: String(u.count) };
      g.nodes.push({ id: idOf(i), label: `${cleanText(u.moduleName!)} (${u.count} resource${u.count === 1 ? '' : 's'})`, shape: 'rounded', attrs, ...grp });
      return;
    }
    const r = u.res;
    const info = typeInfo(r.type);
    const attrs = allowedAttrs(r, info.service);
    if (levels[i] !== undefined) {
      const cidr = attrs.tf_cidr;
      g.groups.push({ id: idOf(i), label: `${displayName(r)}${cidr ? ` ${cidr}` : ''} (${cleanText(r.type)})`, attrs, ...grp });
      return;
    }
    const icon = info.icon ? icons.get(info.icon) : undefined;
    if (!info.icon) unknown++;
    const node: IrNode = { id: idOf(i), label: `${displayName(r)} (${cleanText(r.type)})`, attrs, ...grp };
    if (icon) {
      node.shape = 'rounded';
      node.style = { ...ICON_STYLE, image: iconDataUri(icon) };
      node.width = 110;
      node.height = 64;
    } else node.shape = 'rounded';
    g.nodes.push(node);
  });
  g.groups.unshift(...[...moduleGroups.values()]);

  // Link speed only from a resource's own explicit bandwidth field, on the edges that touch it. Two stated speeds on one edge: the slower.
  const bandwidth = new Map<number, string>();
  units.forEach((u, i) => {
    const b = u.res ? explicitBandwidth(u.res) : undefined;
    if (b && Object.keys(speedAttrs(b)).length === 2) bandwidth.set(i, b);
  });
  let n = 0;
  for (const e of edges) {
    const edge: IrEdge = { id: `e${++n}`, from: idOf(e.from), to: idOf(e.to) };
    const stated = [bandwidth.get(e.from), bandwidth.get(e.to)].filter((x): x is string => x !== undefined).map((x) => speedAttrs(x));
    if (stated.length) edge.attrs = stated.reduce((a, b) => (Number(b.link_speed_bps) < Number(a.link_speed_bps) ? b : a));
    g.edges.push(edge);
  }
  if (unknown) g.warnings.push(`${unknown} resource(s) of types without a matching icon are drawn as plain boxes.`);
  return g;
}
