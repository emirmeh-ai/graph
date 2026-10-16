import { type LabelRect } from './overlayClip';
import {
  ConnectionHandler,
  ConnectorShape,
  EdgeHandler,
  EventObject,
  Cell as MxCell,
  Geometry,
  Graph,
  GraphDataModel,
  InternalEvent,
  ImageExport,
  ModelXmlSerializer,
  PanningHandler,
  RubberBandHandler,
  SelectionHandler,
  SvgCanvas2D,
  TextShape,
  UndoManager,
  getDefaultPlugins,
  Point as MxPoint,
  type Cell,
  type CellStyle,
} from '@maxgraph/core';
import { exportDrawioModel } from '@graph/drawio/export';
import type {
  AttributeChange,
  CellInfo,
  ConnectorType,
  CanvasBackground,
  DiagramEngine,
  ExportArea,
  DrawKind,
  EdgePreset,
  EngineEvent,
  LayerInfo,
  MoveToLayerResult,
  Point,
  RemoveLayerResult,
  ShapeKind,
  SvgExport,
  Theme,
  Tool,
  EdgePath,
  EdgeGeometry,
  ModelGeometry,
  VertexGeometry,
  Viewport,
} from './DiagramEngine';
import { applyContentColours, applyLightInk } from './contentColors';
import { htmlToText } from './htmlText';
import { CanvasChrome, applyHandlerTheme, resolveCanvasTokens } from './canvasTheme';
import { polylineData, strokePathData } from './edgePath';
import { FreeDraw } from './freeDraw';
import { extractFragment, type Fragment } from './fragment';
import { validateModelXml } from '../io/validateModel';
import { speedOf } from './linkSpeed';
import { DEFAULT_FLOW, flowAttrName, readFlows, serializeFlow } from '../anim/flows';
import { SpeedBadgeLayer } from './speedBadgeLayer';
import { BadgeCache, badgesToSvg, placeBadges, BADGE_FONT, type BadgeEdge } from './speedBadges';
import { escapeLabelText, sanitizeLabelHtml } from './sanitize';
import { alignBoxes, distributeBoxes, type AlignMode, type Box, type DistributeAxis, type Shifts } from './align';
import { DEFAULT_LAYER_SPACING, DEFAULT_NODE_SPACING, elkLayout, type ArrangeDirection, type ArrangeOptions, type LayoutEngine } from './arrange';
import { iconDataUri } from '../icons';
import { ICON_SIZE, type IconDef } from '../icons/types';
import { attrsOf, labelOf, withAttributes, withLabel } from './cellValue';
import { anchorOf, boundaryPoint, centre, type Pt, type Rect } from './modelGeometry';
import { CONNECTOR_ATTR, CONNECTOR_STYLES, CONNECTOR_STYLE_KEYS, EDGE_PRESETS, EDGE_PRESET_KEYS, FREE_EDGE_STYLES, FREE_STYLE_KEY, SHAPE_SIZES, SHAPE_STYLES, AVOID_STYLE_KEY, PIN_STYLE_KEY } from './presets';
import { JumpConnectorShape, JUMP_STYLE_KEY, JUMP_SIZE_KEY, DEFAULT_JUMP_SIZE } from './JumpConnectorShape';
import { AvoidEdgeHandler } from './avoid/AvoidEdgeHandler';
import { AvoidRouter } from './avoid/AvoidRouter';
import type { EdgeInput, ShapeInput, Tier } from './avoid/core';
import type { RouteRequest, RouteResponse } from './avoid/protocol';
import { buildRouteIndex, localSnapshot, type IndexedEdgeInput, type RouteIndex } from './avoid/neighbourhood';

/** What the engine needs from a routing worker; a real Worker satisfies it, tests pass a fake. */
export interface AvoidWorker {
  postMessage(req: RouteRequest): void;
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null;
  terminate?(): void;
}

/** Gives up respawning a crashing worker after this many consecutive fatal errors. */
const MAX_RESPAWNS = 3;
const HOLD_TIMEOUT_MS = 1500;
/** From this many routed shapes up, drag previews route only the dragged shapes' neighbourhood (see avoid/neighbourhood.ts). */
export const LOCAL_PREVIEW_MIN_SHAPES = 150;

function createBrowserWorker(url?: string): AvoidWorker | undefined {
  if (typeof Worker === 'undefined') return undefined; // vitest/jsdom, very old browsers
  // An explicit URL (the embed viewer, whose script is loaded by a host page) wins over the one the bundler worked out.
  if (url) return new Worker(url, { type: 'module' }) as unknown as AvoidWorker;
  // Kept inline in this exact form so the bundler recognises and bundles the worker.
  return new Worker(new URL('./avoid/router.worker.ts', import.meta.url), { type: 'module' }) as unknown as AvoidWorker;
}

const JUMP_STYLE = { [JUMP_STYLE_KEY]: 'arc', [JUMP_SIZE_KEY]: DEFAULT_JUMP_SIZE };

function isAvoidStyle(style: Record<string, unknown> | undefined | null): boolean {
  return String(style?.[AVOID_STYLE_KEY]) === '1';
}

function isPinned(style: Record<string, unknown> | undefined | null): boolean {
  return String(style?.[PIN_STYLE_KEY]) === '1';
}

/** A cell style as plain `key -> text`, so views read it without touching maxGraph; nothing for an unstyled cell. */
function styleField(style: unknown): { style?: Record<string, string> } {
  const entries = Object.entries((style as Record<string, unknown> | null) ?? {});
  return entries.length ? { style: Object.fromEntries(entries.map(([key, value]) => [key, String(value)])) } : {};
}

/** Space kept around the diagram by Fit, in px. */
const FIT_BORDER = 16;
/** Fit never magnifies past 200%, so one or two small shapes are centred at a readable size (maxGraph's own FitPlugin default of 8x gave 500%+ in the G re-run, finding N2). */
const MAX_FIT_SCALE = 2;
const GRID = 10;
/** Generic monospace stack for exported badges; the app font is not available to a rasteriser. */
const BADGE_EXPORT_FONT = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";
const strokeOf = (style: Record<string, unknown> | undefined | null): string | undefined => {
  const c = style?.strokeColor;
  return typeof c === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? c : undefined;
};
const GROUP_PADDING = 10;

/** What a group made in the editor looks like: a faint dashed frame with its label inside, top-left. Plain `group` cells from draw.io files keep their own style. */
const GROUP_LOOK = {
  dashed: 1,
  strokeColor: '#64748b',
  fillColor: '#94a3b8',
  fillOpacity: 15,
  verticalAlign: 'top',
  align: 'left',
  spacingLeft: 6,
  spacingTop: 2,
  html: 1,
};
const isLockedStyle = (style: Record<string, unknown> | undefined | null) => String(style?.locked) === '1';
const isGroupStyle = (style: Record<string, unknown> | undefined | null) =>
  ((style?.baseStyleNames as string[] | undefined) ?? []).includes('group');

/** SVG canvas for export: HTML labels become plain multi-line text, since there is no foreignObject to render them. */
class ExportCanvas extends SvgCanvas2D {
  override text(...args: Parameters<SvgCanvas2D['text']>): void {
    const [x, y, w, h, str, align, valign, wrap, format, overflow, clip, rotation, dir] = args;
    if (format === 'html' && !this.foEnabled) {
      super.text(x, y, w, h, htmlToText(str, true), align, valign, wrap, '', overflow, clip, rotation, dir);
    } else super.text(...args);
  }
}

/** Connector label pill (measured from GravelGraph): padding 2px 6px, radius 4px, 1px border. */
export const LABEL_PAD_X = 6; // plus the 1px maxGraph already adds (GravelGraph: padding 2px 6px + 1px border, 16.5px line)
export const LABEL_PAD_Y = 3;
export const LABEL_RADIUS = 4;
export const LABEL_TEXT_LIGHT = '#0f141c';
export const LABEL_FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
export const LABEL_PILL: Record<Theme, { bg: string; border: string }> = {
  light: { bg: '#ffffff', border: '#e1e6ee' },
  dark: { bg: '#111827', border: '#374151' },
};

// Screen (HTML) edge labels: round and pad the div that carries the background.
const baseRedrawHtml = TextShape.prototype.redrawHtmlShape;
TextShape.prototype.redrawHtmlShape = function (this: TextShape) {
  baseRedrawHtml.call(this);
  if (this.background === 'none' || !this.state?.cell.isEdge()) return;
  const div = Array.from(this.node.getElementsByTagName('div')).find((d) => d.style.backgroundColor !== '');
  if (!div) return;
  div.style.borderRadius = `${LABEL_RADIUS}px`;
  div.style.padding = `${LABEL_PAD_Y}px ${LABEL_PAD_X + 1}px`;
};

// Screen edge labels with html=1 render through foreignObject (not redrawHtmlShape): the text div carries the background
// and border, so give that div the pill's padding and radius.
const baseCreateCss = SvgCanvas2D.createCss;
SvgCanvas2D.createCss = (w, h, align, valign, wrap, overflow, clip, bg, border, flex, block, scale, callback) =>
  baseCreateCss(w, h, align, valign, wrap, overflow, clip, bg, border, flex, block, scale, (dx, dy, f, item, blk, ofl) => {
    const pill = typeof border === 'string' && PILL_BORDERS.has(border);
    callback(dx, dy, f, item, pill ? `${blk}border-radius: ${LABEL_RADIUS}px; padding: ${LABEL_PAD_Y}px ${LABEL_PAD_X + 1}px; ` : blk, ofl);
  });

// Plain-text label backgrounds (screen for labels without html=1, and every export): the pill's padding and radius.
const PILL_BORDERS: ReadonlySet<string> = new Set(Object.values(LABEL_PILL).map((p) => p.border));
const baseAddTextBackground = SvgCanvas2D.prototype.addTextBackground;
SvgCanvas2D.prototype.addTextBackground = function (this: SvgCanvas2D, ...args: Parameters<SvgCanvas2D['addTextBackground']>) {
  const node = args[0] as unknown as Element;
  const before = node.firstChild;
  baseAddTextBackground.apply(this, args);
  const rect = node.firstChild as Element | null;
  if (!rect || rect === before || rect.tagName !== 'rect' || !PILL_BORDERS.has(this.state.fontBorderColor ?? '')) return;
  const n = (a: string) => Number(rect.getAttribute(a));
  rect.setAttribute('x', String(n('x') - LABEL_PAD_X));
  rect.setAttribute('y', String(n('y') - LABEL_PAD_Y));
  rect.setAttribute('width', String(n('width') + 2 * LABEL_PAD_X));
  rect.setAttribute('height', String(n('height') + 2 * LABEL_PAD_Y));
  rect.setAttribute('rx', String(LABEL_RADIUS));
};

/** Default look of cells that carry no colors of their own. Cells with authored colors keep them in both themes. */
export const PALETTE: Record<Theme, { fill: string; stroke: string; text: string }> = {
  light: { fill: '#ffffff', stroke: '#000000', text: '#000000' },
  dark: { fill: '#1f2937', stroke: '#9ca3af', text: '#e5e7eb' },
};

export interface MaxGraphEngineOptions {
  /** Without a container the engine runs headless: model, selection and undo work, nothing renders. */
  container?: HTMLElement;
  /** Test seam: builds the routing worker. Called lazily, only once an avoid-preset edge exists, and again after a fatal worker error. */
  createAvoidWorker?: () => AvoidWorker | undefined;
  /**
   * Address of the routing worker script, for a bundle that cannot work it out itself (the IIFE viewer: the bundler's own
   * address is read from `document.currentScript`, which is empty by the time a worker is needed). Must be same-origin with the page.
   */
  avoidWorkerUrl?: string;
  /** Test seam: the auto-layout used by arrange(). Defaults to ELK, loaded on first use. */
  layoutEngine?: LayoutEngine;
  /**
   * Viewer mode: no maxGraph interaction plugins (no selection, editing, connecting, rubber band), no panning or free-draw
   * handlers, and avoid-preset edges that already carry stored waypoints are not sent to the router, so a file whose routes
   * are stored never starts the routing worker. The model API still works (the viewer loads files and the overlay reads it).
   */
  readOnly?: boolean;
}

/**
 * maxGraph parses a style token with `split('=')` and keeps only the second part, so a value that contains '='
 * (the base64 padding of `image=data:image/svg+xml,...==`) loses everything after it. Hide every '=' after the first
 * in a token behind a private-use character for the import, then put them back on the imported cells.
 */
const EQ_MASK = String.fromCharCode(0xe000);
export function protectStyleEquals(xml: string): string {
  if (!/style="[^"]*=[^";]*=/.test(xml)) return xml;
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror')[0]) return xml;
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    const style = el.getAttribute('style');
    if (!style || !style.includes('=')) continue;
    el.setAttribute(
      'style',
      style
        .split(';')
        .map((t) => {
          const i = t.indexOf('=');
          return i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).split('=').join(EQ_MASK);
        })
        .join(';'),
    );
  }
  return new XMLSerializer().serializeToString(doc);
}
function restoreStyleEquals(cells: Record<string, Cell> | null | undefined): void {
  for (const cell of Object.values(cells ?? {})) {
    const style = cell.getStyle() as Record<string, unknown> | null;
    if (!style) continue;
    for (const [k, v] of Object.entries(style)) {
      if (typeof v === 'string' && v.includes(EQ_MASK)) style[k] = v.split(EQ_MASK).join('=');
    }
  }
}

/** Diagram-wide settings kept as attributes of every layer (see documentAttr). */
const DOCUMENT_ATTRS = ['anim_mode', 'anim_scenes'];

/** How far a duplicate sits from its original, down and right, in diagram units. */
const DUPLICATE_OFFSET = 20;

export class MaxGraphEngine implements DiagramEngine {
  private readonly graph: Graph;
  private readonly container?: HTMLElement;
  private readonly undoManager = new UndoManager();
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private edgePreset: EdgePreset = 'orthogonal';
  private connectorType: ConnectorType | null = null;
  private lineJumps = false;
  private hopRefreshPending = false;
  private theme: Theme = 'light';
  private loading = false;
  private added = 0;
  private activeLayerKey?: string;
  private tool: Tool = 'select';
  /** Space is held: the canvas pans with the left button, as the hand tool does. */
  private spaceDown = false;
  private freeDraw?: FreeDraw;
  private panKeyListeners?: { down: (e: KeyboardEvent) => void; up: (e: KeyboardEvent) => void; blur: () => void };
  private scrollListener?: () => void;

  private readonly createAvoidWorker: () => AvoidWorker | undefined;
  private avoidWorker?: AvoidWorker;
  private avoidRouter?: AvoidRouter;
  /** True while applying routes: the router's own writes must not trigger another route request, nor enter undo history. */
  private routing = false;
  /** True between the selection handler's start() and reset(), i.e. while a drag gesture is in progress. */
  private dragging = false;
  private escapeListener?: (e: KeyboardEvent) => void;
  private routePending = false;
  private lastRequestKey?: string;
  private lastRequestTier?: Tier;
  private respawns = 0;
  private warnedNoWorker = false;
  private destroyed = false;
  private chrome?: CanvasChrome;
  private themeObserver?: MutationObserver;
  private badgeLayer?: SpeedBadgeLayer;
  private speedBadgesVisible = true;
  private badgeSuppressor?: (id: string) => boolean;
  /** Set after MAX_RESPAWNS consecutive worker failures; cleared by load() or choosing the avoid preset again. */
  private gaveUp = false;
  /** Edges whose points we wrote, so points can be cleared if an undo strips their avoid marker (route writes bypass undo). */
  private routedEdges = new Set<string>();
  /** True between the first live-preview frame of a drag and its reset(): routes then go to previewPoints, never the model. */
  private previewing = false;
  /** True while our own response handler re-invokes updateLivePreview, so that call does not request again. */
  private applyingPreview = false;
  /** Preview routes by edge id: absolute interior bend points, converted against the edge state's own origin when laid out,
   * so they stay right whether an ancestor is being dragged (preview) or has just been moved (drop). View-only, never serialized. */
  private previewPoints = new Map<string, Point[]>();
  /** True only inside a live-preview frame (view states shifted); outside it the states are unshifted and preview points would mislay edges. */
  private inPreviewFrame = false;
  /** After a drop the preview routes stay until the full-quality response replaces them, so edges do not pop back to stale points. */
  private holdingPreview = false;
  private holdTimer?: ReturnType<typeof setTimeout>;
  /** A non-routing model change happened during the drag: a drop (kept preview) rather than a cancel. */
  private droppedDuringPreview = false;
  /** True while the selection handler's own moveCells (the drop) runs. */
  private dropping = false;
  private lastOffsets?: Map<Cell, { dx: number; dy: number }>;
  /** Whether this drag has any unpinned avoid edge; decided once per drag so idle drags cost nothing per mouse move. */
  private previewEnabled?: boolean;
  /** Built on a drag's first preview frame and kept while the model is unchanged, so a mouse move does not re-walk the model. */
  private dragIndex?: { gen: number; cells: Cell[]; id: number; moved: Set<string>; index?: RouteIndex };
  private dragIndexes = 0;

  private readonly layoutEngine: LayoutEngine;
  /** Bumps on load and on every edit that is not a route write; arrange() drops its result if it changed while ELK ran. */
  private docGen = 0;
  private readonly readOnly: boolean;
  private arranging = false;

  constructor({ container, createAvoidWorker, avoidWorkerUrl, layoutEngine, readOnly = false }: MaxGraphEngineOptions = {}) {
    this.readOnly = readOnly;
    const interactive = !!container && !readOnly;
    this.container = container;
    this.layoutEngine = layoutEngine ?? elkLayout;
    this.createAvoidWorker = createAvoidWorker ?? (() => createBrowserWorker(avoidWorkerUrl));
    this.graph = new Graph(container, undefined, interactive ? [...getDefaultPlugins(), RubberBandHandler] : []);
    const graph = this.graph;

    // Viewer: switch the graph's own mouse handling off as well (no plugins are installed, but nothing should react if one appears).
    if (readOnly) graph.setEnabled(false);
    graph.setGridEnabled(true);
    graph.setGridSize(GRID);
    graph.setHtmlLabels(true);
    graph.setAllowDanglingEdges(false);
    graph.setConnectable(false);

    // draw.io's `group` style: a container that draws nothing.
    graph.getStylesheet().putCellStyle('group', { fillColor: 'none', strokeColor: 'none', gradientColor: 'none', verticalAlign: 'top', pointerEvents: false } as CellStyle);

    // Edges stay in the layer they were made in when their terminals are regrouped or moved between layers; maxGraph would
    // otherwise re-parent them to the terminals' common ancestor and their waypoints (in the parent's frame) would shift.
    graph.getDataModel().maintainEdgeParent = false;

    // New shapes and edges (the connect handler asks the graph too) go into the active layer.
    graph.getDefaultParent = () => this.activeLayer();
    // Cells of a locked or hidden layer (or under a locked/hidden ancestor) cannot be selected, edited, moved or deleted.
    const isCellLocked = graph.isCellLocked.bind(graph);
    const isCellSelectable = graph.isCellSelectable.bind(graph);
    const isCellDeletable = graph.isCellDeletable.bind(graph);
    graph.isCellLocked = (cell) => isCellLocked(cell) || this.underLock(cell);
    graph.isCellSelectable = (cell) => isCellSelectable(cell) && !this.underLock(cell) && !this.isHidden(cell);
    graph.isCellDeletable = (cell) => isCellDeletable(cell) && !this.underLock(cell);

    // maxGraph's defaults show an <object> cell's tag name ("object") as its label and, on edit, replace
    // the element with a string, which would drop the cell's metadata. Read and write the label attribute instead.
    graph.convertValueToString = (cell) => labelOf(cell.getValue());
    // As in draw.io, only `html=1` cells have HTML labels; others are plain text (maxGraph's default is graph-wide).
    graph.isHtmlLabel = (cell) => String((graph.getCurrentCellStyle(cell) as Record<string, unknown> | null)?.html) === '1';
    // HTML labels reach the page through innerHTML: sanitise what is rendered (imported files included). The stored
    // label stays as it was. The export path turns HTML labels into text (ExportCanvas), so it never renders markup.
    const getLabel = graph.getLabel.bind(graph);
    graph.getLabel = (cell) => {
      const label = getLabel(cell);
      return typeof label === 'string' && cell && graph.isHtmlLabel(cell) ? sanitizeLabelHtml(label) : label;
    };
    graph.cellLabelChanged = (cell, value, autoSize = false) => {
      graph.batchUpdate(() => {
        graph.getDataModel().setValue(cell, withLabel(cell.getValue(), String(value ?? '')));
        if (autoSize) graph.cellSizeUpdated(cell, false);
      });
    };

    if (container && interactive) {
      InternalEvent.disableContextMenu(container);
      // maxGraph cancels a drag on its ESCAPE event, which only its KeyHandler fires and we do not install: fire it ourselves.
      // The cancel is SelectionHandler.reset(), so shapes and edges return to where they started and no undo entry is made.
      this.escapeListener = (e) => {
        if (e.key === 'Escape' && this.dragging) graph.fireEvent(new EventObject(InternalEvent.ESCAPE, { event: e }));
      };
      container.ownerDocument.addEventListener('keydown', this.escapeListener);
      this.installPanning(container);
      this.freeDraw = new FreeDraw({
        container,
        overlayHost: () => this.overlayHost(),
        panning: () => this.tool === 'hand' || this.spaceDown,
        clientToGraph: (p) => this.clientToGraph(p),
        clientToView: (p) => {
          const r = container.getBoundingClientRect();
          return { x: p.x - r.left - container.clientLeft + container.scrollLeft, y: p.y - r.top - container.clientTop + container.scrollTop };
        },
        scale: () => graph.getView().scale,
        snap: (v) => this.snap(v),
        strokeColour: () => PALETTE[this.theme].stroke,
        commit: (kind, points) => {
          if (this.addFreeEdge(kind, points) === null) this.emit({ type: 'refused', text: this.noLayerText() });
        },
      });
      const connections = graph.getPlugin<ConnectionHandler>('ConnectionHandler');
      if (connections) {
        // The connect tool drags from anywhere on a shape, so the whole shape is the hotspot.
        connections.marker.hotspot = 1;
        // An edge in a locked or hidden layer could not be selected: refuse rather than create it.
        const connect = connections.connect.bind(connections);
        connections.connect = (source, target, evt, dropTarget) => {
          // Dangling ends are allowed while a free edge is selected (so its ends can be moved); the connect tool still joins two shapes.
          if (!target) return;
          if (this.canCreate()) connect(source, target, evt, dropTarget);
          else this.emit({ type: 'refused', text: this.noLayerText() });
        };
        connections.insertEdge = (parent, id, value, source, target) =>
          graph.insertEdge({
            parent,
            id: id || undefined,
            value: this.newEdgeValue(value),
            source,
            target,
            style: this.newEdgeStyle(),
          });
      }
    }

    if (container) {
      // Edges hop over the edges drawn before them when their style says jumpStyle; others draw as before.
      graph.getCellRenderer().defaultEdgeShape = JumpConnectorShape;
      // The default edge style names the registered 'connector' shape, which bypasses defaultEdgeShape.
      const renderer = graph.getCellRenderer();
      const shapeConstructor = renderer.getShapeConstructor.bind(renderer);
      renderer.getShapeConstructor = (state) => {
        const ctor = shapeConstructor(state);
        return ctor === ConnectorShape ? JumpConnectorShape : ctor;
      };
      // Hand-editing an avoid edge's waypoints pins it (in the same undo step) so the router stops overwriting them.
      graph.createEdgeHandlerInstance = (state) =>
        isAvoidStyle(state.style as Record<string, unknown>)
          ? new AvoidEdgeHandler(state, (edge) => this.pinEdge(edge))
          : new EdgeHandler(state);
    }

    // Model edits during a gesture are routed with the cheap tier; the reset() that ends the gesture
    // clears the flag before the (microtask-coalesced) request is built, so a drop routes once, at full quality.
    const selection = graph.getPlugin<SelectionHandler>('SelectionHandler');
    // While dragging, edges follow the moving shapes: maxGraph's live preview shifts the dragged shapes' view states
    // each mouse move; the router computes preview routes for those positions, and updatePoints below substitutes them.
    // The model is untouched until the drop. Above this many dragged cells maxGraph falls back to the outline preview.
    if (selection) selection.maxLivePreview = 20;
    // Clicking like draw.io. maxGraph already selects a group member's outermost unselected group on the first click and the
    // member on the next (its initial-cell and delayed-selection hooks); draw.io also keeps a click on a sibling of the
    // selected cell at that level, so moving between members of an open group does not jump back to the group.
    if (selection) {
      const initialCell = selection.getInitialCellForEvent.bind(selection);
      selection.getInitialCellForEvent = (me) => {
        const cell = me.getState()?.cell;
        const openParent = graph.getSelectionCell()?.getParent();
        if (cell && openParent?.isVertex() && cell.getParent() === openParent) return cell;
        return initialCell(me);
      };
    }
    // Shift-click extends or reduces the selection, like Ctrl/Cmd-click (draw.io). On a selected avoid edge, Shift-click
    // still adds or removes a waypoint and the edge stays selected: its edge handler consumes that press and its release.
    const isToggleEvent = graph.isToggleEvent.bind(graph);
    graph.isToggleEvent = (evt) => isToggleEvent(evt) || !!(evt as MouseEvent | null)?.shiftKey;
    const view = graph.getView();
    const updatePoints = view.updatePoints.bind(view);
    view.updatePoints = (edge, points, source, target) => {
      const preview = this.inPreviewFrame || this.holdingPreview ? this.previewPoints.get(edge.cell.getId() as string) : undefined;
      updatePoints(edge, preview ? preview.map((p) => new MxPoint(p.x - edge.origin.x, p.y - edge.origin.y)) : points, source, target);
    };
    const validate = view.validate.bind(view);
    view.validate = (cell) => {
      validate(cell);
      this.emit({ type: 'geometry' });
    };
    if (selection) {
      const start = selection.start.bind(selection);
      const reset = selection.reset.bind(selection);
      const mouseUp = selection.mouseUp.bind(selection);
      const updateLivePreview = selection.updateLivePreview.bind(selection);
      const frame = (dx: number, dy: number) => {
        this.inPreviewFrame = true;
        try {
          updateLivePreview(dx, dy);
        } finally {
          this.inPreviewFrame = false;
        }
      };
      selection.updateLivePreview = (dx, dy) => {
        if (this.applyingPreview) return frame(dx, dy);
        if (selection.cloning || !this.hasPreviewEdges()) return updateLivePreview(dx, dy);
        const offsets = this.previewOffsets(selection.cells ?? [], dx / view.scale, dy / view.scale);
        if (!offsets.size) return updateLivePreview(dx, dy);
        if (!this.previewing) {
          this.previewing = true;
          this.droppedDuringPreview = false;
          this.finishHold();
          this.previewPoints.clear();
        }
        this.lastOffsets = offsets;
        frame(dx, dy);
        this.requestPreviewRoutes(offsets);
      };
      // The drop is the one model change that keeps the preview routes; only moveCells called by the handler itself counts
      // (not an undo or a script during the drag), and a clone drag leaves the originals where they were.
      const moveCells = selection.moveCells.bind(selection);
      selection.moveCells = (cells, dx, dy, clone, target, evt) => {
        this.dropping = !clone;
        try {
          moveCells(cells, dx, dy, clone, target, evt);
        } finally {
          this.dropping = false;
        }
      };
      // maxGraph applies the drop (moveCells) inside mouseUp and calls reset() afterwards; if the move throws, still end the gesture.
      selection.mouseUp = (sender, me) => {
        try {
          mouseUp(sender, me);
        } catch (err) {
          if (this.dragging) selection.reset();
          throw err;
        }
      };
      selection.start = (...args) => {
        this.dragging = true;
        this.previewEnabled = undefined;
        this.finishHold(); // a new drag must not inherit the previous drop's held routes
        this.dragIndex = undefined;
        this.previewPoints.clear();
        start(...args);
      };
      selection.reset = () => {
        const wasPreviewing = this.previewing;
        const dropped = wasPreviewing && this.droppedDuringPreview;
        this.previewing = false;
        this.previewEnabled = undefined;
        this.lastOffsets = undefined;
        this.droppedDuringPreview = false;
        let cancelled: string[] = [];
        if (dropped && this.previewPoints.size) this.startHold();
        else {
          // Escape/cancel: the model is unchanged, edges go straight back (including edges that only routed around the dragged shape).
          cancelled = [...this.previewPoints.keys()];
          this.previewPoints.clear();
        }
        const was = this.dragging;
        this.dragging = false;
        try {
          reset();
          this.relayoutEdges(cancelled);
        } finally {
          // A cheap-tier request went out mid-drag: follow it with a full-quality one.
          if ((was || wasPreviewing) && this.avoidRouter && this.lastRequestTier === 'cheap') this.scheduleRoute();
          if (was) this.scheduleHopRefresh();
        }
      };
    }

    const model = graph.getDataModel();
    const record = (_: unknown, evt: { getProperty(name: string): unknown }) => {
      // Route writes are derived data: keeping them out of history means undo needs no extra step to
      // "undo a route", and the change an undo causes simply re-routes.
      if (!this.loading && !this.routing) this.undoManager.undoableEditHappened(evt.getProperty('edit') as never);
    };
    model.addListener(InternalEvent.UNDO, record);
    graph.getView().addListener(InternalEvent.UNDO, record);
    this.undoManager.addListener(InternalEvent.UNDO, () => this.emitHistory());
    this.undoManager.addListener(InternalEvent.REDO, () => this.emitHistory());
    this.undoManager.addListener(InternalEvent.ADD, () => this.emitHistory());
    model.addListener(InternalEvent.CHANGE, () => {
      if (this.loading) return;
      if (!this.routing) this.docGen++;
      if (this.previewing && this.dropping && !this.routing) this.droppedDuringPreview = true;
      // Any other edit while held routes are shown (pin, waypoint, undo) must not be painted over by them.
      else if (this.holdingPreview && !this.routing) this.finishHold();
      this.syncDangling();
      this.emit(this.routing ? { type: 'change', derived: true } : { type: 'change' });
      this.scheduleHopRefresh();
      if (!this.routing) {
        this.clearOrphanedRoutes();
        this.scheduleRoute();
      }
    });
    graph.getSelectionModel().addListener(InternalEvent.CHANGE, () => {
      this.syncDangling();
      this.emit({ type: 'selection', ids: this.selectionIds() });
    });

    if (container) {
      // The canvas background and its 24px line grid are CSS (index.css, .graph-canvas): they follow the theme tokens.
      container.classList.add('graph-canvas');
      this.chrome = new CanvasChrome(graph, resolveCanvasTokens('light'));
      // The app toggles the `dark` class after the engine's setTheme runs; re-read the tokens once it has.
      if (typeof MutationObserver !== 'undefined') {
        this.themeObserver = new MutationObserver(() => this.applyChromeTheme());
        this.themeObserver.observe(container.ownerDocument.documentElement, { attributes: true, attributeFilter: ['class'] });
      }
    }
    // Dark theme: only cells without authored colours are themed (see contentColors.ts). Light theme: a label with no
    // explicit colour on an authored fill gets black or white by luminance, so screen and the (light) SVG export agree.
    const baseCellStyle = graph.getCellStyle.bind(graph);
    graph.getCellStyle = (cell) => {
      const style = baseCellStyle(cell);
      const raw = cell.getStyle() ?? {};
      const authored = this.authoredColours(raw, graph);
      if (this.theme !== 'dark') return cell.isEdge() ? style : applyLightInk(style, authored);
      return applyContentColours(style, authored, PALETTE.dark, cell.isEdge());
    };
    this.setTheme('light');
    if (container) {
      this.badgeLayer = new SpeedBadgeLayer(this, {
        zoom: () => graph.getView().scale,
        theme: () => this.theme,
        dragging: () => this.dragging,
        suppressed: (id) => this.badgeSuppressor?.(id) ?? false,
      });
    }
  }

  /** Authored colours per raw style object. Styles are replaced, never mutated, so identity is a safe key. */
  private authoredCache = new WeakMap<object, Record<string, unknown>>();

  /** The cell's style resolved without theme defaults (a colour key is present only when the file set it). */
  private authoredColours(raw: CellStyle, graph: Graph): Record<string, unknown> {
    let authored = this.authoredCache.get(raw);
    if (!authored) {
      authored = { ...graph.getStylesheet().getCellStyle(raw, {}) };
      // An explicit "none" is authored too; the stylesheet merge drops it.
      for (const k of ['fillColor', 'strokeColor', 'fontColor'] as const) if (raw[k] !== undefined && authored[k] === undefined) authored[k] = raw[k];
      this.authoredCache.set(raw, authored);
    }
    return authored;
  }

  load(modelXml: string): void {
    this.docGen++;
    this.loading = true;
    try {
      this.graph.clearSelection();
      const model = this.graph.getDataModel();
      // One update, so the view first renders after the '=' are back (a masked data: URL fails to load in the browser).
      model.beginUpdate();
      try {
        new ModelXmlSerializer(model).import(protectStyleEquals(modelXml));
        restoreStyleEquals(model.cells);
      } finally {
        model.endUpdate();
      }
    } finally {
      this.loading = false;
    }
    this.activeLayerKey = undefined;
    this.undoManager.clear();
    this.emitHistory();
    this.emit({ type: 'selection', ids: [] });
    this.emit({ type: 'load' });
    this.gaveUp = false;
    this.routedEdges.clear();
    this.endPreview();
    this.scheduleRoute();
    this.scheduleHopRefresh();
  }

  serialize(): string {
    return exportDrawioModel(this.graph.getDataModel());
  }

  addShape(kind: ShapeKind, at?: Point): string | null {
    if (!this.canCreate()) return null;
    const { width, height } = SHAPE_SIZES[kind];
    const p = at ?? this.nextInsertPoint(width, height);
    const cell = this.graph.insertVertex({
      parent: this.activeLayer(),
      position: [this.snap(p.x), this.snap(p.y)],
      size: [width, height],
      value: '',
      style: { ...SHAPE_STYLES[kind] } as CellStyle,
    });
    this.graph.setSelectionCell(cell);
    return cell.getId() as string;
  }

  clientToGraph(client: Point): Point | null {
    const c = this.container;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    if (client.x < r.left || client.x > r.right || client.y < r.top || client.y > r.bottom) return null;
    const view = this.graph.getView();
    const s = view.scale;
    return {
      x: (client.x - r.left - c.clientLeft + c.scrollLeft) / s - view.translate.x,
      y: (client.y - r.top - c.clientTop + c.scrollTop) / s - view.translate.y,
    };
  }

  addImage(uri: string, size: { w: number; h: number }, at?: Point): string | null {
    if (!this.canCreate()) return null;
    const p = at ?? this.nextInsertPoint(size.w, size.h);
    const cell = this.graph.insertVertex({
      parent: this.activeLayer(),
      position: [this.snap(p.x), this.snap(p.y)],
      size: [size.w, size.h],
      value: '',
      style: {
        shape: 'image',
        image: uri,
        imageAspect: 1,
        verticalLabelPosition: 'bottom',
        verticalAlign: 'top',
        labelPosition: 'center',
        align: 'center',
        html: 1,
      } as unknown as CellStyle,
    });
    this.graph.setSelectionCell(cell);
    return cell.getId() as string;
  }

  addIcon(icon: IconDef, at?: Point): string | null {
    if (!this.canCreate()) return null;
    const p = at ?? this.nextInsertPoint(ICON_SIZE, ICON_SIZE);
    const cell = this.graph.insertVertex({
      parent: this.activeLayer(),
      position: [this.snap(p.x), this.snap(p.y)],
      size: [ICON_SIZE, ICON_SIZE],
      // Vendor brand rules: the service name stays next to a pack icon, and the artwork keeps its aspect (never stretched).
      value: icon.role ? withAttributes(icon.pack ? icon.label : '', { role: icon.role }) : icon.pack ? icon.label : '',
      style: {
        shape: 'image',
        image: iconDataUri(icon.svg),
        ...(icon.pack ? { imageAspect: 1 } : {}),
        verticalLabelPosition: 'bottom',
        verticalAlign: 'top',
        labelPosition: 'center',
        align: 'center',
        html: 1,
      } as CellStyle,
    });
    this.graph.setSelectionCell(cell);
    return cell.getId() as string;
  }

  deleteSelection(): number {
    const cells = this.graph.getSelectionCells();
    if (!cells.length) return 0;
    this.graph.removeCells(cells, true);
    return cells.length;
  }

  groupSelection(): string | null {
    const vertices = this.topLevel(this.graph.getSelectionCells().filter((c) => c.isVertex() && c.getGeometry()));
    if (!vertices.length) return null;
    const order = this.documentOrder();
    vertices.sort((a, b) => order.get(a)! - order.get(b)!);
    const parent = vertices[0].getParent()!;
    const frame = this.originOf(vertices[0]); // group geometry lives in the first cell's parent frame
    const abs = vertices.map((v) => {
      const o = this.originOf(v);
      const g = v.getGeometry()!;
      return { x: o.x + g.x, y: o.y + g.y, w: g.width, h: g.height };
    });
    const left = Math.min(...abs.map((b) => b.x)) - GROUP_PADDING;
    const top = Math.min(...abs.map((b) => b.y)) - GROUP_PADDING;
    const right = Math.max(...abs.map((b) => b.x + b.w)) + GROUP_PADDING;
    const bottom = Math.max(...abs.map((b) => b.y + b.h)) + GROUP_PADDING;
    const group = new MxCell('', new Geometry(left - frame.x, top - frame.y, right - left, bottom - top), { baseStyleNames: ['group'], ...GROUP_LOOK } as unknown as CellStyle);
    group.setVertex(true);
    group.setConnectable(false);
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      model.add(parent, group, parent.getChildCount());
      vertices.forEach((v, i) => {
        const geo = v.getGeometry()!.clone();
        geo.x = abs[i].x - left;
        geo.y = abs[i].y - top;
        model.add(group, v, group.getChildCount());
        model.setGeometry(v, geo);
      });
    } finally {
      model.endUpdate();
    }
    this.graph.setSelectionCell(group);
    return group.getId() as string;
  }

  ungroupSelection(): string[] {
    const selected = this.graph.getSelectionCells();
    let groups = selected.filter((c) => c.isVertex() && c.getChildCount() > 0);
    if (!groups.length) {
      const parents = selected.map((c) => c.getParent()).filter((p): p is Cell => !!p && p.isVertex() && isGroupStyle(p.getStyle() as Record<string, unknown>));
      groups = [...new Set(parents)];
    }
    if (!groups.length) return [];
    const model = this.graph.getDataModel();
    const released: Cell[] = [];
    model.beginUpdate();
    try {
      for (const group of groups) {
        const parent = group.getParent()!;
        const gg = group.getGeometry();
        let index = parent.getIndex(group);
        for (const child of [...group.getChildren()]) {
          // The child's geometry is relative to the group; the group's own position puts it in the parent's frame.
          const geo = child.getGeometry()?.clone();
          if (geo && gg) this.shiftGeometry(child, geo, gg.x, gg.y);
          model.add(parent, child, ++index);
          if (geo) model.setGeometry(child, geo);
          released.push(child);
        }
        this.graph.removeCells([group], false);
      }
    } finally {
      model.endUpdate();
    }
    this.graph.setSelectionCells(released);
    return released.map((c) => c.getId() as string);
  }

  private alignable(): Cell[] {
    return this.topLevel(this.graph.getSelectionCells().filter((c) => c.isVertex() && c.getGeometry()));
  }

  canAlignSelection(): boolean {
    return this.alignable().length >= 2;
  }

  canDistributeSelection(): boolean {
    return this.alignable().length >= 3;
  }

  alignSelection(mode: AlignMode): number {
    return this.shiftSelection((boxes) => alignBoxes(boxes, mode), 2);
  }

  distributeSelection(axis: DistributeAxis): number {
    return this.shiftSelection((boxes) => distributeBoxes(boxes, axis), 3);
  }

  /** Applies shifts computed from the selection's absolute boxes, as one undo step. Fewer than `min` vertices: nothing. */
  private shiftSelection(compute: (boxes: Box[]) => Shifts, min: number): number {
    const cells = this.alignable();
    if (cells.length < min) return 0;
    const byId = new Map(cells.map((c) => [c.getId() as string, c]));
    const shifts = compute(
      cells.map((c) => {
        const o = this.originOf(c);
        const g = c.getGeometry()!;
        return { id: c.getId() as string, x: o.x + g.x, y: o.y + g.y, w: g.width, h: g.height };
      }),
    );
    const moved = new Map<string, { dx: number; dy: number }>();
    for (const [id, { dx, dy }] of shifts) {
      const r = { dx: Math.round(dx), dy: Math.round(dy) };
      if (r.dx || r.dy) moved.set(id, r);
    }
    if (!moved.size) return 0;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const [id, { dx, dy }] of moved) {
        const cell = byId.get(id)!;
        const geo = cell.getGeometry()!.clone();
        geo.x += dx;
        geo.y += dy;
        model.setGeometry(cell, geo);
      }
      this.releaseMovedEdges(moved, new Set(cells));
    } finally {
      model.endUpdate();
    }
    return moved.size;
  }

  async arrange(direction: ArrangeDirection, options: ArrangeOptions = {}): Promise<number> {
    if (this.arranging) {
      this.emit({ type: 'refused', text: 'An arrange is already running.' });
      return 0;
    }
    this.arranging = true;
    try {
      return await this.arrangeNow(direction, options);
    } finally {
      this.arranging = false;
    }
  }

  private async arrangeNow(direction: ArrangeDirection, options: ArrangeOptions): Promise<number> {
    const model = this.graph.getDataModel();
    const usable = (c: Cell) => c.isVertex() && !!c.getGeometry() && !this.isHidden(c) && !this.underLock(c);
    const selected = this.graph.getSelectionCells().filter(usable);
    let nodes: Cell[];
    if (selected.length) nodes = this.topLevel(selected);
    else {
      nodes = [];
      for (const layer of this.layerCells()) for (const c of layer.getChildren()) if (usable(c)) nodes.push(c);
    }
    if (!nodes.length) return 0;
    const key = (n: Cell) => n.getId() as string;
    const nodeSet = new Set(nodes);
    const nodeOf = (v: Cell | null): string | undefined => {
      for (let c = v; c; c = c.getParent()) if (nodeSet.has(c)) return key(c);
      return undefined;
    };
    const edges: { id: string; from: string; to: string }[] = [];
    for (const e of this.allEdges().filter((c) => !this.isHidden(c))) {
      const from = nodeOf(e.source);
      const to = nodeOf(e.target);
      if (from && to && from !== to) edges.push({ id: key(e), from, to });
    }
    const before = new Map(
      nodes.map((n) => {
        const o = this.originOf(n);
        const g = n.getGeometry()!;
        return [key(n), { x: o.x + g.x, y: o.y + g.y }] as const;
      }),
    );
    const gen = this.docGen;
    const placed = await this.layoutEngine.layout({
      nodes: nodes.map((n) => ({ id: key(n), w: n.getGeometry()!.width, h: n.getGeometry()!.height })),
      edges,
      direction,
      nodeSpacing: options.nodeSpacing ?? DEFAULT_NODE_SPACING,
      layerSpacing: options.layerSpacing ?? DEFAULT_LAYER_SPACING,
    });
    if (this.destroyed) return 0;
    if (gen !== this.docGen) {
      this.emit({ type: 'refused', text: 'The diagram changed during arrange; nothing was moved. Try again.' });
      return 0;
    }
    // Anchor the result at the block's original top-left so it does not jump across the canvas.
    const ids = nodes.map(key).filter((id) => placed.has(id) && model.getCell(id));
    if (!ids.length) return 0;
    const originX = Math.min(...ids.map((id) => before.get(id)!.x));
    const originY = Math.min(...ids.map((id) => before.get(id)!.y));
    const minX = Math.min(...ids.map((id) => placed.get(id)!.x));
    const minY = Math.min(...ids.map((id) => placed.get(id)!.y));
    const moved = new Map<string, { dx: number; dy: number }>();
    model.beginUpdate();
    try {
      for (const id of ids) {
        const cell = model.getCell(id)!;
        const dx = Math.round(originX + placed.get(id)!.x - minX) - before.get(id)!.x;
        const dy = Math.round(originY + placed.get(id)!.y - minY) - before.get(id)!.y;
        if (!dx && !dy) continue;
        const geo = cell.getGeometry()!.clone();
        geo.x += dx;
        geo.y += dy;
        model.setGeometry(cell, geo);
        moved.set(id, { dx, dy });
      }
      if (moved.size) this.releaseMovedEdges(moved, nodeSet);
    } finally {
      model.endUpdate();
    }
    return ids.length;
  }

  /**
   * After a layout: an edge whose two ends moved by different amounts loses its waypoints and its pin (a stale hand-placed
   * route would cut across the new layout; avoid edges are then re-routed by the router). An edge whose ends moved together
   * is translated, or left alone when it lives inside a moved group. Edges with unmoved ends are not touched.
   */
  private releaseMovedEdges(moved: Map<string, { dx: number; dy: number }>, nodes: Set<Cell>): void {
    const model = this.graph.getDataModel();
    const none = { dx: 0, dy: 0 };
    const shiftOf = (v: Cell | null) => {
      for (let c = v; c; c = c.getParent()) if (nodes.has(c)) return moved.get(c.getId() as string) ?? none;
      return none;
    };
    const within = (v: Cell | null, group: Cell) => {
      for (let c = v; c; c = c.getParent()) if (c === group) return true;
      return false;
    };
    /** The moved node that carries this edge along, because the edge is parented inside it. */
    const carrier = (e: Cell) => {
      for (let c = e.getParent(); c; c = c.getParent()) if (nodes.has(c) && moved.has(c.getId() as string)) return c;
      return undefined;
    };
    for (const e of this.allEdges()) {
      const a = shiftOf(e.source);
      const b = shiftOf(e.target);
      if (!a.dx && !a.dy && !b.dx && !b.dy) continue;
      const group = carrier(e);
      // Inside a moved group with both ends in it: the whole edge travels with the group unchanged.
      if (group && within(e.source, group) && within(e.target, group)) continue;
      const geo = e.getGeometry()?.clone();
      if (!group && a.dx === b.dx && a.dy === b.dy) {
        if (geo) {
          this.shiftGeometry(e, geo, a.dx, a.dy);
          model.setGeometry(e, geo);
        }
        continue;
      }
      const style = e.getStyle() as Record<string, unknown>;
      if (isPinned(style)) {
        const next: Record<string, unknown> = { ...style };
        delete next[PIN_STYLE_KEY];
        model.setStyle(e, next as CellStyle);
      }
      if (geo?.points?.length) {
        geo.points = [];
        model.setGeometry(e, geo);
      }
    }
  }

  private allEdges(): Cell[] {
    const out: Cell[] = [];
    const walk = (p: Cell) => {
      for (const c of p.getChildren()) {
        if (c.isEdge()) out.push(c);
        walk(c);
      }
    };
    walk(this.graph.getDataModel().getRoot()!);
    return out;
  }

  /** Moves a cell's geometry by (dx, dy): a vertex's position, or an edge's waypoints and free end points. */
  private shiftGeometry(cell: Cell, geo: Geometry, dx: number, dy: number): void {
    if (!dx && !dy) return;
    if (cell.isVertex()) {
      geo.x += dx;
      geo.y += dy;
      return;
    }
    const shift = (p: MxPoint) => new MxPoint(p.x + dx, p.y + dy);
    if (geo.points) geo.points = geo.points.map(shift);
    if (geo.sourcePoint) geo.sourcePoint = shift(geo.sourcePoint);
    if (geo.targetPoint) geo.targetPoint = shift(geo.targetPoint);
  }

  listLayers(): LayerInfo[] {
    return this.layerCells().map((cell, i) => ({
      id: cell.getId() as string,
      name: labelOf(cell.getValue()) || `Layer ${i + 1}`,
      visible: !!cell.isVisible(), // an imported visible="0" arrives as the number 0
      locked: isLockedStyle(cell.getStyle() as Record<string, unknown>),
    }));
  }

  addLayer(name = ''): string {
    const model = this.graph.getDataModel();
    const root = model.getRoot()!;
    const layer = new MxCell(name || `Layer ${root.getChildCount() + 1}`);
    const settings = this.documentSettings();
    model.beginUpdate();
    try {
      model.add(root, layer, root.getChildCount());
      this.spreadDocumentSettings(settings);
    } finally {
      model.endUpdate();
    }
    this.activeLayerKey = layer.getId() as string;
    return this.activeLayerKey;
  }

  /** The diagram-wide settings kept on layers (see documentAttr), by name. */
  private documentSettings(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const name of DOCUMENT_ATTRS) {
      const v = this.documentAttr(name);
      if (v) out[name] = v;
    }
    return out;
  }

  /** Puts the settings on every layer that lacks them, so no layer is the only keeper of one. Call inside an update. */
  private spreadDocumentSettings(settings: Record<string, string>): void {
    const model = this.graph.getDataModel();
    for (const layer of this.layerCells()) {
      const missing = Object.entries(settings).filter(([name, v]) => attrsOf(layer.getValue())[name] !== v);
      if (missing.length) model.setValue(layer, withAttributes(layer.getValue(), Object.fromEntries(missing)));
    }
  }

  renameLayer(id: string, name: string): void {
    const layer = this.layerById(id);
    this.graph.getDataModel().setValue(layer, withLabel(layer.getValue(), name));
  }

  removeLayer(id: string): RemoveLayerResult {
    const layer = this.layerById(id);
    if (this.layerCells().length === 1) return { ok: false, reason: 'last' };
    if (layer.getChildCount() > 0) return { ok: false, reason: 'not-empty' };
    const model = this.graph.getDataModel();
    const settings = this.documentSettings();
    model.beginUpdate();
    try {
      model.remove(layer);
      this.spreadDocumentSettings(settings); // the layer that goes may have been the only one that carried a setting
    } finally {
      model.endUpdate();
    }
    return { ok: true };
  }

  setLayerVisible(id: string, visible: boolean): void {
    const layer = this.layerById(id);
    if (!!layer.isVisible() === visible) return;
    if (!visible) this.leaveActive(layer);
    this.graph.getDataModel().setVisible(layer, visible);
    this.dropUnselectable();
  }

  setLayerLocked(id: string, locked: boolean): void {
    const layer = this.layerById(id);
    const style: Record<string, unknown> = { ...(layer.getStyle() as Record<string, unknown>) };
    if (isLockedStyle(style) === locked) return;
    if (locked) this.leaveActive(layer);
    if (locked) style.locked = 1;
    else delete style.locked;
    this.graph.getDataModel().setStyle(layer, style as CellStyle);
    this.dropUnselectable();
  }

  activeLayerId(): string {
    return this.activeLayer().getId() as string;
  }

  setActiveLayer(id: string): boolean {
    const layer = this.layerById(id);
    if (this.refusal(layer)) return false;
    this.activeLayerKey = layer.getId() as string;
    return true;
  }

  moveSelectionToLayer(id: string): MoveToLayerResult {
    const layer = this.layerById(id);
    const reason = this.refusal(layer);
    if (reason) return { ok: false, reason };
    const cells = this.topLevel(this.graph.getSelectionCells()).filter((c) => c.getParent() !== layer);
    if (!cells.length) return { ok: true };
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const cell of cells) {
        // Geometry is relative to the old parent (a group); the layer is the origin, so make it absolute.
        const o = this.originOf(cell);
        const geo = cell.getGeometry()?.clone();
        if (geo) this.shiftGeometry(cell, geo, o.x, o.y);
        model.add(layer, cell, layer.getChildCount());
        if (geo) model.setGeometry(cell, geo);
      }
    } finally {
      model.endUpdate();
    }
    this.dropUnselectable();
    return { ok: true };
  }

  canUngroupSelection(): boolean {
    return this.graph
      .getSelectionCells()
      .some((c) => (c.isVertex() && c.getChildCount() > 0) || (c.getParent()?.isVertex() && isGroupStyle(c.getParent()!.getStyle() as Record<string, unknown>)));
  }

  /** Why the layer cannot take new cells, if it cannot. */
  private refusal(layer: Cell): 'locked' | 'hidden' | null {
    if (isLockedStyle(layer.getStyle() as Record<string, unknown>)) return 'locked';
    return layer.isVisible() ? null : 'hidden';
  }

  /** True when the active layer can hold cells the user can then select. */
  private canCreate(): boolean {
    return this.refusal(this.activeLayer()) === null;
  }

  private noLayerText(): string {
    return 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.';
  }

  /** The active layer is about to be locked or hidden: hand the role to the first usable other layer, if there is one. */
  private leaveActive(layer: Cell): void {
    if (this.activeLayer() !== layer) return;
    const next = this.layerCells().find((l) => l !== layer && this.refusal(l) === null);
    if (next) this.activeLayerKey = next.getId() as string;
  }

  private layerCells(): Cell[] {
    return this.graph.getDataModel().getRoot()!.getChildren();
  }

  private layerById(id: string): Cell {
    const layer = this.layerCells().find((l) => l.getId() === id);
    if (!layer) throw new Error(`No layer with id "${id}"`);
    return layer;
  }

  /** The chosen layer, or the first one when none was chosen or it is gone (removed, undone, a new document). */
  private activeLayer(): Cell {
    const layers = this.layerCells();
    const chosen = layers.find((l) => l.getId() === this.activeLayerKey) ?? layers[0];
    // Undo or a loaded file can leave the choice locked or hidden.
    return this.refusal(chosen) ? (layers.find((l) => this.refusal(l) === null) ?? chosen) : chosen;
  }

  /** True when the cell or an ancestor is hidden (a hidden layer hides everything in it). */
  private isHidden(cell: Cell): boolean {
    for (let c: Cell | null = cell; c; c = c.getParent()) if (!c.isVisible()) return true;
    return false;
  }

  /** True when the cell or an ancestor carries `locked=1` (a locked layer locks everything in it). */
  private underLock(cell: Cell): boolean {
    for (let c: Cell | null = cell; c; c = c.getParent()) if (isLockedStyle(c.getStyle() as Record<string, unknown>)) return true;
    return false;
  }

  /** Drops cells that a lock or hide just made unselectable from the selection. */
  private dropUnselectable(): void {
    const selection = this.graph.getSelectionCells();
    const keep = selection.filter((c) => this.graph.isCellSelectable(c));
    if (keep.length !== selection.length) this.graph.setSelectionCells(keep);
  }

  /** The cells without a selected ancestor: moving or regrouping those carries the rest along. */
  private topLevel(cells: Cell[]): Cell[] {
    const set = new Set(cells);
    return cells.filter((c) => {
      for (let p = c.getParent(); p; p = p.getParent()) if (set.has(p)) return false;
      return true;
    });
  }

  private documentOrder(): Map<Cell, number> {
    const order = new Map<Cell, number>();
    const walk = (cell: Cell) => {
      for (const child of cell.getChildren()) {
        order.set(child, order.size);
        walk(child);
      }
    };
    walk(this.graph.getDataModel().getRoot()!);
    return order;
  }

  selectionIds(): string[] {
    return this.graph.getSelectionCells().map((c) => c.getId() as string);
  }

  edgePaths(): EdgePath[] {
    if (!this.container) return [];
    const view = this.graph.getView();
    const out: EdgePath[] = [];
    for (const edge of this.allEdges()) {
      const state = view.getState(edge);
      if (!state?.shape?.node || this.isHidden(edge)) continue;
      const d = strokePathData(state.shape.node as Element) ?? polylineData(state.absolutePoints);
      if (d) out.push({ id: edge.getId() as string, d, stroke: strokeOf(state.style) });
    }
    return out;
  }

  labelRects(): LabelRect[] {
    if (!this.container) return [];
    const view = this.graph.getView();
    const out: LabelRect[] = [];
    for (const edge of this.allEdges()) {
      if (this.isHidden(edge)) continue;
      const state = view.getState(edge);
      const box = state?.text?.boundingBox;
      if (!state?.text?.node || !box || !box.width || !box.height) continue;
      const px = LABEL_PAD_X + 1;
      const py = LABEL_PAD_Y + 1;
      out.push({ x: box.x - px, y: box.y - py, w: box.width + 2 * px, h: box.height + 2 * py });
    }
    return out;
  }

  overlayHost(): SVGGElement | null {
    return (this.container ? (this.graph.getView().getOverlayPane() as SVGGElement | null) : null) ?? null;
  }

  /** The animation overlay says which edges show their speed on moving dots; those edges skip the static badge. */
  setBadgeSuppressor(suppressed: ((id: string) => boolean) | undefined): void {
    this.badgeSuppressor = suppressed;
    this.badgeLayer?.refresh();
  }

  /** Redraws the static speed badges (the suppressor's answers changed). */
  refreshSpeedBadges(): void {
    this.badgeLayer?.refresh();
  }

  currentTheme(): Theme {
    return this.theme;
  }

  setSpeedBadgesVisible(visible: boolean): void {
    this.speedBadgesVisible = visible;
    this.badgeLayer?.setVisible(visible);
  }

  /** Link-speed badges for export, laid out in the same (view) space the export canvas draws cells in. */
  private exportBadges(scale: number, skip?: (id: string) => boolean) {
    const edges: BadgeEdge[] = [];
    const cache = new BadgeCache();
    const view = this.graph.getView();
    let any = false;
    for (const edge of this.allEdges()) {
      const state = view.getState(edge);
      if (!state || this.isHidden(edge)) continue;
      const node = state.shape?.node as Element | undefined;
      const d = (node ? strokePathData(node) : null) ?? polylineData(state.absolutePoints);
      if (!d) continue;
      const id = edge.getId() as string;
      const { text } = skip?.(id) ? { text: '' } : speedOf(attrsOf(edge.getValue()));
      if (text) any = true;
      edges.push({ id, d, text, label: labelOf(edge.getValue()), color: readFlows(attrsOf(edge.getValue()))[0]?.color ?? strokeOf(state.style) });
    }
    if (!any) return [];
    return placeBadges(edges, { scale, fontPx: BADGE_FONT * scale, cache });
  }

  getCells(): CellInfo[] {
    const out: CellInfo[] = [];
    const walk = (cell: ReturnType<typeof this.graph.getDefaultParent>, layer: string) => {
      for (const child of cell.getChildren()) {
        if (child.isVertex() || child.isEdge()) {
          out.push({
            id: child.getId() as string,
            kind: child.isEdge() ? 'edge' : 'vertex',
            label: labelOf(child.getValue()),
            source: child.source?.getId() ?? undefined,
            target: child.target?.getId() ?? undefined,
            attrs: attrsOf(child.getValue()),
            ...styleField(child.getStyle()),
            parent: cell.getId() as string,
            layer,
            ...(this.isHidden(child) ? { hidden: true } : {}),
            ...(this.isFreeStroke(child) ? { free: true } : {}),
          });
        }
        walk(child, layer);
      }
    };
    // Top-level children of the root are the layers.
    for (const layer of this.graph.getDataModel().getRoot()!.getChildren()) walk(layer, layer.getId() as string);
    return out;
  }

  modelGeometry(): ModelGeometry {
    const vertices: VertexGeometry[] = [];
    const edges: EdgeGeometry[] = [];
    const rects = new Map<string, Rect>();
    const pending: { cell: Cell; parents: string[]; origin: Pt; hidden: boolean }[] = [];
    const walk = (parent: Cell, parents: string[], ox: number, oy: number, hiddenAbove: boolean) => {
      for (const cell of parent.getChildren()) {
        const hidden = hiddenAbove || !cell.isVisible();
        const geo = cell.getGeometry();
        const id = cell.getId() as string;
        if (cell.isVertex() && geo) {
          const x = ox + geo.x;
          const y = oy + geo.y;
          const style = cell.getStyle() as Record<string, unknown>;
          rects.set(id, { x, y, w: geo.width, h: geo.height });
          vertices.push({ id, x, y, w: geo.width, h: geo.height, parents, rotation: Number(style.rotation) || 0, hidden });
          walk(cell, [...parents, id], x, y, hidden);
        } else if (cell.isEdge()) {
          pending.push({ cell, parents, origin: { x: ox, y: oy }, hidden });
        } else walk(cell, [...parents, id], ox, oy, hidden);
      }
    };
    // Top-level children of the root are the layers; their own geometry does not offset anything.
    for (const layer of this.graph.getDataModel().getRoot()!.getChildren()) walk(layer, [layer.getId() as string], 0, 0, !layer.isVisible());
    // Edges last: both ends' boxes are known by then.
    for (const { cell, parents, origin, hidden } of pending) {
      const geo = cell.getGeometry();
      const style = cell.getStyle() as Record<string, unknown>;
      const waypoints = (geo?.points ?? []).map((p) => ({ x: p.x + origin.x, y: p.y + origin.y }));
      const from = cell.source ? rects.get(cell.source.getId() as string) : undefined;
      const to = cell.target ? rects.get(cell.target.getId() as string) : undefined;
      const loose = (p: { x: number; y: number } | null | undefined): Pt | undefined => (p ? { x: p.x + origin.x, y: p.y + origin.y } : undefined);
      const points: Pt[] = [];
      const first = waypoints[0] ?? (to ? centre(to) : loose(geo?.targetPoint));
      const last = waypoints[waypoints.length - 1] ?? (from ? centre(from) : loose(geo?.sourcePoint));
      const start = from ? boundaryPoint(from, first ?? centre(from), anchorOf(style, 'exit')) : loose(geo?.sourcePoint);
      const end = to ? boundaryPoint(to, last ?? centre(to), anchorOf(style, 'entry')) : loose(geo?.targetPoint);
      if (start) points.push(start);
      points.push(...waypoints);
      if (end) points.push(end);
      edges.push({
        id: cell.getId() as string,
        source: cell.source?.getId() ?? undefined,
        target: cell.target?.getId() ?? undefined,
        parents,
        points,
        hidden,
      });
    }
    return { vertices, edges };
  }

  updateAttributes(changes: AttributeChange[]): void {
    const model = this.graph.getDataModel();
    // Resolve every change first so a bad id or name throws before anything is applied.
    // Several changes to one cell build on each other.
    const prepared = new Map<NonNullable<ReturnType<typeof model.getCell>>, Element>();
    for (const { id, attrs } of changes) {
      const cell = model.getCell(id);
      if (!cell) throw new Error(`No cell with id "${id}"`);
      prepared.set(cell, withAttributes(prepared.get(cell) ?? cell.getValue(), attrs));
    }
    model.beginUpdate();
    try {
      for (const [cell, value] of prepared) model.setValue(cell, value);
    } finally {
      model.endUpdate();
    }
  }

  setLabelText(id: string, text: string): void {
    const cell = this.graph.getDataModel().getCell(id);
    if (!cell) throw new Error(`No cell with id "${id}"`);
    this.setLabel(id, this.graph.isHtmlLabel(cell) ? escapeLabelText(text) : text);
  }

  setLabel(id: string, label: string): void {
    const model = this.graph.getDataModel();
    const cell = model.getCell(id);
    if (!cell) throw new Error(`No cell with id "${id}"`);
    model.setValue(cell, withLabel(cell.getValue(), label));
  }

  select(ids: string[]): void {
    const model = this.graph.getDataModel();
    this.graph.setSelectionCells(ids.map((id) => model.getCell(id)).filter((c): c is NonNullable<typeof c> => !!c));
  }

  selectAll(): void {
    this.graph.selectAll(this.activeLayer());
  }

  duplicateSelection(): string[] | null {
    const piece = this.exportSelectionFragment();
    if (!piece) return null;
    const box = this.graph.getBoundingBoxFromGeometry(this.graph.getSelectionCells(), true);
    const at = box ? { x: box.x + DUPLICATE_OFFSET, y: box.y + DUPLICATE_OFFSET } : undefined;
    return this.insertFragment(piece.xml, piece, at);
  }

  exportSvg(margin = 10, opts: { skipBadge?: (id: string) => boolean; area?: ExportArea } = {}): SvgExport | null {
    const graph = this.graph;
    const view = graph.getView();
    // Cells that use the default colours would come out light-on-dark in the dark theme; export in the light palette.
    const theme = this.theme;
    if (theme !== 'light') this.setTheme('light');
    try {
      const all = graph.getGraphBounds();
      const state = view.getState(graph.getDataModel().getRoot()!);
      if (!state || !all.width || !all.height) return null;
      // "Current view": the rectangle the canvas shows (view-space px, so scroll offsets), no margin. Cells outside it are still drawn
      // but fall outside the viewBox. A view with no part of the diagram in it exports nothing.
      const c = this.container;
      const visible = opts.area === 'view' && c ? { x: c.scrollLeft, y: c.scrollTop, width: c.clientWidth, height: c.clientHeight } : null;
      if (visible) {
        margin = 0;
        const apart = all.x >= visible.x + visible.width || all.x + all.width <= visible.x || all.y >= visible.y + visible.height || all.y + all.height <= visible.y;
        if (!visible.width || !visible.height || apart) return null;
      }
      const bounds = visible ?? all;
      const scale = view.scale;
      const w = Math.ceil(bounds.width + 2 * margin * scale);
      const h = Math.ceil(bounds.height + 2 * margin * scale);
      const doc = document.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
      const root = doc.documentElement as unknown as SVGElement;
      root.setAttribute('width', `${w / scale}px`);
      root.setAttribute('height', `${h / scale}px`);
      root.setAttribute('viewBox', `0 0 ${w} ${h}`);
      root.setAttribute('version', '1.1');
      const canvas = new ExportCanvas(root, false);
      canvas.foEnabled = false; // plain <text>: renders anywhere and converts to PDF
      // Shapes call canvas.scale(view.scale) and paint in unscaled units, and the canvas applies its translate before that scale, so
      // a translate given in output pixels would be multiplied by the view scale (the shift seen after zoomFit/zoomIn).
      canvas.translate(Math.floor(margin * scale - bounds.x) / scale, Math.floor(margin * scale - bounds.y) / scale);
      new ImageExport().drawState(state, canvas);
      if (this.speedBadgesVisible) {
        // Same space as the cells: the canvas translate is applied to coordinates, so the badge group carries it as a transform.
        // Drawn at 11 px at 100% (the export is scaled back by view.scale), light palette, after the cells so the pill breaks the line.
        const badges = this.exportBadges(scale, opts.skipBadge);
        if (badges.length) {
          const g = badgesToSvg(doc, badges, 'light', BADGE_EXPORT_FONT);
          g.setAttribute('transform', `translate(${Math.floor(margin * scale - bounds.x)} ${Math.floor(margin * scale - bounds.y)})`);
          root.appendChild(g);
        }
      }
      return {
        svg: new XMLSerializer().serializeToString(root),
        width: w / scale,
        height: h / scale,
        view: { scale, x: Math.floor(margin * scale - bounds.x), y: Math.floor(margin * scale - bounds.y) },
      };
    } finally {
      if (theme !== 'light') this.setTheme(theme);
    }
  }

  undo(): void {
    this.graph.stopEditing(true);
    if (this.undoManager.canUndo()) this.undoManager.undo();
  }

  redo(): void {
    this.graph.stopEditing(true);
    if (this.undoManager.canRedo()) this.undoManager.redo();
  }

  canUndo = () => this.undoManager.canUndo();
  canRedo = () => this.undoManager.canRedo();

  setTool(tool: Tool): void {
    this.tool = tool;
    this.graph.setConnectable(tool === 'connect');
    this.freeDraw?.setKind(tool === 'line' || tool === 'arrow' || tool === 'pen' ? tool : null);
    this.applyPanMode();
  }

  /**
   * Moving an end of a selected free edge (one with an end missing) leaves it unattached; every other edge keeps refusing
   * to be left dangling. Re-read on selection and on model change, since attaching the second end ends the exception.
   */
  private syncDangling(): void {
    this.graph.setAllowDanglingEdges(this.graph.getSelectionCells().some((c) => c.isEdge() && (!c.source || !c.target)));
  }

  /** A stroke drawn with the line, arrow or pen tool and still joined to nothing. */
  private isFreeStroke(cell: Cell): boolean {
    return cell.isEdge() && !cell.source && !cell.target && String((cell.getStyle() as Record<string, unknown> | null)?.[FREE_STYLE_KEY]) === '1';
  }

  /** Drawn strokes keep the style they were drawn with: presets, jumps and connector types are for connections. */
  private connectable(cells: Cell[]): Cell[] {
    return cells.filter((c) => c.isEdge() && !this.isFreeStroke(c));
  }

  /** Hand tool or held Space: the left button pans and nothing is selected, moved or rubber-banded. */
  private applyPanMode(): void {
    const pan = this.tool === 'hand' || this.spaceDown;
    const panning = this.graph.getPlugin<PanningHandler>('PanningHandler');
    if (panning) {
      panning.useLeftButtonForPanning = pan;
      panning.ignoreCell = pan;
    }
    this.graph.getPlugin<SelectionHandler>('SelectionHandler')?.setEnabled(!pan);
    this.graph.getPlugin<RubberBandHandler>('RubberBandHandler')?.setEnabled(!pan);
    // Only the connect tool lets a drag from a shape draw an edge; leaving pan mode must not switch the handler back on for the other tools.
    this.graph.setConnectable(this.tool === 'connect' && !pan);
    if (this.container) {
      const drawing = this.tool === 'line' || this.tool === 'arrow' || this.tool === 'pen';
      this.container.style.cursor = pan ? 'grab' : this.tool === 'connect' || drawing ? 'crosshair' : '';
    }
  }

  /** Panning with the middle button, the hand tool and Space; and the scroll event the minimap follows. */
  private installPanning(container: HTMLElement): void {
    this.graph.setPanning(true);
    const panning = this.graph.getPlugin<PanningHandler>('PanningHandler');
    if (panning) {
      // Not maxGraph's defaults (Ctrl+Shift-drag would clash with Shift-click selecting, and the right button has no pan here).
      panning.usePopupTrigger = false;
      // The view follows the mouse: dragging right shows what is to the left, as the scroll position of a window would. maxGraph's own
      // pan moves the drawing with the mouse (grab), so while its handler is active the offset it asks for is mirrored around where it started.
      const panGraph = this.graph.panGraph.bind(this.graph);
      this.graph.panGraph = (dx, dy) => (panning.active ? panGraph(2 * panning.dx0 - dx, 2 * panning.dy0 - dy) : panGraph(dx, dy));
      panning.isPanningTrigger = (me) => {
        const button = (me.getEvent() as MouseEvent).button;
        return button === 1 || (button === 0 && (this.tool === 'hand' || this.spaceDown));
      };
    }
    const doc = container.ownerDocument;
    // Space must not pan while it is typed into a field or presses a button.
    const typing = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest('input, textarea, select, button, [contenteditable=""], [contenteditable="true"], [role=menuitem], [role=dialog]');
    const down = (e: KeyboardEvent) => {
      // Not mid-gesture: disabling the handlers under a move or a connect would strand its preview.
      if (e.key !== ' ' || e.repeat || typing(e.target) || this.spaceDown || this.dragging) return;
      this.spaceDown = true;
      e.preventDefault();
      this.applyPanMode();
    };
    const release = () => {
      if (!this.spaceDown) return;
      this.spaceDown = false;
      this.applyPanMode();
    };
    const up = (e: KeyboardEvent) => e.key === ' ' && release();
    doc.addEventListener('keydown', down);
    doc.addEventListener('keyup', up);
    doc.defaultView?.addEventListener('blur', release);
    this.panKeyListeners = { down, up, blur: release };
    this.scrollListener = () => this.emit({ type: 'viewport' });
    container.addEventListener('scroll', this.scrollListener, { passive: true });
  }

  // A setting for the whole diagram lives on every layer (draw.io ignores it), so removing or reordering layers cannot lose it;
  // it is read from the first layer that has it.
  documentAttr(name: string): string | null {
    for (const layer of this.layerCells()) {
      const v = attrsOf(layer.getValue())[name];
      if (v) return v;
    }
    return null;
  }

  setDocumentAttr(name: string, value: string | null): void {
    if ((this.documentAttr(name) ?? null) === (value || null)) return;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const layer of this.layerCells()) {
        if ((attrsOf(layer.getValue())[name] ?? null) !== (value || null)) model.setValue(layer, withAttributes(layer.getValue(), { [name]: value }));
      }
    } finally {
      model.endUpdate();
    }
  }

  viewport(): Viewport | null {
    const c = this.container;
    if (!c) return null;
    const view = this.graph.getView();
    const s = view.scale;
    return { x: c.scrollLeft / s - view.translate.x, y: c.scrollTop / s - view.translate.y, w: c.clientWidth / s, h: c.clientHeight / s, scale: s };
  }

  panTo(centre: Point): void {
    const c = this.container;
    if (!c) return;
    const view = this.graph.getView();
    const s = view.scale;
    c.scrollLeft = (centre.x + view.translate.x) * s - c.clientWidth / 2;
    c.scrollTop = (centre.y + view.translate.y) * s - c.clientHeight / 2;
  }

  exportSelectionFragment(): Fragment | null {
    return extractFragment(this.serialize(), this.selectionIds(), this.modelGeometry());
  }

  insertFragment(fragmentXml: string, size: { w: number; h: number }, at?: Point): string[] | null {
    // The loader is lenient (a loop or a dangling parent yields a wrecked model, not an error), so check first, then read into a
    // model of its own: a piece that is not a diagram changes nothing here.
    validateModelXml(fragmentXml);
    const temp = new GraphDataModel();
    new ModelXmlSerializer(temp).import(protectStyleEquals(fragmentXml));
    restoreStyleEquals(temp.cells);
    // Every layer of the piece lands in the active layer.
    const cells = (temp.getRoot()?.getChildren() ?? []).flatMap((layer) => layer.getChildren());
    if (!cells.length) throw new Error('the stencil is empty');
    if (!this.canCreate()) return null;
    const p = at ?? this.nextInsertPoint(size.w, size.h);
    const graph = this.graph;
    let added: Cell[] = [];
    graph.batchUpdate(() => {
      added = graph.importCells(cells, this.snap(p.x), this.snap(p.y), this.activeLayer()) as Cell[];
    });
    graph.setSelectionCells(added);
    return added.map((c) => c.getId() as string);
  }

  renderFragmentSvg(fragmentXml: string): SvgExport | null {
    const scratch = new MaxGraphEngine();
    try {
      scratch.load(fragmentXml);
      return scratch.exportSvg(4);
    } finally {
      scratch.destroy();
    }
  }

  cellsOfModel(modelXml: string): CellInfo[] {
    const scratch = new MaxGraphEngine();
    try {
      scratch.load(modelXml);
      return scratch.getCells();
    } finally {
      scratch.destroy();
    }
  }

  addFreeEdge(kind: DrawKind, points: Point[]): string | null {
    if (!this.canCreate() || points.length < 2) return null;
    const graph = this.graph;
    const model = graph.getDataModel();
    let created: Cell | null = null;
    model.beginUpdate();
    try {
      const edge = graph.insertEdge({ parent: this.activeLayer(), value: '', style: { ...FREE_EDGE_STYLES[kind] } as CellStyle });
      const geo = edge.getGeometry() ?? new Geometry();
      geo.relative = true;
      geo.setTerminalPoint(new MxPoint(points[0]!.x, points[0]!.y), true);
      const last = points[points.length - 1]!;
      geo.setTerminalPoint(new MxPoint(last.x, last.y), false);
      geo.points = kind === 'pen' ? points.slice(1, -1).map((p) => new MxPoint(p.x, p.y)) : [];
      model.setGeometry(edge, geo);
      created = edge;
    } finally {
      model.endUpdate();
    }
    graph.setSelectionCell(created);
    return created.getId() as string;
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.authoredCache = new WeakMap();
    const c = PALETTE[theme];
    const stylesheet = this.graph.getStylesheet();
    Object.assign(stylesheet.getDefaultVertexStyle(), { fillColor: c.fill, strokeColor: c.stroke, fontColor: c.text });
    const pill = LABEL_PILL[theme];
    Object.assign(stylesheet.getDefaultEdgeStyle(), {
      strokeColor: c.stroke,
      fontColor: theme === 'light' ? LABEL_TEXT_LIGHT : c.text,
      fontFamily: LABEL_FONT,
      labelBackgroundColor: pill.bg,
      labelBorderColor: pill.border,
    });
    this.applyChromeTheme();
    this.graph.refresh();
    this.badgeLayer?.refresh();
  }

  /** Selection, handles, connection points and hover ring follow the theme tokens; diagram content is not touched. */
  private applyChromeTheme(): void {
    if (!this.chrome || this.destroyed) return;
    const tokens = resolveCanvasTokens(this.theme);
    applyHandlerTheme(tokens);
    this.chrome.setTokens(tokens);
  }

  styleSelection(patch: Record<string, string | number | null>, kind: 'vertex' | 'edge', options?: { label?: string }): void {
    const cells = this.graph.getSelectionCells().filter((c) => (kind === 'edge' ? c.isEdge() && !this.isFreeStroke(c) : c.isVertex()));
    if (!cells.length) return;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const cell of cells) {
        const style: Record<string, unknown> = { ...((cell.getStyle() as Record<string, unknown> | null) ?? {}) };
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) delete style[key];
          else style[key] = value;
        }
        const before = (cell.getStyle() as Record<string, unknown> | null) ?? {};
        const unchanged = Object.keys(style).length === Object.keys(before).length && Object.entries(style).every(([k, v]) => before[k] === v);
        if (!unchanged) model.setStyle(cell, style as CellStyle); // an identical style would only add an empty undo step
        if (options?.label !== undefined) this.setLabelText(cell.getId() as string, options.label);
      }
    } finally {
      model.endUpdate();
    }
  }

  setEdgePreset(preset: EdgePreset, options?: { selectionOnly?: boolean }): void {
    if (!options?.selectionOnly) this.edgePreset = preset;
    if (preset === 'avoid') {
      this.gaveUp = false;
      this.respawns = 0;
    }
    const model = this.graph.getDataModel();
    const edges = this.connectable(this.graph.getSelectionCells());
    if (!edges.length) return;
    model.beginUpdate();
    try {
      for (const edge of edges) {
        const old = edge.getStyle() as Record<string, unknown>;
        const style: Record<string, unknown> = { ...old };
        for (const key of EDGE_PRESET_KEYS) delete style[key];
        model.setStyle(edge, { ...style, ...EDGE_PRESETS[preset] } as CellStyle);
        if (preset !== 'avoid' && isAvoidStyle(old)) {
          // Leaving avoid: the libavoid polyline would otherwise linger as stale manual waypoints.
          const geo = edge.getGeometry()?.clone();
          if (geo && geo.points?.length) {
            geo.points = [];
            model.setGeometry(edge, geo);
          }
        }
      }
    } finally {
      model.endUpdate();
    }
  }

  /** Style for a new edge: the current preset plus connector type and line hops when they are switched on. */
  private newEdgeStyle(): Record<string, string | number> {
    return {
      ...EDGE_PRESETS[this.edgePreset],
      ...(this.connectorType ? CONNECTOR_STYLES[this.connectorType] : {}),
      ...(this.lineJumps ? JUMP_STYLE : {}),
    };
  }

  setConnectorType(type: ConnectorType | null, options?: { selectionOnly?: boolean; defaultOnly?: boolean }): void {
    if (!options?.selectionOnly) this.connectorType = type;
    if (options?.defaultOnly) return;
    // Only edges that would actually change: same type again is a no-op, and clearing leaves untyped edges (which may be hand-styled) alone.
    const edges = this.graph
      .getSelectionCells()
      .filter((c) => c.isEdge() && !this.isFreeStroke(c) && (attrsOf(c.getValue())[CONNECTOR_ATTR] ?? null) !== type);
    if (!edges.length) return;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const edge of edges) {
        const style: Record<string, unknown> = { ...(edge.getStyle() as Record<string, unknown>) };
        for (const key of CONNECTOR_STYLE_KEYS) delete style[key];
        model.setStyle(edge, { ...style, ...(type ? CONNECTOR_STYLES[type] : {}) } as CellStyle);
      }
      this.updateAttributes(edges.map((e) => ({ id: e.getId() as string, attrs: { [CONNECTOR_ATTR]: type } })));
    } finally {
      model.endUpdate();
    }
  }

  setLineJumps(on: boolean): void {
    this.lineJumps = on;
    const edges = this.connectable(this.graph.getSelectionCells());
    if (!edges.length) return;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const edge of edges) {
        const style: Record<string, unknown> = { ...(edge.getStyle() as Record<string, unknown>) };
        if (on) Object.assign(style, JUMP_STYLE);
        else {
          delete style[JUMP_STYLE_KEY];
          delete style[JUMP_SIZE_KEY];
        }
        model.setStyle(edge, style as CellStyle);
      }
    } finally {
      model.endUpdate();
    }
  }

  /**
   * A hop depends on other edges, so an edge whose own cell did not change can still need repainting.
   * Coalesced per synchronous run; skipped mid-drag and done once on drop.
   */
  private scheduleHopRefresh(): void {
    if (!this.container || this.hopRefreshPending || this.dragging) return;
    this.hopRefreshPending = true;
    queueMicrotask(() => {
      this.hopRefreshPending = false;
      if (this.destroyed || this.loading || this.dragging) return;
      const view = this.graph.getView();
      const renderer = this.graph.getCellRenderer();
      for (const [cell, state] of view.states) {
        if (cell.isEdge() && (state.style as Record<string, unknown>)[JUMP_STYLE_KEY]) renderer.redraw(state, true);
      }
    });
  }

  private pinEdge(edge: Cell): void {
    const style = edge.getStyle() as Record<string, unknown>;
    if (isPinned(style)) return;
    this.routedEdges.delete(edge.getId() as string); // its points are the user's now, not ours to clear
    this.graph.getDataModel().setStyle(edge, { ...style, [PIN_STYLE_KEY]: 1 } as CellStyle);
  }

  private pinnedSelection(): Cell[] {
    return this.graph.getSelectionCells().filter((c) => c.isEdge() && isAvoidStyle(c.getStyle() as Record<string, unknown>) && isPinned(c.getStyle() as Record<string, unknown>));
  }

  hasPinnedSelection(): boolean {
    return this.pinnedSelection().length > 0;
  }

  unpinSelection(): number {
    const edges = this.pinnedSelection();
    if (!edges.length) return 0;
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const edge of edges) {
        const style: Record<string, unknown> = { ...(edge.getStyle() as Record<string, unknown>) };
        delete style[PIN_STYLE_KEY];
        model.setStyle(edge, style as CellStyle);
        const geo = edge.getGeometry()?.clone();
        if (geo) {
          geo.points = [];
          model.setGeometry(edge, geo);
        }
      }
    } finally {
      model.endUpdate();
    }
    return edges.length;
  }

  zoomIn = () => void this.graph.zoomIn();
  zoomOut = () => void this.graph.zoomOut();
  zoomReset = () => void this.graph.zoomActual();
  /** Free area of the canvas (see DiagramEngine.setViewInsets); the canvas element itself stays full-bleed so every pointer path works. */
  private viewInsets = { top: 0, left: 0, right: 0, bottom: 0 };

  setViewInsets(insets: { top: number; left: number; right: number; bottom: number }): void {
    this.viewInsets = { ...insets };
  }

  /**
   * Fit into the free area (the canvas minus the floating cards, each side at least FIT_BORDER so selection handles on the
   * outermost shapes are not clipped), centred there when the diagram is smaller than it. The canvas is full-bleed; only the
   * target scale and scroll differ from a plain fit.
   */
  zoomFit = () => {
    const c = this.container;
    if (!c) return;
    // Scrollbars come and go with the content size, which changes clientWidth/Height; fit once more if the first pass changed them.
    const w0 = c.clientWidth;
    const h0 = c.clientHeight;
    this.fitOnce(c);
    if (c.clientWidth !== w0 || c.clientHeight !== h0) this.fitOnce(c);
  };

  private fitOnce(c: HTMLElement): void {
    const view = this.graph.getView();
    const b0 = this.graph.getGraphBounds();
    if (!(b0.width > 0 && b0.height > 0)) return;
    const i = this.viewInsets;
    const left = Math.max(i.left, FIT_BORDER);
    const right = Math.max(i.right, FIT_BORDER);
    const top = Math.max(i.top, FIT_BORDER);
    const bottom = Math.max(i.bottom, FIT_BORDER);
    const freeW = Math.max(1, c.clientWidth - left - right);
    const freeH = Math.max(1, c.clientHeight - top - bottom);
    const w = b0.width / view.scale;
    const h = b0.height / view.scale;
    const scale = Math.max(0.1, Math.min(MAX_FIT_SCALE, freeW / w, freeH / h));
    view.setScale(scale);
    const b1 = this.graph.getGraphBounds();
    const targetX = left + Math.max(0, (freeW - b1.width) / 2);
    const targetY = top + Math.max(0, (freeH - b1.height) / 2);
    // Move the diagram to (targetX, targetY) by translating (either direction), then scroll only for what the translate left over.
    // Shifting by the full delta, negative too, lands at the target whatever the browser clamped scrollLeft/Top to earlier.
    const dx = targetX - b1.x;
    const dy = targetY - b1.y;
    if (dx || dy) view.setTranslate(view.translate.x + dx / view.scale, view.translate.y + dy / view.scale);
    const after = this.graph.getGraphBounds();
    c.scrollLeft = Math.max(0, after.x - targetX);
    c.scrollTop = Math.max(0, after.y - targetY);
  }

  subscribe(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.destroyed = true;
    this.themeObserver?.disconnect();
    this.badgeLayer?.dispose();
    this.badgeLayer = undefined;
    this.chrome?.destroy();
    if (this.escapeListener) this.container?.ownerDocument.removeEventListener('keydown', this.escapeListener);
    this.freeDraw?.destroy();
    if (this.panKeyListeners && this.container) {
      const doc = this.container.ownerDocument;
      doc.removeEventListener('keydown', this.panKeyListeners.down);
      doc.removeEventListener('keyup', this.panKeyListeners.up);
      doc.defaultView?.removeEventListener('blur', this.panKeyListeners.blur);
    }
    if (this.scrollListener) this.container?.removeEventListener('scroll', this.scrollListener);
    this.endPreview();
    this.listeners.clear();
    this.avoidWorker?.terminate?.();
    this.avoidWorker = undefined;
    this.avoidRouter = undefined;
    this.graph.destroy();
  }

  /** Coalesces every change in the current synchronous run (a transaction, a drop plus its reset) into one request. */
  private scheduleRoute(): void {
    if (this.routePending) return;
    this.routePending = true;
    queueMicrotask(() => {
      this.routePending = false;
      this.requestRoutes();
    });
  }

  private requestRoutes(): void {
    if (this.loading || this.destroyed) return;
    // A respawn or model change mid-drag: keep asking for the shifted positions, not the model's.
    if (this.previewing && this.lastOffsets) return this.requestPreviewRoutes(this.lastOffsets);
    const snap = this.snapshotForRouter();
    if (!snap.edges.length) {
      this.lastRequestKey = undefined; // routes are gone with the edges; a later identical snapshot must be re-sent
      return;
    }
    const tier: Tier = this.dragging ? 'cheap' : 'full';
    const key = tier + JSON.stringify(snap);
    if (key === this.lastRequestKey) return;
    const router = this.ensureAvoidRouter();
    if (!router) return;
    this.lastRequestKey = key;
    this.lastRequestTier = tier;
    router.request({ ...snap, tier });
  }

  private hasPreviewEdges(): boolean {
    if (this.previewEnabled === undefined) this.previewEnabled = this.snapshotForRouter().edges.length > 0;
    return this.previewEnabled;
  }

  private startHold(): void {
    this.holdingPreview = true;
    clearTimeout(this.holdTimer);
    // If no full response ever arrives (worker gone, nothing to route) the model layout takes over again.
    this.holdTimer = setTimeout(() => this.finishHold(), HOLD_TIMEOUT_MS);
  }

  private clearHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.holdingPreview = false;
  }

  /** Drops the held preview routes and re-lays out those edges from the model (a no-op if the model already matches). */
  private finishHold(): void {
    if (!this.holdingPreview) return;
    const ids = [...this.previewPoints.keys()];
    this.clearHold();
    this.previewPoints.clear();
    if (this.destroyed) return;
    const model = this.graph.getDataModel();
    const view = this.graph.getView();
    for (const id of ids) {
      const cell = model.getCell(id);
      if (cell) view.invalidate(cell);
    }
    view.validate();
  }

  private endPreview(): void {
    this.dragIndex = undefined;
    this.previewing = false;
    this.droppedDuringPreview = false;
    this.previewEnabled = undefined;
    this.lastOffsets = undefined;
    this.dragging = false;
    this.clearHold();
    this.previewPoints.clear();
  }

  /** Top-level moved vertices only: a moved cell's descendants shift with it, so listing them would shift them twice. */
  private previewOffsets(cells: Cell[], dx: number, dy: number): Map<Cell, { dx: number; dy: number }> {
    const set = new Set(cells);
    const offsets = new Map<Cell, { dx: number; dy: number }>();
    for (const cell of cells) {
      if (!cell.isVertex()) continue;
      let nested = false;
      for (let p = cell.getParent(); p; p = p.getParent()) if (set.has(p)) nested = true;
      if (!nested) offsets.set(cell, { dx, dy });
    }
    return offsets;
  }

  /** Cheap-tier request for the positions of a drag in progress. Touches neither the model nor undo history. */
  private requestPreviewRoutes(offsets: Map<Cell, { dx: number; dy: number }>): void {
    if (this.loading || this.destroyed) return;
    const { snap, key, local } = this.previewSnapshot(offsets);
    if (!snap.edges.length) {
      // Nothing routed near the dragged shapes any more: edges left behind go back to their model routes.
      if (local && this.previewPoints.size) {
        const ids = [...this.previewPoints.keys()];
        this.previewPoints.clear();
        this.relayoutEdges(ids);
      }
      return;
    }
    if (key === this.lastRequestKey) return;
    const router = this.ensureAvoidRouter();
    if (!router) return;
    this.lastRequestKey = key;
    this.lastRequestTier = 'cheap';
    router.request({ ...snap, tier: 'cheap', ...(local ? { scope: 'local' as const } : {}) });
  }

  /**
   * The snapshot for one drag frame and its dedupe key. Small diagrams send the whole graph (keyed by its JSON). From
   * LOCAL_PREVIEW_MIN_SHAPES up, the model is indexed once per drag and each frame sends only the dragged shapes'
   * neighbourhood, keyed by the drag and its offset: no whole-graph walk or stringify per mouse move.
   */
  private previewSnapshot(offsets: Map<Cell, { dx: number; dy: number }>): { snap: { shapes: ShapeInput[]; edges: EdgeInput[] }; key: string; local: boolean } {
    const cells = [...offsets.keys()];
    let d = this.dragIndex;
    if (!d || d.gen !== this.docGen || d.cells.length !== cells.length || d.cells.some((c, i) => c !== cells[i])) {
      d = this.dragIndex = { gen: this.docGen, cells, id: ++this.dragIndexes, moved: new Set() };
      const whole = this.snapshotForRouter();
      if (whole.shapes.length >= LOCAL_PREVIEW_MIN_SHAPES) {
        const model = this.graph.getDataModel();
        const edges: IndexedEdgeInput[] = whole.edges.map((e) => {
          const cell = model.getCell(e.id)!;
          const o = this.originOf(cell);
          return { ...e, points: (cell.getGeometry()?.points ?? []).map((p) => ({ x: p.x + o.x, y: p.y + o.y })) };
        });
        d.index = buildRouteIndex(whole.shapes, edges);
        const walk = (c: Cell) => {
          if (c.isVertex()) d!.moved.add(c.getId() as string);
          c.getChildren().forEach(walk);
        };
        cells.forEach(walk);
      }
    }
    if (!d.index) {
      const snap = this.snapshotForRouter(offsets);
      return { snap, key: 'cheap' + JSON.stringify(snap), local: false };
    }
    // previewOffsets gives every top-level dragged vertex the same shift.
    const { dx, dy } = offsets.values().next().value ?? { dx: 0, dy: 0 };
    return { snap: localSnapshot(d.index, d.moved, dx, dy), key: `local:${d.id}:${dx},${dy}`, local: true };
  }

  /** Stores preview routes and has the selection handler re-lay-out the dragged frame through them (view only). */
  private applyPreviewRoutes(res: RouteResponse): void {
    const selection = this.graph.getPlugin<SelectionHandler>('SelectionHandler');
    if (!selection || this.destroyed) return;
    const model = this.graph.getDataModel();
    const before = new Map(this.previewPoints);
    this.previewPoints.clear();
    for (const { edgeId, points } of res.routes) {
      const cell = model.getCell(edgeId);
      const style = cell?.getStyle() as Record<string, unknown> | undefined;
      if (!cell || !cell.isEdge() || !isAvoidStyle(style) || isPinned(style)) continue;
      this.previewPoints.set(edgeId, points.slice(1, -1).map((p) => ({ x: p.x, y: p.y })));
    }
    // Only edges whose preview route changed (or that left the preview) need laying out again.
    const same = (a: Point[] | undefined, b: Point[]) => !!a && a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
    const changed = [...this.previewPoints].filter(([id, pts]) => !same(before.get(id), pts)).map(([id]) => id);
    for (const id of before.keys()) if (!this.previewPoints.has(id)) changed.push(id);
    if (!changed.length) return; // the last frame already drew these routes
    // Edges not attached to a dragged shape (the dragged shape is only an obstacle) are not part of the handler's frame:
    // invalidate them so the frame's own validate lays them out through their preview routes too (one whole-view validate
    // per response, not two), so they move away as the shape nears instead of jumping on the drop.
    const view = this.graph.getView();
    for (const id of changed) {
      const cell = model.getCell(id);
      if (cell) view.invalidate(cell);
    }
    // The handler restores the dragged states after each frame, so an edge revalidated on its own would be laid out
    // against the undragged shapes: re-run the frame, which shifts the states, validates, and restores.
    this.applyingPreview = true;
    try {
      selection.updateLivePreview(selection.currentDx, selection.currentDy);
    } finally {
      this.applyingPreview = false;
    }
  }

  /** Re-lays out edges from the model, or (`preview`) through the current preview routes. View only. */
  private relayoutEdges(ids: string[], preview = false): void {
    if (!ids.length || this.destroyed) return;
    const model = this.graph.getDataModel();
    const view = this.graph.getView();
    for (const id of ids) {
      const cell = model.getCell(id);
      if (cell) view.invalidate(cell);
    }
    this.inPreviewFrame = preview;
    try {
      view.validate();
    } finally {
      this.inPreviewFrame = false;
    }
  }

  private ensureAvoidRouter(): AvoidRouter | undefined {
    if (this.avoidRouter) return this.avoidRouter;
    if (this.gaveUp) return undefined;
    const worker = this.createAvoidWorker();
    if (!worker) {
      if (!this.warnedNoWorker) console.warn('Web Workers are unavailable; avoid-preset edges will not be auto-routed.');
      this.warnedNoWorker = true;
      return undefined;
    }
    this.avoidWorker = worker;
    this.avoidRouter = new AvoidRouter(
      worker,
      (res, tier) => {
        this.respawns = 0;
        // Only a cheap answer to a drag frame is a preview; anything else is a real route for the model.
        if (this.previewing && tier === 'cheap') this.applyPreviewRoutes(res);
        else {
          this.applyRoutes(res);
          if (tier === 'full') this.finishHold();
        }
      },
      () => this.respawnAvoidRouter(),
    );
    return this.avoidRouter;
  }

  /** A wasm abort leaves the worker unusable: replace it and re-request from the current model. */
  private respawnAvoidRouter(): void {
    this.avoidWorker?.terminate?.();
    this.avoidWorker = undefined;
    this.avoidRouter = undefined;
    this.lastRequestKey = undefined;
    if (++this.respawns > MAX_RESPAWNS) {
      console.warn('Avoid router keeps failing; giving up on auto-routing until the next load or avoid preset selection.');
      this.gaveUp = true;
      return;
    }
    // Re-request now (fresh Worker + AvoidRouter, current snapshot) rather than waiting for the next edit.
    this.requestRoutes();
  }

  /**
   * One walk over one model state, so shapes and edges are consistent with each other (AvoidCore's contract).
   * Every leaf vertex is an obstacle at its absolute position (parent geometry offsets summed). Vertices that
   * contain other vertices (groups/containers) are left out: as obstacles they would wall in their own
   * children, so an edge to a container is treated as dangling. Rotation is ignored.
   */
  private snapshotForRouter(offsets?: Map<Cell, { dx: number; dy: number }>): { shapes: ShapeInput[]; edges: EdgeInput[] } {
    const shapes: ShapeInput[] = [];
    const edges: EdgeInput[] = [];
    const walk = (parent: Cell, ox: number, oy: number) => {
      for (const cell of parent.getChildren()) {
        if (!cell.isVisible()) continue; // a hidden layer or group takes no part in routing
        const geo = cell.getGeometry();
        if (cell.isVertex() && geo) {
          const off = offsets?.get(cell);
          const x = ox + geo.x + (off?.dx ?? 0);
          const y = oy + geo.y + (off?.dy ?? 0);
          if (!cell.getChildren().some((c) => c.isVertex())) {
            shapes.push({ id: cell.getId() as string, x, y, w: geo.width, h: geo.height });
          }
          walk(cell, x, y);
        } else if (cell.isEdge()) {
          const from = cell.source?.getId();
          const to = cell.target?.getId();
          const style = cell.getStyle() as Record<string, unknown>;
          // A read-only viewer trusts stored waypoints, so only edges without any need the router.
          if (from && to && isAvoidStyle(style) && !isPinned(style) && !(this.readOnly && cell.getGeometry()?.points?.length)) {
            edges.push({ id: cell.getId() as string, from, to });
          }
        } else walk(cell, ox, oy);
      }
    };
    walk(this.graph.getDataModel().getRoot()!, 0, 0);
    return { shapes, edges };
  }

  /** Absolute origin of a cell's parent, the frame that an edge's geometry.points are relative to. */
  private originOf(cell: Cell): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (let p = cell.getParent(); p; p = p.getParent()) {
      const g = p.getGeometry();
      if (p.isVertex() && g) {
        x += g.x;
        y += g.y;
      }
    }
    return { x, y };
  }

  /** An undo can remove an edge's avoid marker while our (non-undoable) route points stay; drop only points we wrote. */
  private clearOrphanedRoutes(): void {
    if (!this.routedEdges.size) return;
    const model = this.graph.getDataModel();
    const stale: Cell[] = [];
    for (const id of [...this.routedEdges]) {
      const cell = model.getCell(id);
      if (cell && cell.isEdge() && isAvoidStyle(cell.getStyle() as Record<string, unknown>)) continue;
      this.routedEdges.delete(id);
      if (cell?.getGeometry()?.points?.length) stale.push(cell);
    }
    if (!stale.length) return;
    this.lastRequestKey = undefined; // cleared points make the last snapshot's routes obsolete
    this.routing = true;
    try {
      model.beginUpdate();
      try {
        for (const cell of stale) {
          const geo = cell.getGeometry()!.clone();
          geo.points = [];
          model.setGeometry(cell, geo);
        }
      } finally {
        model.endUpdate();
      }
    } finally {
      this.routing = false;
    }
  }

  private applyRoutes(res: RouteResponse): void {
    if (this.destroyed) return;
    const model = this.graph.getDataModel();
    const writes: [Cell, MxPoint[]][] = [];
    for (const { edgeId, points } of res.routes) {
      const cell = model.getCell(edgeId);
      // Ignore routes for edges that were deleted or switched to another preset while the worker was busy.
      if (!cell || !cell.isEdge() || !isAvoidStyle(cell.getStyle() as Record<string, unknown>)) continue;
      if (isPinned(cell.getStyle() as Record<string, unknown>)) continue; // hand-placed waypoints win over a stale response
      const geo = cell.getGeometry();
      if (!geo) continue;
      const o = this.originOf(cell);
      // libavoid's route runs pin to pin, i.e. shape centre to shape centre. Those first and last points are
      // the edge's terminals, which maxGraph places itself (clipped to the shape perimeter, aimed at the
      // neighbouring waypoint); keeping them would draw a bend inside each shape. Pins sit at the centre, so
      // the first/last segments are axis-aligned through it and the clipped result stays orthogonal.
      const inner = points.slice(1, -1).map((p) => new MxPoint(p.x - o.x, p.y - o.y));
      const cur = geo.points ?? [];
      if (cur.length === inner.length && cur.every((p, i) => p.x === inner[i].x && p.y === inner[i].y)) continue;
      writes.push([cell, inner]);
    }
    if (!writes.length) return;
    this.routing = true;
    try {
      model.beginUpdate();
      try {
        for (const [cell, inner] of writes) {
          this.routedEdges.add(cell.getId() as string);
          const geo = cell.getGeometry()!.clone();
          geo.points = inner;
          model.setGeometry(cell, geo);
        }
      } finally {
        model.endUpdate();
      }
    } finally {
      this.routing = false;
    }
  }

  private emit(event: EngineEvent) {
    for (const l of this.listeners) l(event);
  }

  private emitHistory() {
    this.emit({ type: 'history', canUndo: this.undoManager.canUndo(), canRedo: this.undoManager.canRedo() });
  }

  private snapOn = true;
  private defaultFlow = false;

  setDefaultFlowForNewEdges(on: boolean): void {
    this.defaultFlow = on;
  }

  /** The label/attributes of an edge about to be drawn: the default connector type and, when asked for, a default flow. */
  private newEdgeValue<T>(value: T): T | Element {
    const attrs: Record<string, string> = {};
    if (this.connectorType) attrs[CONNECTOR_ATTR] = this.connectorType;
    if (this.defaultFlow) attrs[flowAttrName('1')] = serializeFlow({ id: '1', ...DEFAULT_FLOW });
    return Object.keys(attrs).length ? withAttributes(value, attrs) : value;
  }

  setSnapToGrid(on: boolean): void {
    this.snapOn = on;
    this.graph.setGridEnabled(on);
  }

  setCanvasBackground(style: CanvasBackground): void {
    // The patterns are CSS (index.css, .graph-canvas[data-bg]); the default needs no attribute.
    if (style === 'lines') this.container?.removeAttribute('data-bg');
    else this.container?.setAttribute('data-bg', style);
  }

  private snap(v: number) {
    return this.snapOn ? Math.round(v / GRID) * GRID : Math.round(v);
  }

  /** Centre of the visible area, nudged for each shape added so they do not stack exactly. */
  private nextInsertPoint(width: number, height: number): Point {
    const nudge = (this.added++ % 8) * 40;
    const c = this.container;
    if (!c) return { x: 40 + nudge, y: 40 + nudge };
    const view = this.graph.getView();
    const s = view.scale;
    const i = this.viewInsets;
    return {
      x: (c.scrollLeft + i.left + (c.clientWidth - i.left - i.right) / 2) / s - view.translate.x - width / 2 + nudge,
      y: (c.scrollTop + i.top + (c.clientHeight - i.top - i.bottom) / 2) / s - view.translate.y - height / 2 + nudge,
    };
  }
}

