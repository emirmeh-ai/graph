/**
 * Layered auto-layout behind an interface, so the engine does not care that ELK does the work and tests can run headless.
 * elkjs (EPL-2.0, unmodified) is loaded on first use from its bundled, worker-free build and stays out of the main bundle.
 */
import { lazyOnce } from '../lazyOnce';

export type ArrangeDirection = 'DOWN' | 'UP' | 'RIGHT' | 'LEFT';

export interface ArrangeOptions {
  /** Gap between nodes in the same layer, px. Default 40. */
  nodeSpacing?: number;
  /** Gap between layers, px. Default 80. */
  layerSpacing?: number;
}

export interface LayoutNode {
  id: string;
  w: number;
  h: number;
}
export interface LayoutEdge {
  id: string;
  from: string;
  to: string;
}
export interface LayoutInput {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  direction: ArrangeDirection;
  nodeSpacing: number;
  layerSpacing: number;
}
/** Top-left position per node id, in an arbitrary origin (the caller re-anchors it). */
export type LayoutResult = Map<string, { x: number; y: number }>;

export interface LayoutEngine {
  layout(input: LayoutInput): Promise<LayoutResult>;
}

export const DEFAULT_NODE_SPACING = 40;
export const DEFAULT_LAYER_SPACING = 80;

interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: { id: string; sources: string[]; targets: string[] }[];
  layoutOptions?: Record<string, string>;
}
interface ElkLike {
  layout(graph: ElkNode): Promise<ElkNode>;
}

/** Lazy ELK chunk; a failed load is retried on the next call rather than cached. */
const loadElk = lazyOnce<ElkLike>(() => import('elkjs/lib/elk.bundled.js').then((m) => new (m.default as unknown as new () => ElkLike)()));

/** The ELK "layered" algorithm. Deterministic for the same input. */
export const elkLayout: LayoutEngine = {
  async layout({ nodes, edges, direction, nodeSpacing, layerSpacing }) {
    const result: LayoutResult = new Map();
    if (!nodes.length) return result;
    const ids = new Set(nodes.map((n) => n.id));
    const graph: ElkNode = {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.spacing.nodeNode': String(nodeSpacing),
        'elk.layered.spacing.nodeNodeBetweenLayers': String(layerSpacing),
        'elk.spacing.componentComponent': String(layerSpacing),
      },
      children: nodes.map((n) => ({ id: n.id, width: n.w, height: n.h })),
      edges: edges
        .filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to)
        .map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
    };
    const laid = await (await loadElk()).layout(graph);
    for (const c of laid.children ?? []) result.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
    return result;
  },
};

export interface CompoundNode {
  id: string;
  w: number;
  h: number;
  /** Id of the enclosing group. */
  parent?: string;
}
export interface CompoundGroup {
  id: string;
  parent?: string;
}
export interface CompoundInput {
  nodes: CompoundNode[];
  groups: CompoundGroup[];
  edges: LayoutEdge[];
  direction: ArrangeDirection;
  nodeSpacing?: number;
  layerSpacing?: number;
  /** Space inside a group around its children, px; the top one leaves room for the group's label. Default 20 / 20 / 20 / 40 (left, right, bottom, top). */
  padding?: { top: number; left: number; bottom: number; right: number };
}
export interface CompoundResult {
  /** Top-left of each node, relative to its parent group (or the diagram origin for a top-level node). */
  nodes: Map<string, { x: number; y: number }>;
  /** Bounds of each group, same frame as nodes. */
  groups: Map<string, { x: number; y: number; w: number; h: number }>;
}

/**
 * Layered layout with nesting: every group is sized around its children and laid out with them
 * (ELK `INCLUDE_CHILDREN`), so edges between different groups are routed as one problem. `elkLayout` is untouched.
 * Positions come back relative to the parent group, which is exactly draw.io's child geometry.
 */
export async function elkLayoutCompound(input: CompoundInput): Promise<CompoundResult> {
  const { nodes, groups, edges, direction } = input;
  const nodeSpacing = input.nodeSpacing ?? DEFAULT_NODE_SPACING;
  const layerSpacing = input.layerSpacing ?? DEFAULT_LAYER_SPACING;
  const pad = input.padding ?? { top: 40, left: 20, bottom: 20, right: 20 };
  const result: CompoundResult = { nodes: new Map(), groups: new Map() };
  if (!nodes.length && !groups.length) return result;

  const byId = new Map<string, ElkNode>();
  const groupOpts = { 'elk.padding': `[top=${pad.top},left=${pad.left},bottom=${pad.bottom},right=${pad.right}]` };
  for (const g of groups) byId.set(g.id, { id: g.id, width: 120, height: 80, children: [], layoutOptions: groupOpts }); // size only matters for an empty group
  for (const n of nodes) byId.set(n.id, { id: n.id, width: n.w, height: n.h });
  const root: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.spacing.nodeNode': String(nodeSpacing),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(layerSpacing),
      'elk.spacing.componentComponent': String(layerSpacing),
    },
    children: [],
    edges: edges
      .filter((e) => byId.has(e.from) && byId.has(e.to) && e.from !== e.to)
      .map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  };
  for (const item of [...groups, ...nodes]) {
    const host = item.parent !== undefined ? byId.get(item.parent) : root;
    (host?.children ?? root.children!).push(byId.get(item.id)!);
  }
  const laid = await (await loadElk()).layout(root);
  const walk = (n: ElkNode) => {
    for (const c of n.children ?? []) {
      if (c.children) {
        result.groups.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? 0, h: c.height ?? 0 });
        walk(c);
      } else result.nodes.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
    }
  };
  walk(laid);
  return result;
}
