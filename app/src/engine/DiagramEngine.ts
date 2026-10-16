/**
 * The editor talks to the canvas only through this interface. The maxGraph implementation lives in
 * MaxGraphEngine.ts; nothing outside src/engine imports maxGraph, so an engine swap stays local.
 */
import type { IconDef } from '../icons/types';
import type { AlignMode, DistributeAxis } from './align';
import type { ArrangeDirection, ArrangeOptions } from './arrange';
import type { DrawKind } from './freeDraw';
import type { Fragment } from './fragment';
export type { Fragment } from './fragment';

export type ShapeKind = 'rectangle' | 'rounded' | 'ellipse' | 'diamond' | 'triangle' | 'hexagon' | 'cylinder' | 'note' | 'text';
export type EdgePreset = 'orthogonal' | 'straight' | 'curved' | 'avoid';
/** Cable medium, kept apart from the routing preset: it sets the line look and the `connector_type` attribute. */
export type ConnectorType = 'fibre' | 'copper' | 'wan';
/** select and connect work on shapes; hand pans; line, arrow and pen draw free-standing strokes. */
export type Tool = 'select' | 'connect' | 'hand' | 'line' | 'arrow' | 'pen';
export type { DrawKind } from './freeDraw';
export type { AlignMode, DistributeAxis } from './align';
export type { ArrangeDirection, ArrangeOptions } from './arrange';
export type Theme = 'light' | 'dark';

export interface Point {
  x: number;
  y: number;
}

/** A cell as plain data, for views that read the diagram (the cable schedule) without touching maxGraph. */
export interface CellInfo {
  id: string;
  kind: 'vertex' | 'edge';
  /** Label text as stored (may contain HTML). */
  label: string;
  source?: string;
  target?: string;
  /** Custom attributes (draw.io `<object>` attributes), without `id` and `label`. */
  attrs: Record<string, string>;
  /** The cell's style keys (draw.io `key=value`), for views that show its look. */
  style?: Record<string, string>;
  /** Id of the parent cell: the layer, or the group the cell is in. */
  parent?: string;
  /** Id of the layer (top-level child of the root) the cell is on. */
  layer?: string;
  /** Set (true) when the cell or one of its ancestors, typically its layer, is hidden. */
  hidden?: boolean;
  /**
   * Set (true) on a stroke drawn with the line, arrow or pen tool that is joined to no shape. Views that describe connections
   * (the cable schedule, link speed, flows) leave these out; an imported edge that is merely unattached is not one.
   */
  free?: boolean;
}

/** A draw.io layer: a top-level child of the root cell. */
export interface LayerInfo {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export type RemoveLayerResult = { ok: true } | { ok: false; reason: 'last' | 'not-empty' };

export interface AttributeChange {
  id: string;
  /** Attribute name -> new value; `null` (or empty string) removes the attribute. */
  attrs: Record<string, string | null>;
}

/** The pattern behind the diagram on screen (never exported, never saved in the file). */
export type CanvasBackground = 'lines' | 'dots' | 'cross' | 'none';

/** What an export covers: everything drawn (with a margin), or exactly what the canvas shows now. */
export type ExportArea = 'diagram' | 'view';

export interface SvgExport {
  /** Standalone SVG with plain-text labels (no foreignObject), light palette, transparent background. */
  svg: string;
  /** Size in CSS px at 100% zoom, including the margin. */
  width: number;
  height: number;
  /**
   * Where the on-screen view sits in this SVG: a view-space point (as `edgePaths()` and the animation overlay use) lands at
   * `((x + view.x) / view.scale, (y + view.y) / view.scale)` in SVG px. Absent for exports that never had a view.
   */
  view?: { scale: number; x: number; y: number };
}

/** Why a layer cannot take new or moved cells: cells there could not be selected. */
export type LayerRefusal = 'locked' | 'hidden';
export type MoveToLayerResult = { ok: true } | { ok: false; reason: LayerRefusal };

export type EngineEvent =
  | { type: 'load' }
  /** An action was refused (e.g. drawing an edge while the active layer is locked); `text` is fit to show the user. */
  | { type: 'refused'; text: string }
  /** `derived`: written by the router, not by the user, so it does not make the document modified. */
  | { type: 'change'; derived?: boolean }
  | { type: 'selection'; ids: string[] }
  /** The view was laid out again (zoom, pan, move, re-route): edge paths from `edgePaths()` may have changed. */
  | { type: 'geometry' }
  | { type: 'history'; canUndo: boolean; canRedo: boolean }
  /** The visible part of the diagram moved (scrolled, panned or zoomed). */
  | { type: 'viewport' };

/** The visible part of the diagram in model coordinates, and the zoom. */
export interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/** An edge's drawn path as SVG path data, in the coordinate space of `overlayHost()` (view space: zoom and pan applied). */
export interface EdgePath {
  id: string;
  d: string;
  /** The edge's stroke colour (`#rgb` or `#rrggbb`) when its style has one; the link-speed badge falls back to it. */
  stroke?: string;
}

/** A vertex's box in absolute model coordinates (the parent chain's offsets summed). */
export interface VertexGeometry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ancestor ids, outermost first, ending with the immediate parent; the first is the layer. */
  parents: string[];
  /** Style `rotation` in degrees, 0 when unset. */
  rotation: number;
  /** True when the cell or an ancestor (typically its layer) is hidden. */
  hidden: boolean;
}

/** An edge's path in absolute model coordinates: start point, waypoints, end point. */
export interface EdgeGeometry {
  id: string;
  source?: string;
  target?: string;
  parents: string[];
  points: Point[];
  hidden: boolean;
}

/** The whole diagram's geometry without touching the view (works headless), for exporters such as `.vsdx`. */
export interface ModelGeometry {
  vertices: VertexGeometry[];
  edges: EdgeGeometry[];
}

export interface DiagramEngine {
  /** Replaces the whole diagram with a draw.io `<mxGraphModel>`. Clears undo history; does not emit `change`. */
  load(modelXml: string): void;
  /** The current diagram as a draw.io `<mxGraphModel>`. */
  serialize(): string;

  /**
   * Adds a shape (at `at`, or near the visible centre) in the active layer and selects it. Returns its id, or null
   * (nothing created) when no layer is both visible and unlocked, since the shape could not be selected.
   */
  addShape(kind: ShapeKind, at?: Point): string | null;
  /**
   * Adds a picture (a `shape=image` vertex that keeps its aspect and carries `uri`, draw.io's `data:image/<type>,<base64>`, in its
   * style) of `size` px at `at` or the view centre. The caller has already checked and, for SVG, cleaned the file (io/images.ts).
   * Null (nothing created) under the same rules as addShape.
   */
  addImage(uri: string, size: { w: number; h: number }, at?: Point): string | null;
  /**
   * Adds an icon (a 60x60 `shape=image` vertex with the SVG embedded as draw.io's `data:image/svg+xml,<base64>`, label below,
   * `role` attribute prefilled when the icon has one). Same placement, layer and null rules as addShape. The icon is passed
   * in (not looked up by id) so the artwork can stay in its lazy chunk.
   */
  addIcon(icon: IconDef, at?: Point): string | null;
  /**
   * The diagram point under a viewport (client) point, through the canvas offset, scroll, zoom and translate, for
   * placing something dropped on the canvas. Null when the point is outside the canvas, or there is no canvas.
   */
  clientToGraph(client: Point): Point | null;
  /** Deletes the selected cells and the edges attached to them. Returns how many cells were selected. */
  deleteSelection(): number;
  selectionIds(): string[];
  /** The drawn path of every visible edge that has a state. Empty without a canvas. */
  edgePaths(): EdgePath[];
  /** SVG group above the cells, in the same coordinates as `edgePaths()`, for drawing on top of the diagram. Null without a canvas. */
  overlayHost(): SVGGElement | null;
  /** Screen boxes (overlay-host space) of the visible edge labels, so overlay drawing can stay out from under them. Empty when no edge has a label. */
  labelRects?(): { x: number; y: number; w: number; h: number }[];
  /** Every vertex and edge, in document order. */
  getCells(): CellInfo[];
  /**
   * Absolute geometry of every vertex and edge in document order, computed from the model (not the view), so it is the
   * same headless and at any zoom. Edge points run from the source end through the waypoints to the target end; an end
   * leaves its shape at the rectangle boundary towards the next point, or at a fixed anchor (`exitX`/`entryX`) when the style has one.
   */
  modelGeometry(): ModelGeometry;
  /** Sets or removes custom attributes. All changes are one undo step and report one `change`. */
  updateAttributes(changes: AttributeChange[]): void;
  /** Sets a cell's label text (one undo step); attributes are kept. */
  setLabel(id: string, label: string): void;
  /** Sets a label from plain text the user typed: escaped for an HTML (`html=1`) label so it shows literally. One undo step. */
  setLabelText(id: string, text: string): void;
  /**
   * Wraps the selected vertices in a new group vertex (draw.io style `group`, no visible shape; children keep their absolute
   * position but store geometry relative to it; bounds are the union plus padding). One undo step. Returns the group's id,
   * or null when no vertex is selected. The group is selected afterwards.
   */
  groupSelection(): string | null;
  /**
   * Dissolves the selected groups (vertices that have children; a selected child of a `group` counts as its group when no
   * group is selected). Children move to the group's parent keeping their absolute positions. One undo step.
   * Returns the ids of the released cells, which are selected afterwards.
   */
  ungroupSelection(): string[];
  /** True when ungroupSelection would do something: the selection holds a vertex with children or a child of a `group`. */
  canUngroupSelection(): boolean;

  /**
   * Aligns the selected vertices (two or more; a child of a selected group moves with it) to the selection's edge or centre line.
   * Works in absolute coordinates, so members of different groups line up. One undo step. Returns how many moved.
   */
  alignSelection(mode: AlignMode): number;
  /** True when alignSelection would do something: two or more vertices are selected (a child of a selected group does not count). */
  canAlignSelection(): boolean;
  /** True when distributeSelection would do something: three or more vertices are selected (a child of a selected group does not count). */
  canDistributeSelection(): boolean;
  /** Spaces three or more selected vertices evenly between the two outermost, which stay put. One undo step. Returns how many moved. */
  distributeSelection(axis: DistributeAxis): number;
  /**
   * Layered auto-layout (ELK) of the selected vertices, or of every visible vertex on unlocked layers when nothing is
   * selected. Groups are laid out as one block and their children move with them. The block keeps its top-left corner.
   * Positions change in one undo step. Edges whose ends moved by different amounts lose their hand-placed waypoints and
   * pin (they re-route; avoid edges through the router as after any move); edges between untouched ends keep both.
   * Resolves to how many cells were positioned (0 for an empty diagram). Only one arrange runs at a time (a second is refused
   * with a `refused` event and resolves to 0), and if the diagram changed or was loaded while the layout ran, nothing is
   * applied: a `refused` event is emitted and it resolves to 0.
   */
  arrange(direction: ArrangeDirection, options?: ArrangeOptions): Promise<number>;

  /** The layers, bottom to top. */
  listLayers(): LayerInfo[];
  /** Adds a layer on top, makes it the active layer and returns its id. */
  addLayer(name?: string): string;
  renameLayer(id: string, name: string): void;
  /** Refuses (and changes nothing) to remove the last layer or a layer that still has cells. */
  removeLayer(id: string): RemoveLayerResult;
  setLayerVisible(id: string, visible: boolean): void;
  /** A locked layer's cells cannot be selected, moved, edited or deleted on the canvas. */
  setLayerLocked(id: string, locked: boolean): void;
  /**
   * Layer that new shapes and edges are created in (not part of the document, so not undoable). It is never a locked or
   * hidden layer while another exists: locking or hiding it moves the role to the first visible, unlocked layer.
   */
  activeLayerId(): string;
  /** False (and no change) when the layer is locked or hidden. */
  setActiveLayer(id: string): boolean;
  /** Moves the selected cells to the layer, keeping their absolute positions. One undo step. Refused for a locked or hidden layer. */
  moveSelectionToLayer(id: string): MoveToLayerResult;

  /** Replaces the selection with the cells that have these ids (unknown ids are ignored). */
  select(ids: string[]): void;

  /**
   * The whole diagram as SVG, independent of the on-screen zoom and theme. Null when the diagram is empty.
   * Exports always use the light palette (black strokes and text, white default fills), also in the dark theme, so a
   * printed or shared file is readable; the canvas keeps its theme. PNG adds a white background; the PDF embeds this SVG.
   */
  /** `skipBadge`: edges whose static speed badge is left out (the animation draws the speed on its dots). */
  exportSvg(margin?: number, opts?: { skipBadge?: (id: string) => boolean; area?: ExportArea }): SvgExport | null;

  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;

  setTool(tool: Tool): void;
  setTheme(theme: Theme): void;
  /** Applies to the selected edges and, unless `selectionOnly`, becomes the style of edges created from now on. */
  setEdgePreset(preset: EdgePreset, options?: { selectionOnly?: boolean }): void;
  /**
   * Merges `patch` into the style of the selected cells of `kind` (a value sets the key, `null` removes it); free strokes are skipped.
   * `label` also replaces their label text. One undo step.
   */
  styleSelection(patch: Record<string, string | number | null>, kind: 'vertex' | 'edge', options?: { label?: string }): void;
  /**
   * Applies a connector type (`null` clears it) to the selected edges; it overwrites their strokeColor/strokeWidth/dashed/dashPattern.
   * Edges already at that type, and (for `null`) edges without one, are skipped, so a hand-styled untyped edge is never touched.
   * Style and attribute change in one undo step; routing keys are untouched. Unless `selectionOnly`, it also becomes the type of edges created from now on.
   */
  setConnectorType(type: ConnectorType | null, options?: { selectionOnly?: boolean; defaultOnly?: boolean }): void;
  /**
   * Shows or hides the link-speed badges on the canvas and in exports (SVG, PNG, PDF). A per-user view preference, not part of the
   * document; on by default. Badges are derived from each connector's `link_speed`, never saved as cells.
   */
  setSpeedBadgesVisible(visible: boolean): void;
  /** Canvas pattern (a per-user view preference, not part of the document). Default `lines`. */
  setCanvasBackground(style: CanvasBackground): void;
  /** Whether moving, resizing and new shapes snap to the 10 px grid. A per-user view preference; default on. */
  setSnapToGrid(on: boolean): void;
  /** Connectors drawn from now on get one default animated flow (see anim/flows DEFAULT_FLOW). A per-user editing default, not part of the document. */
  setDefaultFlowForNewEdges(on: boolean): void;
  /** Line hops (draw.io jumpStyle=arc): applies to the selected edges and to edges created from now on. One undo step. */
  setLineJumps(on: boolean): void;

  /** Un-pins the selected pinned avoid edges (drops their hand-placed waypoints) so they are auto-routed again. One undo step. Returns how many. */
  unpinSelection(): number;
  /** True when the selection contains a pinned avoid edge. */
  hasPinnedSelection(): boolean;

  /**
   * A setting that belongs to the whole diagram (for example `anim_mode`), kept as an attribute of the first layer so it is saved
   * in the `.drawio` file and draw.io ignores it. Null when unset.
   */
  documentAttr(name: string): string | null;
  /** Sets or (null or empty) clears a diagram-wide attribute. An undoable edit, so the document counts as changed. */
  setDocumentAttr(name: string, value: string | null): void;
  /** The visible area in model coordinates; null without a canvas. */
  viewport(): Viewport | null;
  /** Scrolls so a model point is at the centre of the view (as far as the content allows). */
  panTo(centre: Point): void;
  /**
   * Adds a free-standing edge (no terminals) through the points, in the active layer, and selects it. A line and an arrow take
   * the first and last point; a pen stroke keeps the ones between as waypoints. Null (nothing created) under the same rules as addShape.
   */
  addFreeEdge(kind: DrawKind, points: Point[]): string | null;
  /**
   * The selected cells (with what is inside selected groups, and the connectors between kept shapes) as a stand-alone piece
   * of diagram at the origin, for saving as a stencil. Null when nothing usable is selected.
   */
  exportSelectionFragment(): Fragment | null;
  /**
   * Adds a piece made by `exportSelectionFragment` to the active layer, top-left at `at` (or near the visible centre), with
   * new ids, and selects it. One undo step. Returns the new ids; null (nothing added) under the same rules as addShape.
   * Throws when the piece is not a well-formed diagram.
   */
  insertFragment(fragmentXml: string, size: { w: number; h: number }, at?: Point): string[] | null;
  /** A standalone SVG preview of a piece of diagram, drawn without touching the open diagram. Null when it draws nothing. */
  renderFragmentSvg(fragmentXml: string): SvgExport | null;
  /** The cells of a model, read in a scratch engine so this diagram, its selection and its history stay untouched. */
  cellsOfModel(modelXml: string): CellInfo[];
  /** Selects every cell of the active layer. */
  selectAll(): void;
  /** Copies the selection in place, offset a little down and right, and selects the copies. Null (nothing added) as for insertFragment. */
  duplicateSelection(): string[] | null;
  zoomIn(): void;
  zoomOut(): void;
  zoomReset(): void;
  zoomFit(): void;
  /**
   * Tells the engine which part of the (full-bleed) canvas is free of floating UI, as pixel insets from each canvas edge.
   * Fit and the insert-at-centre point aim at that area; pointer input is unaffected. Optional: a canvas with no chrome never calls it.
   */
  setViewInsets?(insets: { top: number; left: number; right: number; bottom: number }): void;

  subscribe(listener: (event: EngineEvent) => void): () => void;
  destroy(): void;
}
