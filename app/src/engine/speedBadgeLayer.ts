import type { CellInfo, EdgePath, EngineEvent, Theme } from './DiagramEngine';
import { speedOf } from './linkSpeed';
import {
  BADGE_FONT,
  BADGE_MIN_ZOOM,
  BADGE_PALETTE,
  BadgeCache,
  badgeFontScale,
  placeBadges,
  type BadgeEdge,
} from './speedBadges';

const NS = 'http://www.w3.org/2000/svg';

/** The slice of the engine the layer reads, so tests can supply a fake. */
export interface BadgeHost {
  overlayHost(): SVGGElement | null;
  getCells(): CellInfo[];
  edgePaths(): EdgePath[];
  subscribe(listener: (event: EngineEvent) => void): () => void;
}

export interface BadgeLayerView {
  zoom(): number;
  theme(): Theme;
  /** True during a drag: badges keep their cached spot and follow the path. */
  dragging(): boolean;
}

interface Item {
  g: SVGGElement;
  rect: SVGRectElement;
  text: SVGTextElement;
}

/**
 * Draws a pill with the link speed on every connector that has one, in a group at the bottom of the overlay host so the
 * animation dots pass over it. Derived, never saved. Like the animation overlay it re-reads `link_speed` only on non-derived
 * changes and redraws on geometry changes.
 */
export class SpeedBadgeLayer {
  private readonly root: SVGGElement;
  private readonly items = new Map<string, Item>();
  private readonly cache = new BadgeCache();
  private speeds = new Map<string, { text: string; label: string; hidden: boolean }>();
  private visible = true;
  private frame = 0;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly host: BadgeHost,
    private readonly view: BadgeLayerView,
  ) {
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('pointer-events', 'none');
    this.root.setAttribute('aria-hidden', 'true');
    this.root.setAttribute('data-speed-badges', '');
    // First child: below the animation overlay, which appends its own group.
    host.overlayHost()?.prepend(this.root);
    this.readSpeeds();
    this.unsubscribe = host.subscribe((e) => {
      if (e.type === 'change' || e.type === 'load') {
        if (!(e.type === 'change' && e.derived)) this.readSpeeds();
        this.request();
      } else if (e.type === 'geometry') this.request();
    });
    this.request();
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.request();
  }

  isVisible(): boolean {
    return this.visible;
  }

  /** Redraws after something the layer cannot see changed (the theme). */
  refresh(): void {
    this.request();
  }

  /** Number of badges currently drawn. */
  count(): number {
    return this.items.size;
  }

  dispose(): void {
    this.unsubscribe();
    if (this.frame && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.root.remove();
    this.items.clear();
  }

  private request(): void {
    if (this.frame || typeof requestAnimationFrame === 'undefined') return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private readSpeeds(): void {
    const next = new Map<string, { text: string; label: string; hidden: boolean }>();
    for (const cell of this.host.getCells()) {
      if (cell.kind !== 'edge') continue;
      const { text } = speedOf(cell.attrs);
      if (text) next.set(cell.id, { text, label: cell.label, hidden: !!cell.hidden });
    }
    this.speeds = next;
  }

  /** Draws now (also the entry point for tests). */
  render(): void {
    const zoom = this.view.zoom();
    if (!this.visible || !(zoom >= BADGE_MIN_ZOOM) || this.speeds.size === 0) {
      this.clear();
      return;
    }
    const edges: BadgeEdge[] = this.host.edgePaths().map((p) => {
      const s = this.speeds.get(p.id);
      return s && !s.hidden ? { id: p.id, d: p.d, text: s.text, label: s.label } : { id: p.id, d: p.d };
    });
    const placed = placeBadges(edges, {
      scale: zoom,
      fontPx: BADGE_FONT * badgeFontScale(zoom),
      cache: this.cache,
      freeze: this.view.dragging(),
    });
    const palette = BADGE_PALETTE[this.view.theme()];
    const seen = new Set<string>();
    for (const b of placed) {
      seen.add(b.id);
      let item = this.items.get(b.id);
      if (!item) {
        const g = document.createElementNS(NS, 'g');
        const rect = document.createElementNS(NS, 'rect');
        const text = document.createElementNS(NS, 'text');
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'central');
        text.setAttribute('style', 'font-variant-numeric: tabular-nums');
        rect.setAttribute('stroke-width', '1');
        g.append(rect, text);
        this.root.appendChild(g);
        item = { g, rect, text };
        this.items.set(b.id, item);
      }
      const { rect, text } = item;
      rect.setAttribute('x', String(round(b.x - b.w / 2)));
      rect.setAttribute('y', String(round(b.y - b.h / 2)));
      rect.setAttribute('width', String(b.w));
      rect.setAttribute('height', String(b.h));
      rect.setAttribute('rx', String(b.h / 2));
      rect.setAttribute('fill', palette.fill);
      rect.setAttribute('stroke', palette.stroke);
      text.setAttribute('x', String(round(b.x)));
      text.setAttribute('y', String(round(b.y)));
      text.setAttribute('font-size', String(Math.round(b.fontPx * 100) / 100));
      text.setAttribute('fill', palette.text);
      if (text.textContent !== b.text) text.textContent = b.text;
    }
    for (const [id, item] of this.items) {
      if (!seen.has(id)) {
        item.g.remove();
        this.items.delete(id);
      }
    }
  }

  private clear(): void {
    for (const item of this.items.values()) item.g.remove();
    this.items.clear();
  }
}

const round = (n: number) => Math.round(n * 10) / 10;
