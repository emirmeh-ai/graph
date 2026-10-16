/** IR plus a layout to a draw.io `<mxGraphModel>`. Pure text in, text out: no engine, no DOM. */
import type { CompoundResult } from '../engine/arrange';
import { CONNECTOR_STYLES, EDGE_PRESETS, SHAPE_SIZES, SHAPE_STYLES } from '../engine/presets';
import { validateGraph, type IrGraph } from './ir';

type StyleMap = Record<string, string | number>;

/** Labels are plain text (`html=0`), so importer input is never interpreted as markup. */
const NODE_BASE: StyleMap = { whiteSpace: 'wrap', html: 0 };
/** A visible frame with the label at the top left; children carry geometry relative to it. */
const GROUP_STYLE: StyleMap = {
  container: 1,
  collapsible: 0,
  whiteSpace: 'wrap',
  html: 0,
  dashed: 1,
  fillColor: 'none',
  verticalAlign: 'top',
  align: 'left',
  spacingLeft: 8,
  spacingTop: 4,
};

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Line breaks and tabs would be normalised to a space inside an attribute; keep them.
    .replace(/\r?\n/g, '&#10;')
    .replace(/\t/g, '&#9;')
    // Characters XML 1.0 cannot carry at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');

const styleString = (m: StyleMap) =>
  Object.entries(m)
    .map(([k, v]) => `${k}=${v}`)
    .join(';') + ';';

/** A style value must not carry `;` or `=` that would start a new key. */
const safeStyleValue = (v: string | number) => String(v).replace(/[;\r\n]/g, '');
function mergeStyle(...parts: (StyleMap | undefined)[]): StyleMap {
  const out: StyleMap = {};
  for (const p of parts) for (const [k, v] of Object.entries(p ?? {})) out[k] = typeof v === 'number' ? v : safeStyleValue(v);
  return out;
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/** Attribute names must be valid XML names and must not clash with the ones we write. */
function attrString(attrs: Record<string, string> | undefined): string {
  let out = '';
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (!/^[A-Za-z_][\w.-]*$/.test(k) || k === 'label' || k === 'id') continue;
    out += ` ${k}="${esc(v)}"`;
  }
  return out;
}

function wrap(id: string, label: string, attrs: Record<string, string> | undefined, cell: string): string {
  const extra = attrString(attrs);
  if (!extra) return cell.replace('<mxCell ', `<mxCell id="${esc(id)}" value="${esc(label)}" `);
  return `<object label="${esc(label)}" id="${esc(id)}"${extra}>${cell}</object>`;
}

/**
 * Builds the model. `layout` positions are relative to the parent group (see `elkLayoutCompound`); a node missing
 * from the layout goes to 0,0 rather than failing, so a partial layout still yields a loadable file.
 * Ids are the IR's own, in IR order (groups, nodes, edges), so the same input always gives the same text.
 */
export function toModel(ir: IrGraph, layout: CompoundResult): string {
  validateGraph(ir);
  const parts: string[] = [];
  const parentOf = (g: string | undefined) => (g === undefined ? '1' : esc(g));
  // A parent must be written before its children.
  const depth = new Map<string, number>();
  const groupById = new Map(ir.groups.map((g) => [g.id, g]));
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    const g = groupById.get(id)!;
    const d = g.group === undefined ? 0 : depthOf(g.group) + 1;
    depth.set(id, d);
    return d;
  };
  const groups = [...ir.groups].sort((a, b) => depthOf(a.id) - depthOf(b.id));

  for (const g of groups) {
    const box = layout.groups.get(g.id) ?? { x: 0, y: 0, w: 200, h: 120 };
    const cell = `<mxCell style="${esc(styleString(GROUP_STYLE))}" vertex="1" parent="${parentOf(g.group)}"><mxGeometry x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}" as="geometry"/></mxCell>`;
    parts.push(wrap(g.id, g.label, g.attrs, cell));
  }
  for (const n of ir.nodes) {
    const kind = n.shape ?? 'rounded';
    const size = SHAPE_SIZES[kind];
    const { html: _html, ...shapeStyle } = SHAPE_STYLES[kind]; // eslint-disable-line @typescript-eslint/no-unused-vars
    const style = mergeStyle(shapeStyle, NODE_BASE, n.style);
    const pos = layout.nodes.get(n.id) ?? { x: 0, y: 0 };
    const cell = `<mxCell style="${esc(styleString(style))}" vertex="1" parent="${parentOf(n.group)}"><mxGeometry x="${num(pos.x)}" y="${num(pos.y)}" width="${num(n.width ?? size.width)}" height="${num(n.height ?? size.height)}" as="geometry"/></mxCell>`;
    parts.push(wrap(n.id, n.label, n.attrs, cell));
  }
  for (const e of ir.edges) {
    const attrs = e.connectorType ? { ...e.attrs, connector_type: e.connectorType } : e.attrs;
    const style = mergeStyle(EDGE_PRESETS.avoid, { html: 0 }, e.connectorType ? CONNECTOR_STYLES[e.connectorType] : undefined, e.style);
    const cell = `<mxCell style="${esc(styleString(style))}" edge="1" parent="1" source="${esc(e.from)}" target="${esc(e.to)}"><mxGeometry relative="1" as="geometry"/></mxCell>`;
    parts.push(wrap(e.id, e.label ?? '', attrs, cell));
  }
  // Diagram-wide settings (scenes, flow mode) live as attributes of the layer cell, like the editor writes them.
  const layer = ir.docAttrs && Object.keys(ir.docAttrs).length ? `<object label="" id="1"${attrString(ir.docAttrs)}><mxCell parent="0"/></object>` : '<mxCell id="1" parent="0"/>';
  return `<mxGraphModel><root><mxCell id="0"/>${layer}${parts.join('')}</root></mxGraphModel>`;
}
