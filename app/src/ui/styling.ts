import type { ConnectorType, ShapeKind } from '../engine/DiagramEngine';
import { CONNECTOR_STYLES, SHAPE_STYLES } from '../engine/presets';

/** Style changes for `engine.styleSelection`: a value sets the key, `null` removes it. */
export type StylePatch = Record<string, string | number | null>;

/** Accent swatches for shapes. Content colors, never themed. */
export const NODE_COLORS = ['#22d3ee', '#38bdf8', '#818cf8', '#a78bfa', '#f472b6', '#fb7185', '#fbbf24', '#34d399', '#94a3b8'];

/** How far a shape's fill is mixed toward white: 0.85 leaves a 15% wash of the chosen color. */
export const FILL_TINT = 0.85;

/** "#rrggbb" mixed toward white by `amount` (0 = the color, 1 = white). */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const to = (c: number) => mix(c).toString(16).padStart(2, '0');
  return `#${to((n >> 16) & 255)}${to((n >> 8) & 255)}${to(n & 255)}`;
}

const IMAGE_PREFIX = 'data:image/svg+xml,';
const TILE_RECT = /(<rect width="48" height="48" rx="11" fill=")#[0-9a-f]{6}(")/i;

/** An embedded icon image with its color tile swapped for `hex`; null when it is not one of the built-in tiles (pack art, imports). */
export function recolorIconImage(image: string | undefined, hex: string): string | null {
  if (!image?.startsWith(IMAGE_PREFIX)) return null;
  try {
    const svg = atob(image.slice(IMAGE_PREFIX.length));
    if (!TILE_RECT.test(svg)) return null;
    return IMAGE_PREFIX + btoa(svg.replace(TILE_RECT, `$1${hex}$2`));
  } catch {
    return null;
  }
}

/**
 * A shape color: a light tinted fill with the full color as its outline. An authored font color is dropped so the ink follows the new fill.
 * Icon nodes (`shape=image`) ignore fill and stroke: a built-in icon gets its tile recolored, other artwork gets the image background and border.
 */
export function nodeColorPatch(hex: string, style?: Record<string, string>): StylePatch {
  const patch: StylePatch = { fillColor: tint(hex, FILL_TINT), strokeColor: hex, fontColor: null };
  if (style?.shape === 'image') {
    const image = recolorIconImage(style.image, hex);
    if (image) {
      patch.image = image;
      patch.imageBorder = hex; // read back by nodeColorOf, so the swatch shows the chosen color
    } else {
      patch.imageBackground = tint(hex, FILL_TINT);
      patch.imageBorder = hex;
    }
  }
  return patch;
}

/** The outline color a node shows, for the color field. */
export function nodeColorOf(style: Record<string, string> | undefined): string | undefined {
  return style?.shape === 'image' ? style.imageBorder : style?.strokeColor;
}

/** Keys a shape kind owns; cleared before another kind is applied. */
const SHAPE_KEYS = ['shape', 'perimeter', 'rounded', 'size', 'backgroundOutline', 'darkOpacity', 'boundedLbl', 'direction', 'arcSize', 'aspect', 'fixedSize'];

export function shapePatch(kind: ShapeKind): StylePatch {
  const patch: StylePatch = {};
  for (const key of SHAPE_KEYS) patch[key] = null;
  for (const [key, value] of Object.entries(SHAPE_STYLES[kind])) {
    if (key === 'whiteSpace' || key === 'html') continue; // present on every shape; never worth rewriting
    patch[key] = value;
  }
  return patch;
}

/** Shapes the panel offers (note and text are tools, not looks). */
export const SHAPE_CHOICES: { value: ShapeKind; label: string }[] = [
  { value: 'rectangle', label: 'Rectangle' },
  { value: 'rounded', label: 'Rounded' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'hexagon', label: 'Hexagon' },
  { value: 'cylinder', label: 'Cylinder' },
];

/** Which shape kind a style describes, for showing the current choice; 'other' is a shape the panel does not offer (note, swimlane, image...). */
export function shapeOf(style: Record<string, string> | undefined): ShapeKind | 'other' {
  const shape = style?.shape;
  if (shape === undefined) return style?.rounded === '1' ? 'rounded' : 'rectangle';
  if (shape === 'ellipse' || shape === 'triangle' || shape === 'hexagon' || shape === 'cylinder') return shape;
  return shape === 'rhombus' ? 'diamond' : 'other';
}

export type Branch = 'none' | 'success' | 'error';
export const BRANCHES = { success: '#34d399', error: '#fb7185' } as const;
export const BRANCH_CHOICES: { value: Branch; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'success', label: 'Success' },
  { value: 'error', label: 'Error' },
];

/** Success and error tint the stroke; none puts the connector type's own stroke back (or clears it when untyped). */
export function branchPatch(branch: Branch, type: ConnectorType | null): StylePatch {
  if (branch !== 'none') return { strokeColor: BRANCHES[branch] };
  return { strokeColor: type ? CONNECTOR_STYLES[type].strokeColor : null };
}

/** The branch a connector's stroke shows; null when it has a custom color (a protocol chip, a hand-picked one), so "None" can still be clicked to clear it. */
export function branchOf(style: Record<string, string> | undefined, type: ConnectorType | null): Branch | null {
  const c = style?.strokeColor?.toLowerCase();
  if (c === BRANCHES.success) return 'success';
  if (c === BRANCHES.error) return 'error';
  if (c === undefined || (type && c === CONNECTOR_STYLES[type].strokeColor)) return 'none';
  return null;
}

/** Protocol chips: one click writes the label and a matching stroke color. */
export const PROTOCOLS: { label: string; color: string }[] = [
  { label: 'HTTPS', color: '#818cf8' },
  { label: 'HTTP', color: '#38bdf8' },
  { label: 'gRPC', color: '#a78bfa' },
  { label: 'SQL', color: '#fbbf24' },
  { label: 'Event', color: '#f472b6' },
  { label: 'Success', color: BRANCHES.success },
  { label: 'Error', color: BRANCHES.error },
];

export const ROUTING_CHOICES = [
  { value: 'avoid', label: 'Smooth' },
  { value: 'orthogonal', label: 'Step' },
  { value: 'straight', label: 'Straight' },
  { value: 'curved', label: 'Curved' },
] as const;

/** Which routing preset an edge style is in, for showing the current choice. */
export function routingOf(style: Record<string, string> | undefined): (typeof ROUTING_CHOICES)[number]['value'] {
  if (style?.libavoid === '1') return 'avoid';
  if (style?.curved === '1') return 'curved';
  if (style?.edgeStyle === 'orthogonalEdgeStyle') return 'orthogonal';
  return 'straight';
}
