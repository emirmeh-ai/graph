import {
  CellHighlight,
  ConnectionHandler,
  EdgeHandlerConfig,
  EllipseShape,
  HandleConfig,
  VertexHandler,
  VertexHandlerConfig,
  RubberBandHandler,
  SelectionCellsHandler,
  SelectionHandler,
  type CellState,
  type Graph,
  type InternalMouseEvent,
  type Shape,
} from '@maxgraph/core';
import type { Theme } from './DiagramEngine';

/**
 * The colors of the editor's own canvas furniture (selection, handles, connection points, hover ring). They come from the
 * semantic tokens in index.css and never touch diagram content: a cell's fill, stroke and font colors are authored data.
 * maxGraph draws these through SVG attributes, which cannot use var(), so the tokens are resolved to concrete colors here.
 */
export interface CanvasTokens {
  /** Handle fill. */
  raised: string;
  /** Selection outline, handle stroke, connection points: the accent in its text-contrast form (accent alone fails 3:1 in dark). */
  accentText: string;
  /** Hover ring. */
  accentSoft: string;
  danger: string;
}

const NAMES: Record<keyof CanvasTokens, string> = {
  raised: '--color-raised',
  accentText: '--color-accent-text',
  accentSoft: '--color-accent-soft',
  danger: '--color-danger',
};

/** Same values as index.css, used when the stylesheet is not loaded (headless engine, tests) or its theme class is not applied yet. A test keeps them in step with index.css. */
export const TOKEN_FALLBACK: Record<Theme, CanvasTokens> = {
  light: { raised: '#ffffff', accentText: '#0f766e', accentSoft: '#ccfbf1', danger: '#b91c1c' },
  dark: { raised: '#18241f', accentText: '#5eead4', accentSoft: '#12423d', danger: '#f87171' },
};

/** Reads the tokens from the document when its `dark` class agrees with `theme`; otherwise the fallback for that theme. */
export function resolveCanvasTokens(theme: Theme, doc: Document | undefined = typeof document === 'undefined' ? undefined : document): CanvasTokens {
  const fallback = TOKEN_FALLBACK[theme];
  const root = doc?.documentElement;
  if (!doc || !root || root.classList.contains('dark') !== (theme === 'dark')) return fallback;
  const css = doc.defaultView?.getComputedStyle(root);
  if (!css) return fallback;
  const out = { ...fallback };
  for (const key of Object.keys(NAMES) as (keyof CanvasTokens)[]) {
    const v = css.getPropertyValue(NAMES[key]).trim();
    if (v) out[key] = v;
  }
  return out;
}

/** The global maxGraph handler styles (shared by every graph on the page): solid accent outline, round handles. */
export function applyHandlerTheme(t: CanvasTokens): void {
  VertexHandlerConfig.selectionColor = t.accentText;
  VertexHandlerConfig.selectionDashed = false;
  VertexHandlerConfig.selectionStrokeWidth = 1.5;
  EdgeHandlerConfig.selectionColor = t.accentText;
  EdgeHandlerConfig.selectionDashed = false;
  EdgeHandlerConfig.selectionStrokeWidth = 1.5;
  EdgeHandlerConfig.connectFillColor = t.accentText;
  EdgeHandlerConfig.handleShape = 'circle';
  HandleConfig.fillColor = t.raised;
  HandleConfig.strokeColor = t.accentText;
}

/** Vertex handles are round, like the edge handles (maxGraph draws them square). */
export class RoundVertexHandler extends VertexHandler {
  override createSizerShape(bounds: Parameters<VertexHandler['createSizerShape']>[0], index: number, fillColor?: string): Shape {
    const shape = super.createSizerShape(bounds, index, fillColor);
    // Keep an image handle (handleImage) as it is, and anything without bounds to copy.
    if (this.handleImage || !shape.bounds) return shape;
    const round = new EllipseShape(shape.bounds, shape.fill, shape.stroke, shape.strokeWidth);
    // Carry over the rest of what maxGraph set on the square it would have drawn.
    round.isDashed = shape.isDashed;
    round.opacity = shape.opacity;
    round.fillOpacity = shape.fillOpacity;
    round.strokeOpacity = shape.strokeOpacity;
    return round;
  }
}

/**
 * Applies the tokens to one graph: hover ring, connection points, drag preview, round vertex handles. Hover is a 2px
 * accent-soft ring plus a thin accent-text line (soft alone is under 3:1 on the canvas), shown on unselected cells only.
 */
export class CanvasChrome {
  private readonly ring: CellHighlight;
  private readonly line: CellHighlight;
  private hovered: CellState | null = null;
  private pressed = false;
  private readonly mouse = {
    mouseDown: () => {
      this.pressed = true;
      this.hover(null);
    },
    mouseMove: (_: unknown, me: InternalMouseEvent) => {
      if (this.pressed || this.graph.isEditing()) return;
      const state = me.getState();
      this.hover(state && !this.graph.isCellSelected(state.cell) ? state : null);
    },
    mouseUp: () => {
      this.pressed = false;
    },
  };

  constructor(private readonly graph: Graph, tokens: CanvasTokens) {
    this.ring = new CellHighlight(graph, tokens.accentSoft, 2);
    this.line = new CellHighlight(graph, tokens.accentText, 1);
    this.line.opacity = 60;
    // Rubber band colors are CSS (index.css); the div's own opacity must stay at 100 so its border is not faded.
    const rubber = graph.getPlugin<RubberBandHandler>('RubberBandHandler');
    if (rubber) rubber.defaultOpacity = 100;
    graph.createVertexHandler = (state) => new RoundVertexHandler(state);
    graph.addMouseListener(this.mouse);
    this.setTokens(tokens);
  }

  setTokens(t: CanvasTokens): void {
    const { graph } = this;
    this.ring.setHighlightColor(t.accentSoft);
    this.line.setHighlightColor(t.accentText);
    const selection = graph.getPlugin<SelectionHandler>('SelectionHandler');
    if (selection) selection.previewColor = t.accentText;
    const connections = graph.getPlugin<ConnectionHandler>('ConnectionHandler');
    if (connections) {
      connections.marker.validColor = t.accentText;
      connections.marker.invalidColor = t.danger;
      connections.constraintHandler.highlightColor = t.accentText;
      connections.getEdgeColor = (valid: boolean) => (valid ? t.accentText : t.danger) as ReturnType<ConnectionHandler['getEdgeColor']>;
    }
    // Re-draw what is showing so a theme switch does not leave old colors until the next hover.
    if (this.hovered) this.hover(this.hovered, true);
    this.rebuildSelectionHandlers();
  }

  /**
   * Selection outline and handles read the global handler config when they are created, and maxGraph's refresh() keeps the
   * existing ones. After a theme switch they are destroyed and made again so the live selection changes color at once.
   */
  private rebuildSelectionHandlers(): void {
    const selection = this.graph.getPlugin<SelectionCellsHandler>('SelectionCellsHandler');
    if (!selection || selection.handlers.size === 0) return;
    for (const handler of selection.handlers.values()) handler.onDestroy();
    selection.handlers.clear();
    selection.refresh();
  }

  private hover(state: CellState | null, force = false): void {
    if (state === this.hovered && !force) return;
    this.hovered = state;
    if (state) {
      this.ring.highlight(state);
      this.line.highlight(state);
    } else {
      this.ring.hide();
      this.line.hide();
    }
  }

  destroy(): void {
    this.graph.removeMouseListener(this.mouse);
    this.ring.destroy();
    this.line.destroy();
  }
}
