import { EdgeHandler, type Cell, type CellState, type InternalMouseEvent, type Point } from '@maxgraph/core';

const pointsKey = (edge: Cell) => JSON.stringify(edge.getGeometry()?.points ?? []);

/**
 * Edge handler for libavoid-routed edges: any manual waypoint edit (drag, add, remove) also pins the edge,
 * so the router stops overwriting the user's waypoints. Pin and edit share one transaction, hence one undo step.
 * Shift-click on an edge adds a waypoint and shift-click on a waypoint removes it, for these edges only
 * (maxGraph's global flags for this stay off so other edges are unaffected).
 */
export class AvoidEdgeHandler extends EdgeHandler {
  constructor(
    state: CellState,
    private readonly pin: (edge: Cell) => void,
  ) {
    super(state);
  }

  override mouseDown(sender: Parameters<EdgeHandler['mouseDown']>[0], me: InternalMouseEvent): void {
    if (!me.isConsumed() && this.graph.isEnabled()) {
      const handle = this.getHandleForEvent(me);
      // Only a press on this edge: Shift-click elsewhere (a shape, another edge) extends the selection instead.
      if (handle === null && me.getState() === this.state && this.isAddPointEvent(me.getEvent())) {
        this.addPoint(this.state, me.getEvent());
        me.consume();
        this.swallowClick(me);
        return;
      }
      // Only a real bend: the terminals and the label handle must still get their normal press.
      if (handle !== null && handle > 0 && handle < this.abspoints.length - 1 && this.isRemovePointEvent(me.getEvent())) {
        this.removePoint(this.state, handle);
        me.consume();
        this.swallowClick(me);
        return;
      }
    }
    super.mouseDown(sender, me);
  }

  /**
   * Shift is also the selection toggle key, so the release of a waypoint press would otherwise reach Graph.click and
   * deselect the edge. The edit may recreate this handler, so a one-shot graph listener consumes that release instead.
   */
  private swallowClick(press: InternalMouseEvent): void {
    const graph = this.graph;
    const listener = {
      // Added while the press is still being dispatched, so it sees that press too; only a later press cancels it.
      mouseDown: (_sender: unknown, down: InternalMouseEvent) => {
        if (down !== press) graph.removeMouseListener(listener);
      },
      mouseMove: () => {},
      mouseUp: (_sender: unknown, up: InternalMouseEvent) => {
        up.consume();
        graph.removeMouseListener(listener);
      },
    };
    graph.addMouseListener(listener);
  }

  /** Ctrl-drag clones the edge; the clone carries the hand-placed points, so it is pinned too. */
  override changePoints(edge: Cell, points: Point[], clone: boolean): Cell {
    let result = edge;
    this.graph.batchUpdate(() => {
      result = super.changePoints(edge, points, clone);
      this.pin(result);
    });
    return result;
  }

  override addPointAt(state: CellState, x: number, y: number): void {
    this.pinIfPointsChanged(state.cell, () => super.addPointAt(state, x, y));
  }

  override removePoint(state: CellState, index: number): void {
    this.pinIfPointsChanged(state.cell, () => super.removePoint(state, index));
  }

  private pinIfPointsChanged(edge: Cell, edit: () => void): void {
    this.graph.batchUpdate(() => {
      const before = pointsKey(edge);
      edit();
      if (pointsKey(edge) !== before) this.pin(edge);
    });
  }
}
