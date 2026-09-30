/** Structural copy of the editor's `ModelGeometry`, so this package does not depend on the app. */
export interface ModelGeometry {
  vertices: { id: string; x: number; y: number; w: number; h: number; parents: string[]; rotation: number; hidden: boolean }[];
  edges: { id: string; source?: string; target?: string; parents: string[]; points: { x: number; y: number }[]; hidden: boolean }[];
}

/** Turns SVG text into PNG bytes at the given pixel size. Injected (the browser has a canvas, tests do not). */
export type Rasterise = (svg: string, width: number, height: number) => Promise<Uint8Array>;

export interface VsdxExportInput {
  name: string;
  /** The draw.io file text (all pages; compressed pages are fine). */
  drawio: string;
  /** Absolute geometry of the page the editor shows; used for that page only. */
  geometry?: ModelGeometry;
  /** Index of the page `geometry` belongs to (default 0). */
  activePage?: number;
  /** Needed to embed SVG images (icons); without it they become plain rectangles and a warning is reported. */
  rasterise?: Rasterise;
  /** Write draw.io layers as Visio layers (default true). When false, layers are flattened and hidden ones dropped. */
  layers?: boolean;
  /** Creation time written to the document properties (default now); fixed in tests for reproducible output. */
  now?: Date;
}

export interface VsdxExportResult {
  bytes: Uint8Array;
  /** One line per kind of fallback, with counts, e.g. "3 shapes drawn as rectangles (stencil shapes)". */
  warnings: string[];
  stats: { pages: number; shapes: number; connectors: number; images: number };
}
