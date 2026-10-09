import type { ConnectorType, DrawKind, EdgePreset, ShapeKind } from './DiagramEngine';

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
  triangle: { shape: 'triangle', perimeter: 'trianglePerimeter', whiteSpace: 'wrap', html: 1 },
  hexagon: { shape: 'hexagon', perimeter: 'hexagonPerimeter', whiteSpace: 'wrap', html: 1 },
  // maxGraph draws `cylinder`; draw.io's `cylinder3` stencil is not in maxGraph core, so the plain shape is the portable choice.
  cylinder: { shape: 'cylinder', whiteSpace: 'wrap', boundedLbl: 1, html: 1 },
  // `note` is a draw.io stencil: draw.io shows the folded corner, maxGraph draws a plain rectangle.
  note: { shape: 'note', size: 14, whiteSpace: 'wrap', backgroundOutline: 1, darkOpacity: 0.05, fillColor: '#fff2cc', strokeColor: '#d6b656', html: 1 },
  text: { strokeColor: 'none', fillColor: 'none', align: 'center', verticalAlign: 'middle', whiteSpace: 'wrap', html: 1 },
};

export const SHAPE_SIZES: Record<ShapeKind, { width: number; height: number }> = {
  rectangle: { width: 120, height: 60 },
  rounded: { width: 120, height: 60 },
  ellipse: { width: 120, height: 80 },
  diamond: { width: 100, height: 100 },
  triangle: { width: 100, height: 90 },
  hexagon: { width: 120, height: 80 },
  cylinder: { width: 80, height: 100 },
  note: { width: 120, height: 80 },
  text: { width: 100, height: 30 },
};

/** Style key marking a stroke made with the line, arrow or pen tool (draw.io ignores unknown keys). */
export const FREE_STYLE_KEY = 'free';

/**
 * Free-standing strokes: no terminals, so nothing routes them. Plain draw.io styles plus the marker, so draw.io draws the same and
 * the app can tell a drawn stroke from an imported edge that happens to be unattached (those are still listed as cables).
 */
export const FREE_EDGE_STYLES: Record<DrawKind, StyleMap> = {
  line: { html: 1, rounded: 0, startArrow: 'none', endArrow: 'none', [FREE_STYLE_KEY]: 1 },
  arrow: { html: 1, rounded: 0, startArrow: 'none', endArrow: 'classic', [FREE_STYLE_KEY]: 1 },
  pen: { html: 1, rounded: 1, startArrow: 'none', endArrow: 'none', [FREE_STYLE_KEY]: 1 },
};

/** Style key marking an edge as routed by libavoid. */
export const AVOID_STYLE_KEY = 'libavoid';

/** Style key marking an avoid edge whose waypoints the user set by hand; the router leaves it alone. */
export const PIN_STYLE_KEY = 'libavoid_pinned';

const EDGE_BASE: StyleMap = { html: 1, jettySize: 'auto', orthogonalLoop: 1 };

export const EDGE_PRESETS: Record<EdgePreset, StyleMap> = {
  orthogonal: { ...EDGE_BASE, edgeStyle: 'orthogonalEdgeStyle', rounded: 0 },
  straight: { ...EDGE_BASE, rounded: 0 },
  // curved only bends a routed path, so it needs an edgeStyle (draw.io's own curved connector does the same).
  curved: { ...EDGE_BASE, edgeStyle: 'orthogonalEdgeStyle', curved: 1 },
  // No edgeStyle: maxGraph just draws a polyline through geometry.points, which libavoid writes.
  // `libavoid` is a marker key (draw.io ignores unknown keys) so avoid edges are recognisable after a reload.
  avoid: { ...EDGE_BASE, rounded: 0, [AVOID_STYLE_KEY]: 1 },
};

/** Keys owned by a preset; cleared from an edge before another preset is applied. */
export const EDGE_PRESET_KEYS = ['edgeStyle', 'rounded', 'curved', 'elbow', 'orthogonalLoop', 'jettySize', AVOID_STYLE_KEY, PIN_STYLE_KEY] as const;

/** Cell attribute holding the connector type, so the cable schedule can read it. */
export const CONNECTOR_ATTR = 'connector_type';

/**
 * Connector types are a separate axis from the routing presets: they only touch stroke look, never the
 * routing keys above. Copper is solid dark green, so it is distinct from an untyped edge (theme default colour, width 1).
 */
export const CONNECTOR_STYLES: Record<ConnectorType, StyleMap> = {
  fibre: { strokeColor: '#d97706', strokeWidth: 2, dashed: 1, dashPattern: '8 4' },
  copper: { strokeColor: '#2e7d32', strokeWidth: 2 },
  wan: { strokeColor: '#2563eb', strokeWidth: 3, dashed: 1, dashPattern: '2 4' },
};

/** Keys owned by a connector type; cleared from an edge before another type is applied. */
export const CONNECTOR_STYLE_KEYS = ['strokeColor', 'strokeWidth', 'dashed', 'dashPattern'] as const;
