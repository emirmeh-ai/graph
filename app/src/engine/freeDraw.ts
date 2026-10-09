import type { Point } from './DiagramEngine';

/** What a drawing tool makes: a plain line, a line with an arrowhead, or a freehand stroke. */
export type DrawKind = 'line' | 'arrow' | 'pen';

/** Most points a freehand stroke keeps after simplifying; a longer stroke is simplified harder. */
export const MAX_PEN_POINTS = 200;
/** A stroke shorter than this (view px) is a click, not a drawing. */
export const MIN_DRAW_LENGTH = 4;

const distToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** Ramer-Douglas-Peucker: drops points closer than `epsilon` to the line through their neighbours. Keeps the first and last. */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points.slice();
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  // Iterative, so a 10,000-point stroke cannot overflow the call stack.
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = distToSegment(points[i]!, points[lo]!, points[hi]!);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > epsilon && at > 0) {
      keep[at] = true;
      stack.push([lo, at], [at, hi]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A freehand stroke as at most MAX_PEN_POINTS points: simplifies at `epsilon`, then harder until it fits. */
export function simplifyStroke(points: Point[], epsilon: number): Point[] {
  let eps = epsilon;
  let out = simplify(points, eps);
  while (out.length > MAX_PEN_POINTS) {
    eps *= 1.5;
    out = simplify(points, eps);
  }
  return out;
}

/** The end of a straight stroke from `start`, snapped to the nearest 45 degrees when `constrain` (Shift) is held. */
export function constrainTo45(start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return end;
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len };
}

export interface FreeDrawHost {
  container: HTMLElement;
  /** The group the preview is drawn into (view space), or null. */
  overlayHost(): SVGGElement | null;
  /** True while the canvas is being panned (the hand tool or held Space), so a press is not a stroke. */
  panning(): boolean;
  /** Diagram point under a client point (null outside the canvas). */
  clientToGraph(client: Point): Point | null;
  /** View-space point (zoom and pan applied) for a client point. */
  clientToView(client: Point): Point;
  scale(): number;
  snap(v: number): number;
  /** Colour of the preview stroke. */
  strokeColour(): string;
  /** Called with diagram-space points when a stroke is finished. Returns false when nothing could be created. */
  commit(kind: DrawKind, points: Point[]): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Turns pointer drags on the canvas into line, arrow and pen strokes while one of those tools is active. It takes the
 * events in the capture phase and stops them, so maxGraph never sees a press that belongs to a drawing. Escape cancels a
 * stroke in progress. Nothing here touches the model until `commit`.
 */
export class FreeDraw {
  private kind: DrawKind | null = null;
  private pointerId: number | null = null;
  /** View-space points, for the preview and for the pen's sampling distance. */
  private view: Point[] = [];
  /** Diagram-space points. */
  private graph: Point[] = [];
  private preview: SVGPathElement | null = null;

  private readonly onDown = (e: PointerEvent) => this.down(e);
  private readonly onMove = (e: PointerEvent) => this.move(e);
  private readonly onUp = (e: PointerEvent) => this.up(e);
  private readonly onCancel = () => this.cancel();
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.pointerId !== null) this.cancel();
  };
  /** Mouse and touch events that follow a pointerdown are stopped too, in case the engine listens to those. */
  private readonly swallow = (e: Event) => {
    if (this.kind) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  constructor(private readonly host: FreeDrawHost) {
    const c = host.container;
    c.addEventListener('pointerdown', this.onDown, true);
    c.addEventListener('mousedown', this.swallow, true);
    c.addEventListener('touchstart', this.swallow, { capture: true, passive: false });
    c.ownerDocument.addEventListener('keydown', this.onKey);
  }

  setKind(kind: DrawKind | null): void {
    if (this.kind !== kind) this.cancel();
    this.kind = kind;
    this.host.container.style.touchAction = kind ? 'none' : '';
  }

  destroy(): void {
    this.cancel();
    const c = this.host.container;
    c.removeEventListener('pointerdown', this.onDown, true);
    c.removeEventListener('mousedown', this.swallow, true);
    c.removeEventListener('touchstart', this.swallow, true);
    c.ownerDocument.removeEventListener('keydown', this.onKey);
    c.style.touchAction = '';
  }

  private down(e: PointerEvent): void {
    if (!this.kind || e.button !== 0 || !e.isPrimary || this.pointerId !== null || this.host.panning()) return; // Space held: the engine pans
    e.stopPropagation();
    e.preventDefault();
    // The press is swallowed, so focus would stay on the toolbar radio and Delete or the tool keys would be ignored.
    this.host.container.focus({ preventScroll: true });
    const start = this.host.clientToGraph({ x: e.clientX, y: e.clientY });
    if (!start) return;
    this.pointerId = e.pointerId;
    this.view = [this.host.clientToView({ x: e.clientX, y: e.clientY })];
    this.graph = [start];
    const c = this.host.container;
    c.setPointerCapture?.(e.pointerId);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onCancel);
    const parent = this.host.overlayHost();
    if (parent) {
      const path = parent.ownerDocument.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', this.host.strokeColour());
      path.setAttribute('stroke-width', '2');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('pointer-events', 'none');
      parent.appendChild(path);
      this.preview = path;
    }
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId || !this.kind) return;
    const g = this.host.clientToGraph({ x: e.clientX, y: e.clientY });
    if (!g) return;
    const v = this.host.clientToView({ x: e.clientX, y: e.clientY });
    if (this.kind === 'pen') {
      const last = this.view[this.view.length - 1]!;
      if (Math.hypot(v.x - last.x, v.y - last.y) < 3) return; // sample at 3 px or more
      this.view.push(v);
      this.graph.push(g);
    } else {
      let end = g;
      if (e.shiftKey) end = constrainTo45(this.graph[0]!, end);
      const s = this.host.scale();
      const origin = this.view[0]!;
      const first = this.graph[0]!;
      this.graph = [first, end];
      this.view = [origin, { x: origin.x + (end.x - first.x) * s, y: origin.y + (end.y - first.y) * s }];
    }
    this.draw();
  }

  private up(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId || !this.kind) return;
    const kind = this.kind;
    const view = this.view;
    const graph = this.graph;
    this.finish();
    const first = view[0]!;
    const last = view[view.length - 1]!;
    if (view.length < 2 || (kind !== 'pen' && Math.hypot(last.x - first.x, last.y - first.y) < MIN_DRAW_LENGTH)) return; // a click
    if (kind === 'pen') {
      const strokeLen = view.reduce((n, p, i) => (i ? n + Math.hypot(p.x - view[i - 1]!.x, p.y - view[i - 1]!.y) : 0), 0);
      if (strokeLen < MIN_DRAW_LENGTH) return;
      const eps = 1.5 / Math.max(this.host.scale(), 0.01);
      this.host.commit(kind, simplifyStroke(graph, eps));
      return;
    }
    // A straight stroke ends on the grid when it started on it, like a shape drop does.
    const a = graph[0]!;
    const b = graph[1]!;
    this.host.commit(kind, [
      { x: this.host.snap(a.x), y: this.host.snap(a.y) },
      { x: this.host.snap(b.x), y: this.host.snap(b.y) },
    ]);
  }

  private cancel(): void {
    this.finish();
  }

  private finish(): void {
    const c = this.host.container;
    if (this.pointerId !== null) {
      try {
        c.releasePointerCapture?.(this.pointerId);
      } catch {
        // The capture was already gone.
      }
    }
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onCancel);
    this.preview?.remove();
    this.preview = null;
    this.pointerId = null;
    this.view = [];
    this.graph = [];
  }

  private draw(): void {
    if (!this.preview) return;
    this.preview.setAttribute('d', this.view.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '));
  }
}
