import { useEffect, useRef } from 'react';
import type { DiagramEngine, ModelGeometry, Point, Viewport } from '../engine/DiagramEngine';
import { FloatingCard } from './FloatingCard';

export const MINIMAP_W = 176;
export const MINIMAP_H = 112;
/** Space the minimap takes at the bottom right: its width plus the card margin on each side. */
export const MINIMAP_INSET = MINIMAP_W + 24;
/** Breathing room around the drawing inside the map, as a fraction of its size. */
const PAD = 0.08;

export interface MapTransform {
  /** Model point to map pixel. */
  toMap(p: Point): Point;
  /** Map pixel to model point. */
  toModel(p: Point): Point;
  scale: number;
}

/**
 * The model rectangle the map shows: every shape and the visible area, with some padding. It always contains the visible area, so
 * the viewport rectangle never leaves the map, and it is never empty. Returns the scale and offset that fit it in `w` x `h`, centred.
 */
export function fitMap(geo: ModelGeometry, view: Viewport | null, w: number, h: number): MapTransform {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const v of geo.vertices) if (!v.hidden) (grow(v.x, v.y), grow(v.x + v.w, v.y + v.h));
  for (const e of geo.edges) if (!e.hidden) for (const p of e.points) grow(p.x, p.y);
  if (view) (grow(view.x, view.y), grow(view.x + view.w, view.y + view.h));
  if (!Number.isFinite(x0)) (grow(0, 0), grow(1, 1));
  const bw = Math.max(x1 - x0, 1);
  const bh = Math.max(y1 - y0, 1);
  const scale = Math.min((w * (1 - 2 * PAD)) / bw, (h * (1 - 2 * PAD)) / bh);
  const ox = (w - bw * scale) / 2 - x0 * scale;
  const oy = (h - bh * scale) / 2 - y0 * scale;
  return {
    scale,
    toMap: (p) => ({ x: p.x * scale + ox, y: p.y * scale + oy }),
    toModel: (p) => ({ x: (p.x - ox) / scale, y: (p.y - oy) / scale }),
  };
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';

/** Overview of the whole diagram with the visible area outlined; click or drag on it to move the view. */
export function Minimap({ engine }: { engine: DiagramEngine }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(MINIMAP_W * dpr);
    el.height = Math.round(MINIMAP_H * dpr);

    let geo: ModelGeometry = { vertices: [], edges: [] };
    let geoStale = true;
    let map: MapTransform | null = null;
    let frame = 0;

    const draw = () => {
      frame = 0;
      if (geoStale) {
        geo = engine.modelGeometry();
        geoStale = false;
      }
      const view = engine.viewport();
      map = fitMap(geo, view, MINIMAP_W, MINIMAP_H);
      const m = map;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);
      ctx.strokeStyle = token('--color-border-strong');
      ctx.fillStyle = token('--color-border-strong');
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.55;
      for (const e of geo.edges) {
        if (e.hidden || e.points.length < 2) continue;
        ctx.beginPath();
        e.points.forEach((p, i) => {
          const q = m.toMap(p);
          if (i) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        });
        ctx.stroke();
      }
      ctx.globalAlpha = 0.8;
      for (const v of geo.vertices) {
        if (v.hidden) continue;
        const a = m.toMap({ x: v.x, y: v.y });
        ctx.fillRect(a.x, a.y, Math.max(v.w * m.scale, 1.5), Math.max(v.h * m.scale, 1.5));
      }
      ctx.globalAlpha = 1;
      if (view) {
        const a = m.toMap({ x: view.x, y: view.y });
        const w = view.w * m.scale;
        const h = view.h * m.scale;
        ctx.fillStyle = token('--color-accent');
        ctx.globalAlpha = 0.12;
        ctx.fillRect(a.x, a.y, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = token('--color-accent');
        ctx.lineWidth = 1.5;
        ctx.strokeRect(a.x + 0.75, a.y + 0.75, Math.max(w - 1.5, 1), Math.max(h - 1.5, 1));
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    schedule();

    const off = engine.subscribe((e) => {
      // Scrolling and zooming move the viewport rectangle only; the shapes are re-read when something about them changed.
      // 'geometry' fires on every view validation (zoom, a drag preview), which moves no committed shape: not worth a model walk.
      if (e.type === 'change' || e.type === 'load') geoStale = true;
      if (e.type === 'change' || e.type === 'load' || e.type === 'viewport' || e.type === 'geometry') schedule();
    });
    // A theme switch changes the tokens the map is drawn with.
    const themes = new MutationObserver(schedule);
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });

    let dragging: number | null = null;
    const moveTo = (e: PointerEvent) => {
      if (!map) return;
      const r = el.getBoundingClientRect();
      engine.panTo(map.toModel({ x: ((e.clientX - r.left) / r.width) * MINIMAP_W, y: ((e.clientY - r.top) / r.height) * MINIMAP_H }));
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = e.pointerId;
      el.setPointerCapture?.(e.pointerId);
      moveTo(e);
    };
    const move = (e: PointerEvent) => dragging === e.pointerId && moveTo(e);
    const up = (e: PointerEvent) => {
      if (dragging === e.pointerId) dragging = null;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    return () => {
      off();
      themes.disconnect();
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [engine]);

  return (
    // Pointer-only: the same moves are available by scrolling, the zoom buttons and Fit, so the map is hidden from assistive technology.
    <FloatingCard zone="right" aria-hidden="true" data-testid="minimap" className="absolute bottom-3 right-3 z-10 hidden overflow-hidden p-0 md:block">
      <canvas ref={canvas} style={{ width: MINIMAP_W, height: MINIMAP_H, touchAction: 'none', cursor: 'pointer' }} />
    </FloatingCard>
  );
}
