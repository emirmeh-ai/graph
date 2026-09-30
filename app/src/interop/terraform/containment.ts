/**
 * Which unit sits inside which network container. Levels come from `typeMap.containerLevel`
 * (AWS VPC 1 > subnet 2; Azure resource group 1 > vnet 2 > subnet 3; GCP network 1 > subnetwork 2).
 * A unit is placed in the deepest container it refers to whose level is lower than its own, so nesting cannot loop.
 * Edges from a unit to one of its own ancestors say nothing the frame does not, and are dropped.
 */
import type { TfEdge } from './edges';

export interface Containment {
  /** Parent container unit per unit, or undefined. */
  parent: (number | undefined)[];
  /** Edges left after dropping child-to-ancestor ones. */
  edges: TfEdge[];
}

export function assignParents(levels: (number | undefined)[], edges: TfEdge[]): Containment {
  const parent: (number | undefined)[] = levels.map(() => undefined);
  for (const e of edges) {
    const lt = levels[e.to];
    if (lt === undefined) continue;
    const lf = levels[e.from];
    if (lf !== undefined && lt >= lf) continue;
    const cur = parent[e.from];
    if (cur === undefined || lt > (levels[cur] as number) || (lt === levels[cur] && e.to < cur)) parent[e.from] = e.to;
  }
  const ancestors = (i: number): Set<number> => {
    const s = new Set<number>();
    for (let p = parent[i]; p !== undefined && !s.has(p); p = parent[p]) s.add(p);
    return s;
  };
  const kept = edges.filter((e) => !ancestors(e.from).has(e.to));
  return { parent, edges: kept };
}
