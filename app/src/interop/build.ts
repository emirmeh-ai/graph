import { elkLayoutCompound } from '../engine/arrange';
import { SHAPE_SIZES } from '../engine/presets';
import type { IrGraph } from './ir';
import { toModel } from './toModel';

/** Lays an IR out (nested, layered, in the direction the source asked for) and returns the `<mxGraphModel>`. */
export async function irToModel(ir: IrGraph): Promise<string> {
  const layout = await elkLayoutCompound({
    nodes: ir.nodes.map((n) => {
      const size = SHAPE_SIZES[n.shape ?? 'rounded'];
      return { id: n.id, w: n.width ?? size.width, h: n.height ?? size.height, parent: n.group };
    }),
    groups: ir.groups.map((g) => ({ id: g.id, parent: g.group })),
    edges: ir.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
    direction: ir.direction ?? 'DOWN',
  });
  return toModel(ir, layout);
}
