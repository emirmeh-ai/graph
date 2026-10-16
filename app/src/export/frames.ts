import type { SvgExport } from '../engine/DiagramEngine';

/**
 * Frame source for video and GIF export (work package 3c-1). The static diagram (the engine's SVG export, no overlay) is
 * rasterised once; every frame then redraws only the animation overlay on top of a copy of it with direct canvas calls. That
 * is the fallback the plan names: rasterising the whole SVG per frame was measured at roughly 100x the cost (see
 * docs/decisions/p3-status.md).
 *
 * The overlay is the single source of truth: a frame sets the clock, lets the live `AnimationOverlay` draw that time, and reads
 * the result back from its SVG group, so the exported frame cannot differ from what the screen shows at the same time.
 */

/** The moving parts of the overlay at one instant, in overlay (view) space. */
export interface OverlayState {
  dots: { x: number; y: number; r: number; fill: string }[];
  labels: { x: number; y: number; dy: number; size: number; text: string; fill: string }[];
  dashes: { d: string; stroke: string; width: number; dash: number[]; offset: number; opacity: number }[];
  /** Everything above in painting order (indices into the three lists), so a dot never ends up under a later dash. */
  order: ('dot' | 'label' | 'dash')[];
  /** Path data (even-odd) of the label-pill clip the live overlay applies, in overlay space; dots and texts hide under pills. */
  clip?: string;
}

const num = (el: Element, name: string, fallback = 0): number => {
  const v = Number(el.getAttribute(name));
  return el.hasAttribute(name) && Number.isFinite(v) ? v : fallback;
};

/** Reads what the overlay group currently shows. Hidden elements are left out; pooled circles keep stale positions. */
export function readOverlayState(root: Element | null): OverlayState {
  const out: OverlayState = { dots: [], labels: [], dashes: [], order: [] };
  if (!root) return out;
  const group = root.hasAttribute('data-anim-overlay') ? root : (root.querySelector('[data-anim-overlay]') ?? root);
  const clipD = group.querySelector(':scope > clipPath[data-label-clip] > path')?.getAttribute('d');
  if (clipD) out.clip = clipD;
  for (const el of Array.from(group.querySelectorAll('circle, text, path'))) {
    if (el.closest('clipPath')) continue; // the clip's own path is geometry, not something drawn
    if (el.getAttribute('visibility') === 'hidden') continue;
    const tag = el.tagName.toLowerCase();
    if (tag === 'circle') {
      out.dots.push({ x: num(el, 'cx'), y: num(el, 'cy'), r: num(el, 'r', 3.2), fill: el.getAttribute('fill') ?? '#000000' });
      out.order.push('dot');
    } else if (tag === 'text') {
      const text = el.textContent ?? '';
      if (!text) continue;
      out.labels.push({ x: num(el, 'x'), y: num(el, 'y'), dy: num(el, 'dy'), size: num(el, 'font-size', 9), text, fill: el.getAttribute('fill') ?? '#000000' });
      out.order.push('label');
    } else {
      const d = el.getAttribute('d');
      if (!d) continue;
      const dash = (el.getAttribute('stroke-dasharray') ?? '').split(/[ ,]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
      out.dashes.push({ d, stroke: el.getAttribute('stroke') ?? '#000000', width: num(el, 'stroke-width', 3), dash, offset: num(el, 'stroke-dashoffset'), opacity: num(el, 'stroke-opacity', 1) });
      out.order.push('dash');
    }
  }
  return out;
}

/** The slice of a 2D context the painter uses, so tests can record calls and the browser passes a real one. */
export interface PaintContext {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  fill(path?: unknown): void;
  clip(path: unknown, rule?: CanvasFillRule): void;
  stroke(path?: unknown): void;
  fillText(text: string, x: number, y: number): void;
  setLineDash(segments: number[]): void;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineDashOffset: number;
  globalAlpha?: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
}

/** Where view-space overlay points land in output pixels: `out = view * scale + (x, y)`. */
export interface Placement {
  scale: number;
  x: number;
  y: number;
}

/** Fits the SVG (`view` maps overlay space into it) into `width` x `height`, centred, keeping the aspect ratio. */
export function placement(svg: Pick<SvgExport, 'width' | 'height' | 'view'>, width: number, height: number): { fit: number; ox: number; oy: number; overlay: Placement } {
  const fit = Math.min(width / svg.width, height / svg.height);
  const ox = (width - svg.width * fit) / 2;
  const oy = (height - svg.height * fit) / 2;
  const v = svg.view ?? { scale: 1, x: 0, y: 0 };
  const k = fit / v.scale;
  return { fit, ox, oy, overlay: { scale: k, x: ox + v.x * k, y: oy + v.y * k } };
}

/** Paints an overlay state with direct canvas calls. `makePath` builds a path from SVG data (Path2D in the browser). */
export function paintOverlay(ctx: PaintContext, state: OverlayState, at: Placement, font: string, makePath: (d: string) => unknown): void {
  ctx.save();
  ctx.setTransform(at.scale, 0, 0, at.scale, at.x, at.y);
  if (state.clip) ctx.clip(makePath(state.clip), 'evenodd');
  let di = 0;
  let li = 0;
  let pi = 0;
  for (const kind of state.order) {
    if (kind === 'dot') {
      const dot = state.dots[di++]!;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      ctx.fillStyle = dot.fill;
      ctx.fill();
    } else if (kind === 'label') {
      const t = state.labels[li++]!;
      ctx.font = `${t.size}px ${font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = t.fill;
      ctx.fillText(t.text, t.x, t.y + t.dy);
    } else {
      const p = state.dashes[pi++]!;
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = p.width;
      ctx.lineCap = 'round';
      ctx.setLineDash(p.dash);
      ctx.lineDashOffset = p.offset;
      if (p.opacity !== 1) ctx.globalAlpha = p.opacity;
      ctx.stroke(makePath(p.d));
      if (p.opacity !== 1) ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

/** What the frame source needs from the live overlay and clock (the real classes fit; tests pass plain objects). */
export interface FrameClock {
  readonly time: number;
  readonly playing: boolean;
  seek(seconds: number): void;
  pause(): void;
  play(): void;
}
export interface FrameOverlay {
  draw(time: number): void;
}

export interface FrameSourceOptions {
  /** The engine's SVG export: the static diagram, without the overlay. */
  svg: SvgExport;
  /** The overlay's SVG group (the one carrying `data-anim-overlay`, or the host that contains it). */
  overlayRoot: Element | null;
  overlay: FrameOverlay;
  clock: FrameClock;
  width: number;
  height: number;
  background?: string;
  /** CSS font family for speed texts; defaults to the page's `--font-mono`, then `monospace`. */
  font?: string;
}

/** Browser pieces behind seams, so unit tests can run without a canvas. */
export interface FrameDeps {
  makeCanvas(width: number, height: number): CanvasLike;
  loadSvg(svg: string): Promise<CanvasImageSource>;
  makePath(d: string): unknown;
  toBitmap(canvas: CanvasLike): Promise<ImageBitmap>;
}
export interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): (PaintContext & { drawImage(src: unknown, ...a: number[]): void; fillRect(...a: number[]): void }) | null;
}

export interface FrameSource {
  readonly width: number;
  readonly height: number;
  /** Sets the clock to `t`, draws the overlay and returns the frame. Same `t` gives the same pixels. */
  renderFrame(t: number): Promise<ImageBitmap>;
  /** The overlay state a frame at `t` shows (also sets the clock and draws), for parity checks. */
  stateAt(t: number): OverlayState;
  /** Gives the clock back as it was (time and playing). */
  dispose(): void;
}

const browserDeps: FrameDeps = {
  makeCanvas(width, height) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height) as unknown as CanvasLike;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c as unknown as CanvasLike;
  },
  async loadSvg(svg) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  makePath: (d) => new Path2D(d),
  toBitmap: (canvas) => createImageBitmap(canvas as unknown as ImageBitmapSource),
};

function resolveFont(given?: string): string {
  if (given) return given;
  if (typeof document !== 'undefined' && typeof getComputedStyle !== 'undefined') {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
    if (v) return v;
  }
  return 'monospace';
}

const MAX_SIDE = 8192;

/**
 * Rasterises the static diagram once and returns a source that renders any frame time. The clock is paused for the life of
 * the source (a running clock would redraw the overlay between frames); `dispose()` restores it.
 */
export async function createFrameSource(opts: FrameSourceOptions, deps: FrameDeps = browserDeps): Promise<FrameSource> {
  const width = Math.round(opts.width);
  const height = Math.round(opts.height);
  if (!(width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE)) throw new Error('Frame size is out of range');
  const background = opts.background ?? '#ffffff';
  const font = resolveFont(opts.font);
  const place = placement(opts.svg, width, height);

  const image = await deps.loadSvg(opts.svg.svg);
  const base = deps.makeCanvas(width, height);
  const baseCtx = base.getContext('2d');
  if (!baseCtx) throw new Error('Canvas is not available');
  baseCtx.fillStyle = background;
  baseCtx.fillRect(0, 0, width, height);
  baseCtx.drawImage(image, place.ox, place.oy, opts.svg.width * place.fit, opts.svg.height * place.fit);

  const out = deps.makeCanvas(width, height);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');

  const wasPlaying = opts.clock.playing;
  const wasAt = opts.clock.time;
  if (wasPlaying) opts.clock.pause();

  let disposed = false;
  const stateAt = (t: number): OverlayState => {
    opts.clock.seek(t);
    opts.overlay.draw(opts.clock.time);
    return readOverlayState(opts.overlayRoot);
  };

  return {
    width,
    height,
    stateAt,
    async renderFrame(t) {
      const state = stateAt(t);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(base, 0, 0);
      paintOverlay(ctx, state, place.overlay, font, deps.makePath);
      return deps.toBitmap(out);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      opts.clock.seek(wasAt);
      try {
        opts.overlay.draw(opts.clock.time);
      } catch {
        // The overlay may already be gone (the editor closed); the clock is still handed back.
      }
      if (wasPlaying) opts.clock.play();
      for (const c of [base, out]) {
        c.width = 0;
        c.height = 0;
      }
    },
  };
}
