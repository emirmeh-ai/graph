import type { DiagramEngine } from '../engine/DiagramEngine';
import type { TimelineClock } from './clock';
import { readFlows, type Flow } from './flows';
import { effectiveFlowRate, type FlowRate } from './rate';
import { PathTable, dashOffset, particleDistances } from './sampler';

const NS = 'http://www.w3.org/2000/svg';
const DOT_RADIUS = 5.5;
const DASH = 8;
const GAP = 10;
/** Most particles drawn across all flows; beyond it flows draw fewer, so a huge file cannot freeze the page. */
const MAX_DOTS = 3000;

interface FlowView {
  flow: Flow;
  /** Speed and dot spacing in force: from the link speed when the flow follows it, else the stored speed. */
  rate: FlowRate;
  /** What the sampler and dash offset read: the effective speed with the flow's start offset. */
  timing: { speed: number; offset: number };
  /** Particle flows own a pool of circles that grows with the path; dash flows own one or two paths (forward, reverse). */
  dots: SVGCircleElement[];
  dashes: SVGPathElement[];
  /** How many dots are currently visible, so visibility is written only when it changes. */
  shown: number;
}

interface EdgeView {
  d: string;
  table: PathTable | null;
  signature: string;
  group: SVGGElement;
  flows: FlowView[];
}

/**
 * Draws the flows of every visible edge in one SVG group above the diagram. The clock is read, never
 * written, so play, pause and scrub stay correct while edges are added, removed, re-routed or edited:
 * every frame is a pure function of the clock time and the current paths.
 */
export class AnimationOverlay {
  private readonly root: SVGGElement;
  private readonly views = new Map<string, EdgeView>();
  private flowsByEdge = new Map<string, { flow: Flow; rate: FlowRate }[]>();
  private geometryDirty = true;
  private frame = 0;
  private dotBudget = MAX_DOTS;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeClock: () => void;
  private readonly probe: SVGPathElement;
  private readonly point = { x: 0, y: 0 };
  /** Called after every frame drawn, with the clock time; the UI uses it to move the scrub bar. */
  onFrame?: (time: number) => void;

  constructor(
    private readonly engine: DiagramEngine,
    private readonly clock: TimelineClock,
  ) {
    const host = engine.overlayHost();
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('pointer-events', 'none');
    this.root.setAttribute('data-anim-overlay', '');
    host?.appendChild(this.root);
    this.probe = document.createElementNS(NS, 'path');
    this.readFlows();
    this.unsubscribe = engine.subscribe((e) => {
      if (e.type === 'change' || e.type === 'load') {
        // Router output is derived from geometry; it never edits attributes, so skip the rescan.
        if (!(e.type === 'change' && e.derived)) this.readFlows();
        this.geometryDirty = true;
        this.requestFrame();
      } else if (e.type === 'geometry') {
        this.geometryDirty = true;
        this.requestFrame();
      }
    });
    this.unsubscribeClock = clock.subscribe(() => this.requestFrame());
    this.requestFrame();
  }

  /** Schedules one frame (the loop keeps itself going while the clock plays). */
  requestFrame(): void {
    if (this.frame || typeof requestAnimationFrame === 'undefined') return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      this.draw(this.clock.tick(now));
      if (this.clock.playing) this.requestFrame();
    });
  }

  /** Draws the frame for a clock time now; also the entry point for tests. */
  draw(time: number): void {
    if (this.geometryDirty) {
      this.geometryDirty = false;
      this.syncViews();
    }
    this.dotBudget = MAX_DOTS;
    for (const view of this.views.values()) this.drawEdge(view, time);
    this.onFrame?.(time);
  }

  /** Number of flows currently drawn. */
  flowCount(): number {
    let n = 0;
    for (const v of this.views.values()) n += v.flows.length;
    return n;
  }

  dispose(): void {
    this.unsubscribe();
    this.unsubscribeClock();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.root.remove();
    this.views.clear();
  }

  private readFlows(): void {
    const next = new Map<string, { flow: Flow; rate: FlowRate }[]>();
    for (const cell of this.engine.getCells()) {
      if (cell.kind !== 'edge') continue;
      const flows = readFlows(cell.attrs);
      if (flows.length) next.set(cell.id, flows.map((flow) => ({ flow, rate: effectiveFlowRate(flow, cell.attrs) })));
    }
    this.flowsByEdge = next;
  }

  /** Brings the drawn views in line with the current flows and edge paths; re-samples only routes that changed. */
  private syncViews(): void {
    const paths = new Map(this.engine.edgePaths().map((p) => [p.id, p.d]));
    for (const [id, view] of this.views) {
      if (!this.flowsByEdge.has(id) || !paths.has(id)) {
        view.group.remove();
        this.views.delete(id);
      }
    }
    for (const [id, flows] of this.flowsByEdge) {
      const d = paths.get(id);
      if (d === undefined) continue;
      const signature = JSON.stringify(flows);
      let view = this.views.get(id);
      if (!view) {
        const group = document.createElementNS(NS, 'g');
        this.root.appendChild(group);
        view = { d: '', table: null, signature: '', group, flows: [] };
        this.views.set(id, view);
      }
      if (view.signature !== signature) {
        view.group.replaceChildren();
        const owner = view;
        view.flows = flows.map(({ flow, rate }) => this.buildFlow(owner, flow, rate, d));
        view.signature = signature;
        view.d = d;
        view.table = null;
      }
      if (view.d !== d) {
        view.d = d;
        view.table = null;
        for (const fv of view.flows) for (const dash of fv.dashes) dash.setAttribute('d', d);
      }
      if (!view.table && view.flows.some((f) => f.flow.style === 'particle')) view.table = this.sample(d);
    }
  }

  private buildFlow(view: EdgeView, flow: Flow, rate: FlowRate, d: string): FlowView {
    const fv: FlowView = { flow, rate, timing: { speed: rate.speed, offset: flow.offset }, dots: [], dashes: [], shown: 0 };
    if (flow.style === 'dash') {
      const passes = flow.direction === 'both' ? 2 : 1;
      for (let i = 0; i < passes; i++) {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', flow.color);
        p.setAttribute('stroke-width', '3');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-dasharray', `${DASH} ${GAP}`);
        view.group.appendChild(p);
        fv.dashes.push(p);
      }
    }
    return fv;
  }

  private sample(d: string): PathTable {
    const probe = this.probe;
    probe.setAttribute('d', d);
    return new PathTable({
      getTotalLength: () => {
        try {
          return probe.getTotalLength();
        } catch {
          return 0;
        }
      },
      getPointAtLength: (n) => {
        try {
          const p = probe.getPointAtLength(n);
          return { x: p.x, y: p.y };
        } catch {
          return { x: 0, y: 0 };
        }
      },
    });
  }

  private drawEdge(view: EdgeView, time: number): void {
    for (const fv of view.flows) {
      const { flow } = fv;
      if (flow.style === 'dash') {
        fv.dashes.forEach((p, i) => {
          const reverse = flow.direction === 'reverse' || (flow.direction === 'both' && i === 1);
          p.setAttribute('stroke-dashoffset', String(dashOffset(fv.timing, time, reverse) + (i === 1 ? (DASH + GAP) / 2 : 0)));
          p.setAttribute('visibility', time < flow.offset ? 'hidden' : 'visible');
        });
        continue;
      }
      const table = view.table;
      if (!table) continue;
      let dists =
        flow.direction === 'both'
          ? [
              ...particleDistances(fv.timing, table.length, time, false, fv.rate.gap),
              ...particleDistances(fv.timing, table.length, time, true, fv.rate.gap),
            ]
          : particleDistances(fv.timing, table.length, time, flow.direction === 'reverse', fv.rate.gap);
      if (dists.length > this.dotBudget) dists = dists.slice(0, this.dotBudget);
      this.dotBudget -= dists.length;
      while (fv.dots.length < dists.length) {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('r', String(DOT_RADIUS));
        c.setAttribute('fill', flow.color);
        c.setAttribute('visibility', 'hidden');
        view.group.appendChild(c);
        fv.dots.push(c);
      }
      for (let i = 0; i < dists.length; i++) {
        const dot = fv.dots[i];
        const p = table.at(dists[i], this.point);
        dot.setAttribute('cx', p.x.toFixed(1));
        dot.setAttribute('cy', p.y.toFixed(1));
        if (i >= fv.shown) dot.setAttribute('visibility', 'visible');
      }
      for (let i = dists.length; i < fv.shown; i++) fv.dots[i].setAttribute('visibility', 'hidden');
      fv.shown = dists.length;
    }
  }
}
