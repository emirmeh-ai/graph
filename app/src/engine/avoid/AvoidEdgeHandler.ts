import { EdgeHandler, type Cell, type CellState, type Point } from '@maxgraph/core';

/**
 * Edge handler for libavoid-routed edges: any manual waypoint edit (drag, add, remove) also pins the edge,
 * so the router stops overwriting the user's waypoints. Pin and edit share one transaction, hence one undo step.
 * `pin` is only called for real edits, not for the clone-drag preview variant.
 */
export class AvoidEdgeHandler extends EdgeHandler {
  constructor(
    state: CellState,
    private readonly pin: (edge: Cell) => void,
  ) {
    super(state);
  }

  override changePoints(edge: Cell, points: Point[], clone: boolean): Cell {
    let result = edge;
    this.graph.batchUpdate(() => {
      result = super.changePoints(edge, points, clone);
      if (!clone) this.pin(result);
    });
    return result;
  }

  override addPointAt(state: CellState, x: number, y: number): void {
    this.graph.batchUpdate(() => {
      super.addPointAt(state, x, y);
      this.pin(state.cell);
    });
  }

  override removePoint(state: CellState, index: number): void {
    this.graph.batchUpdate(() => {
      super.removePoint(state, index);
      this.pin(state.cell);
    });
  }
}
