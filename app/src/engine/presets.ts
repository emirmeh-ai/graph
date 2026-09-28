import type { EdgePreset, ShapeKind } from './DiagramEngine';

/**
 * Presets are written into each cell's own style (not only a stylesheet default) so the saved
 * .drawio renders the same in draw.io. Swapping the router later means changing these, not the model.
 */
/** draw.io writes flags as 1/0, and so do we, so styles look the same after an import. */
type StyleMap = Record<string, string | number>;

export const SHAPE_STYLES: Record<ShapeKind, StyleMap> = {
  rectangle: { whiteSpace: 'wrap', html: 1 },
  rounded: { rounded: 1, whiteSpace: 'wrap', html: 1 },
  ellipse: { shape: 'ellipse', perimeter: 'ellipsePerimeter', whiteSpace: 'wrap', html: 1 },
  diamond: { shape: 'rhombus', perimeter: 'rhombusPerimeter', whiteSpace: 'wrap', html: 1 },
};

export const SHAPE_SIZES: Record<ShapeKind, { width: number; height: number }> = {
  rectangle: { width: 120, height: 60 },
  rounded: { width: 120, height: 60 },
  ellipse: { width: 120, height: 80 },
  diamond: { width: 100, height: 100 },
};

const EDGE_BASE: StyleMap = { html: 1, jettySize: 'auto', orthogonalLoop: 1 };

export const EDGE_PRESETS: Record<EdgePreset, StyleMap> = {
  orthogonal: { ...EDGE_BASE, edgeStyle: 'orthogonalEdgeStyle', rounded: 0 },
  straight: { ...EDGE_BASE, rounded: 0 },
  curved: { ...EDGE_BASE, curved: 1 },
};

/** Keys owned by a preset; cleared from an edge before another preset is applied. */
export const EDGE_PRESET_KEYS = ['edgeStyle', 'rounded', 'curved', 'elbow', 'orthogonalLoop', 'jettySize'] as const;
