import { ConnectorShape, type AbstractCanvas2D, type Point } from '@maxgraph/core';
import { computeHops, type JumpStyle, type Pt } from './jumps';

export const JUMP_STYLE_KEY = 'jumpStyle';
export const JUMP_SIZE_KEY = 'jumpSize';
export const DEFAULT_JUMP_SIZE = 6;

const JUMP_STYLES = new Set<string>(['arc', 'gap', 'sharp']);

/**
 * The default edge shape: identical to ConnectorShape unless the edge's style has draw.io's `jumpStyle`,
 * in which case it hops over the edges drawn before it (earlier in the view's state order), so every
 * crossing is hopped by exactly one of the two edges.
 */
export class JumpConnectorShape extends ConnectorShape {
  override paintLine(c: AbstractCanvas2D, pts: Point[], rounded?: boolean): void {
    const style = this.style as Record<string, unknown> | null;
    const jump = String(style?.[JUMP_STYLE_KEY] ?? '');
    const state = this.state;
    if (!JUMP_STYLES.has(jump) || !state || !state.view.states.has(state.cell)) return super.paintLine(c, pts, rounded);

    const size = Number(style?.[JUMP_SIZE_KEY]);
    const others: Pt[][] = [];
    for (const [cell, other] of state.view.states) {
      if (other === state) break;
      if (!cell.isEdge()) continue;
      const abs = other.absolutePoints;
      if (abs.length >= 2 && abs.every((p) => p)) others.push(abs as Point[]);
    }
    const segs = computeHops(pts, others, jump as JumpStyle, size > 0 ? size : DEFAULT_JUMP_SIZE);
    // Known limitation: a hopping edge is drawn with sharp corners (rounded corners are only kept while nothing
    // is crossed), since replaying rounded corners around hops would mean re-implementing addPoints.
    // No crossings: the plain polyline, so rounded corners still apply.
    if (segs.length === pts.length) return super.paintLine(c, pts, rounded);

    c.begin();
    for (const s of segs) {
      if (s.op === 'moveTo') c.moveTo(s.x, s.y);
      else if (s.op === 'lineTo') c.lineTo(s.x, s.y);
      else c.quadTo(s.cx, s.cy, s.x, s.y);
    }
    c.stroke();
  }
}
