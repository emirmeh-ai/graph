/**
 * Layered auto-layout behind an interface, so the engine does not care that ELK does the work and tests can run headless.
 * elkjs (EPL-2.0, unmodified) is loaded on first use from its bundled, worker-free build and stays out of the main bundle.
 */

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

let elk: Promise<ElkLike> | undefined;

function loadElk(): Promise<ElkLike> {
  elk ??= import('elkjs/lib/elk.bundled.js').then((m) => new (m.default as unknown as new () => ElkLike)());
  return elk;
}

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
        'elk.edgeRouting': 'ORTHOGONAL',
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
