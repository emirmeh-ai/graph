/**
 * The editor talks to the canvas only through this interface. The maxGraph implementation lives in
 * MaxGraphEngine.ts; nothing outside src/engine imports maxGraph, so an engine swap stays local.
 */

export type ShapeKind = 'rectangle' | 'rounded' | 'ellipse' | 'diamond';
export type EdgePreset = 'orthogonal' | 'straight' | 'curved' | 'avoid';
/** Cable medium, kept apart from the routing preset: it sets the line look and the `connector_type` attribute. */
export type ConnectorType = 'fibre' | 'copper' | 'wan';
export type Tool = 'select' | 'connect';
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
}

export interface AttributeChange {
  id: string;
  /** Attribute name -> new value; `null` (or empty string) removes the attribute. */
  attrs: Record<string, string | null>;
}

export interface SvgExport {
  /** Standalone SVG with plain-text labels (no foreignObject), light palette, transparent background. */
  svg: string;
  /** Size in CSS px at 100% zoom, including the margin. */
  width: number;
  height: number;
}

export type EngineEvent =
  | { type: 'load' }
  | { type: 'change' }
  | { type: 'selection'; ids: string[] }
  | { type: 'history'; canUndo: boolean; canRedo: boolean };

export interface DiagramEngine {
  /** Replaces the whole diagram with a draw.io `<mxGraphModel>`. Clears undo history; does not emit `change`. */
  load(modelXml: string): void;
  /** The current diagram as a draw.io `<mxGraphModel>`. */
  serialize(): string;

  /** Adds a shape (at `at`, or near the visible centre) and selects it. Returns its id. */
  addShape(kind: ShapeKind, at?: Point): string;
  /** Deletes the selected cells and the edges attached to them. Returns how many cells were selected. */
  deleteSelection(): number;
  selectionIds(): string[];
  /** Every vertex and edge, in document order. */
  getCells(): CellInfo[];
  /** Sets or removes custom attributes. All changes are one undo step and report one `change`. */
  updateAttributes(changes: AttributeChange[]): void;
  /** Sets a cell's label text (one undo step); attributes are kept. */
  setLabel(id: string, label: string): void;
  /** Replaces the selection with the cells that have these ids (unknown ids are ignored). */
  select(ids: string[]): void;

  /** The whole diagram as SVG, independent of the on-screen zoom and theme. Null when the diagram is empty. */
  exportSvg(margin?: number): SvgExport | null;

  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;

  setTool(tool: Tool): void;
  setTheme(theme: Theme): void;
  /** Applies to the selected edges and becomes the style of edges created from now on. */
  setEdgePreset(preset: EdgePreset): void;
  /**
   * Applies a connector type (`null` clears it) to the selected edges; it overwrites their strokeColor/strokeWidth/dashed/dashPattern.
   * Edges already at that type, and (for `null`) edges without one, are skipped, so a hand-styled untyped edge is never touched.
   * Style and attribute change in one undo step; routing keys are untouched. Unless `selectionOnly`, it also becomes the type of edges created from now on.
   */
  setConnectorType(type: ConnectorType | null, options?: { selectionOnly?: boolean }): void;
  /** Line hops (draw.io jumpStyle=arc): applies to the selected edges and to edges created from now on. One undo step. */
  setLineJumps(on: boolean): void;

  /** Un-pins the selected pinned avoid edges (drops their hand-placed waypoints) so they are auto-routed again. One undo step. Returns how many. */
  unpinSelection(): number;
  /** True when the selection contains a pinned avoid edge. */
  hasPinnedSelection(): boolean;

  zoomIn(): void;
  zoomOut(): void;
  zoomReset(): void;
  zoomFit(): void;

  subscribe(listener: (event: EngineEvent) => void): () => void;
  destroy(): void;
}
