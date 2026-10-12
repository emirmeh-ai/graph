import type { CellInfo } from '../engine/DiagramEngine';
import { buildGraph } from './graph';

export type BlastMode = 'downstream' | 'upstream' | 'both';

export interface BlastResult {
  /** Devices reached, with the number of links from the nearest selected device. The selected devices are not included. */
  reached: Map<string, number>;
  /** Links walked to get there. */
  links: Set<string>;
}

/**
 * Where a failure at the selected devices could reach. Direction is the one the links are drawn in (source to target)
 * unless `ignoreDirection`, which cable diagrams need since their links have no direction. A selected link counts as
 * its two ends.
 */
export function blastRadius(cells: readonly CellInfo[], selected: readonly string[], mode: BlastMode, ignoreDirection = false): BlastResult {
  const g = buildGraph(cells);
  const seeds = new Set<string>();
  for (const id of selected) {
    if (g.nodes.has(id)) seeds.add(id);
    const e = g.edges.find((x) => x.id === id);
    if (e) (seeds.add(e.source), seeds.add(e.target));
  }
  const reached = new Map<string, number>();
  const links = new Set<string>();
  const dist = new Map<string, number>([...seeds].map((s) => [s, 0]));
  const queue = [...seeds];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const { edge, other } of g.adj.get(id)!) {
      const forward = edge.source === id;
      const allowed = ignoreDirection || mode === 'both' || (mode === 'downstream' ? forward : !forward);
      if (!allowed) continue;
      links.add(edge.id);
      if (dist.has(other)) continue;
      dist.set(other, dist.get(id)! + 1);
      reached.set(other, dist.get(id)! + 1);
      queue.push(other);
    }
  }
  return { reached, links };
}
