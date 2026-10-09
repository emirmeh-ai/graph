import type { DiagramEngine } from '../engine/DiagramEngine';
import { applyLabelClip } from '../engine/overlayClip';
import type { TimelineClock } from './clock';
import { readFlows, type Flow } from './flows';
import { effectiveFlowRate, type FlowRate } from './rate';
import { PathTable, dashOffset, labelledIndices, particleDistances } from './sampler';
import type { Theme } from '../engine/DiagramEngine';
import { speedOf } from '../engine/linkSpeed';
import { badgeColor, badgeText } from '../engine/speedBadges';

const NS = 'http://www.w3.org/2000/svg';
const DOT_RADIUS = 3.2;
const DASH = 8;
const GAP = 10;
/** Most particles drawn across all flows; beyond it flows draw fewer, so a huge file cannot freeze the page. */
const MAX_DOTS = 3000;
/** Speed text travels with some dots: font px, gap above the dot, and the most text nodes drawn at once. */
const LABEL_FONT = 9;
const LABEL_RISE = DOT_RADIUS + 4;
const MAX_LABELS = 300;

interface FlowView {
  flow: Flow;
  /** Speed and dot spacing in force: from the link speed when the flow follows it, else the stored speed. */
  rate: FlowRate;
  /** What the sampler and dash offset read: the effective speed with the flow's start offset. */
  timing: { speed: number; offset: number };
  /** Particle flows own a pool of circles that grows with the path; dash flows own one or two paths (forward, reverse). */
  dots: SVGCircleElement[];
  /** Speed texts that ride on some of the dots (a pool, like `dots`). */
  labels: SVGTextElement[];
  labelFill: string;
  labelsShown: number;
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
  /** Link speed text of each edge that has one. */
  private speedByEdge = new Map<string, string>();
  private labelBudget = MAX_LABELS;
  private labelled = new Set<string>();
  private geometryDirty = true;
  private frame = 0;
  private dotBudget = MAX_DOTS;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeClock: () => void;
  private readonly probe: SVGPathElement;
  private readonly point = { x: 0, y: 0 };
  /** Called after every frame drawn, with the clock time; the UI uses it to move the scrub bar. */
  onFrame?: (time: number) => void;
  /** Called when the set of edges whose speed text rides on their dots changes, so the static badge can step aside. */
  onLabelledChange?: () => void;

  constructor(
    private readonly engine: DiagramEngine,
    private readonly clock: TimelineClock,
    private readonly theme: () => Theme = () => 'light',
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
      applyLabelClip(this.root, this.engine.labelRects?.() ?? []);
    }
    this.dotBudget = MAX_DOTS;
    this.labelBudget = MAX_LABELS;
    const before = this.labelled;
    this.labelled = new Set();
    for (const [id, view] of this.views) {
      this.drawEdge(view, time, this.speedByEdge.get(id) ?? '');
      if (view.flows.some((f) => f.labelsShown > 0)) this.labelled.add(id);
    }
    if (before.size !== this.labelled.size || [...before].some((id) => !this.labelled.has(id))) this.onLabelledChange?.();
    this.onFrame?.(time);
  }

  /** True when the edge's speed text is drawn on its moving dots in the last frame (its static badge is then redundant). */
  isLabelled(id: string): boolean {
    return this.labelled.has(id);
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
    if (this.labelled.size) {
      this.labelled = new Set();
      this.onLabelledChange?.();
    }
  }

  private readFlows(): void {
    const next = new Map<string, { flow: Flow; rate: FlowRate }[]>();
    const speeds = new Map<string, string>();
    for (const cell of this.engine.getCells()) {
      if (cell.kind !== 'edge' || cell.free) continue; // a free line joins nothing, so nothing flows along it
      const flows = readFlows(cell.attrs);
      const text = badgeText(speedOf(cell.attrs).text);
      if (flows.length && text) speeds.set(cell.id, text);
      if (flows.length) next.set(cell.id, flows.map((flow) => ({ flow, rate: effectiveFlowRate(flow, cell.attrs) })));
    }
    this.flowsByEdge = next;
    this.speedByEdge = speeds;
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
    const fv: FlowView = { flow, rate, timing: { speed: rate.speed, offset: flow.offset }, dots: [], labels: [], labelFill: '', labelsShown: 0, dashes: [], shown: 0 };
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

  private drawEdge(view: EdgeView, time: number, speedText: string): void {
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
      const reverse = flow.direction === 'reverse';
      const textW = speedText.length * 0.6 * LABEL_FONT;
      const want = Math.min(2, Math.max(1, Math.floor(table.length / (textW + 70))));
      const minGap = textW + 40;
      const first = particleDistances(fv.timing, table.length, time, reverse, fv.rate.gap);
      let dists = first;
      let labelAt = speedText ? labelledIndices(fv.timing, table.length, time, fv.rate.gap, want, minGap) : [];
      if (flow.direction === 'both') {
        const back = particleDistances(fv.timing, table.length, time, true, fv.rate.gap);
        dists = [...first, ...back];
        if (speedText) labelAt = [...labelAt, ...labelledIndices(fv.timing, table.length, time, fv.rate.gap, want, minGap).map((i) => first.length + i)];
      }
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
      this.drawLabels(view, fv, table, dists, labelAt, speedText);
    }
  }

  /** Text nodes for the labelled dots: same position as the dot, drawn above it, never rotated. */
  private drawLabels(view: EdgeView, fv: FlowView, table: PathTable, dists: number[], labelAt: number[], text: string): void {
    const picked = text ? labelAt.filter((i) => i < dists.length).slice(0, this.labelBudget) : [];
    this.labelBudget -= picked.length;
    const fill = badgeColor(fv.flow.color, this.theme());
    while (fv.labels.length < picked.length) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('font-size', String(LABEL_FONT));
      t.setAttribute('dy', String(-LABEL_RISE));
      t.setAttribute('style', 'font-family: var(--font-mono)');
      t.setAttribute('pointer-events', 'none');
      t.setAttribute('aria-hidden', 'true');
      t.setAttribute('visibility', 'hidden');
      view.group.appendChild(t);
      fv.labels.push(t);
      fv.labelFill = '';
    }
    if (fv.labelFill !== fill) {
      fv.labelFill = fill;
      for (const t of fv.labels) t.setAttribute('fill', fill);
    }
    for (let k = 0; k < picked.length; k++) {
      const t = fv.labels[k];
      const p = table.at(dists[picked[k]], this.point);
      t.setAttribute('x', p.x.toFixed(1));
      t.setAttribute('y', p.y.toFixed(1));
      if (t.textContent !== text) t.textContent = text;
      if (k >= fv.labelsShown) t.setAttribute('visibility', 'visible');
    }
    for (let k = picked.length; k < fv.labelsShown; k++) fv.labels[k].setAttribute('visibility', 'hidden');
    fv.labelsShown = picked.length;
  }
}
