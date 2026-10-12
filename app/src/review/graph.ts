import type { CellInfo } from '../engine/DiagramEngine';
import { htmlToText } from '../engine/htmlText';
import { speedOf } from '../engine/linkSpeed';
import { guessRole, type RoleGuess } from './roles';

export interface GNode {
  id: string;
  name: string;
  cell: CellInfo;
  guess: RoleGuess;
}

export interface GEdge {
  id: string;
  source: string;
  target: string;
  /** Link speed in bits per second; null when blank or not a speed. */
  bps: number | null;
  label: string;
  cell: CellInfo;
}

export interface Graph {
  nodes: Map<string, GNode>;
  edges: GEdge[];
  /** Neighbours by node id, one entry per link (parallel links appear twice). */
  adj: Map<string, { edge: GEdge; other: string }[]>;
}

const isAnnotation = (c: CellInfo): boolean =>
  c.style?.shape === 'note' || (c.style?.strokeColor === 'none' && c.style?.fillColor === 'none');

/**
 * The devices and links of a diagram, as the design check sees them. Left out: hidden cells, free strokes, notes and
 * bare text, containers that nothing is connected to, and links that do not join two devices.
 */
export function buildGraph(cells: readonly CellInfo[]): Graph {
  const parents = new Set(cells.map((c) => c.parent).filter((p): p is string => !!p));
  const live = cells.filter((c) => !c.hidden && !c.free);
  const linked = new Set<string>();
  for (const c of live) if (c.kind === 'edge') [c.source, c.target].forEach((id) => id && linked.add(id));

  const nodes = new Map<string, GNode>();
  for (const c of live) {
    if (c.kind !== 'vertex' || isAnnotation(c)) continue;
    if (parents.has(c.id) && !linked.has(c.id)) continue;
    const name = htmlToText(c.label, false).trim() || c.attrs.hostname?.trim() || c.id;
    nodes.set(c.id, { id: c.id, name, cell: c, guess: guessRole(c, name) });
  }

  const edges: GEdge[] = [];
  const adj = new Map<string, { edge: GEdge; other: string }[]>();
  for (const id of nodes.keys()) adj.set(id, []);
  for (const c of live) {
    if (c.kind !== 'edge' || !c.source || !c.target || c.source === c.target) continue;
    if (!nodes.has(c.source) || !nodes.has(c.target)) continue;
    const edge: GEdge = {
      id: c.id,
      source: c.source,
      target: c.target,
      bps: speedOf(c.attrs).bps,
      label: htmlToText(c.label, false).trim(),
      cell: c,
    };
    edges.push(edge);
    adj.get(c.source)!.push({ edge, other: c.target });
    adj.get(c.target)!.push({ edge, other: c.source });
  }
  return { nodes, edges, adj };
}

/** Connected components, largest first (undirected). */
export function components(g: Graph, skip?: string): string[][] {
  const seen = new Set<string>(skip ? [skip] : []);
  const out: string[][] = [];
  for (const start of g.nodes.keys()) {
    if (seen.has(start)) continue;
    const comp: string[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const id = stack.pop()!;
      comp.push(id);
      for (const { other } of g.adj.get(id) ?? []) if (!seen.has(other)) (seen.add(other), stack.push(other));
    }
    out.push(comp);
  }
  return out.sort((a, b) => b.length - a.length);
}
