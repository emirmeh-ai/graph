/**
 * The neutral graph every importer (Mermaid, Terraform, CDP/LLDP, and later `.vsdx`) produces before layout.
 * It carries structure only: no positions. `toModel.ts` turns it plus a layout into a draw.io `<mxGraphModel>`.
 */
import type { ArrangeDirection } from '../engine/arrange';
import type { ConnectorType, ShapeKind } from '../engine/DiagramEngine';

export interface IrNode {
  /** Unique across nodes, groups and edges. Never "0" or "1" (draw.io's root and default layer). */
  id: string;
  /** Plain text; it is written with `html=0` and never interpreted as markup. */
  label: string;
  shape?: ShapeKind;
  /** Extra style keys (for example an icon's `shape=image;image=...`); overrides the shape's own style. */
  style?: Record<string, string | number>;
  /** Custom attributes, written as `<object>` attributes (`role`, `mgmt_ip`, `tf_address`, ...). */
  attrs?: Record<string, string>;
  /** Id of the containing group, when nested. */
  group?: string;
  /** Size hint in px; defaults to the shape's default size. */
  width?: number;
  height?: number;
}

export interface IrGroup {
  id: string;
  label: string;
  attrs?: Record<string, string>;
  /** Id of the enclosing group, when nested. */
  group?: string;
}

export interface IrEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  attrs?: Record<string, string>;
  connectorType?: ConnectorType;
  /** Extra style keys (arrowheads, dashes); overrides the routing preset. */
  style?: Record<string, string | number>;
}

export interface IrGraph {
  nodes: IrNode[];
  edges: IrEdge[];
  groups: IrGroup[];
  /** Layout direction the source asked for (Mermaid `LR`, ...). Default DOWN. */
  direction?: ArrangeDirection;
  /** Diagram-wide settings written on the layer (animation scenes, flow mode); see MaxGraphEngine documentAttr. */
  docAttrs?: Record<string, string>;
  /** Things the importer skipped or changed; shown to the user after the import. */
  warnings: string[];
}

export const emptyGraph = (): IrGraph => ({ nodes: [], edges: [], groups: [], warnings: [] });

/** Throws a plain Error naming the first structural problem, so importers cannot emit a model that fails later and confusingly. */
export function validateGraph(g: IrGraph): void {
  const ids = new Set<string>();
  const claim = (id: string, what: string) => {
    if (id === '0' || id === '1') throw new Error(`${what} id "${id}" is reserved`);
    if (ids.has(id)) throw new Error(`Duplicate id "${id}"`);
    ids.add(id);
  };
  for (const gr of g.groups) claim(gr.id, 'Group');
  for (const n of g.nodes) claim(n.id, 'Node');
  for (const e of g.edges) claim(e.id, 'Edge');
  const groupIds = new Set(g.groups.map((x) => x.id));
  const vertexIds = new Set([...groupIds, ...g.nodes.map((n) => n.id)]);
  for (const x of [...g.groups, ...g.nodes]) if (x.group !== undefined && !groupIds.has(x.group)) throw new Error(`"${x.id}" is in unknown group "${x.group}"`);
  for (const e of g.edges) if (!vertexIds.has(e.from) || !vertexIds.has(e.to)) throw new Error(`Edge "${e.id}" has an unknown end`);
  const parent = new Map(g.groups.map((x) => [x.id, x.group]));
  for (const start of groupIds) {
    const seen = new Set<string>();
    for (let p: string | undefined = start; p !== undefined; p = parent.get(p)) {
      if (seen.has(p)) throw new Error(`Group "${start}" contains itself`);
      seen.add(p);
    }
  }
}
