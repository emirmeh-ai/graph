/**
 * Spike-quality draw.io exporter for a maxGraph GraphDataModel.
 * maxGraph's own ModelXmlSerializer.export() writes maxGraph's format, not mxGraphModel, so we write our own.
 */
import type { Cell, GraphDataModel } from '@maxgraph/core';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // A raw line break or tab in an attribute is normalised to a space by every XML parser; draw.io writes references.
  .replace(/\r/g, '&#xd;')
  .replace(/\n/g, '&#xa;')
  .replace(/\t/g, '&#x9;');

const num = (n: number | undefined) => (n === undefined ? undefined : String(Math.round(n * 1000) / 1000));

function styleString(style: Record<string, unknown> | undefined): string {
  if (!style) return '';
  const parts: string[] = [];
  const base = (style as any).baseStyleNames as string[] | undefined;
  if (base) parts.push(...base);
  for (const [k, v] of Object.entries(style)) {
    if (k === 'baseStyleNames' || v === undefined || v === null) continue;
    parts.push(`${k}=${typeof v === 'boolean' ? (v ? 1 : 0) : v}`);
  }
  return parts.length ? parts.join(';') + ';' : '';
}

function geometryXml(cell: Cell): string {
  const g: any = cell.geometry;
  if (!g) return '';
  const attrs: string[] = [];
  if (!cell.isEdge()) {
    for (const [k, v] of [['x', g.x], ['y', g.y], ['width', g.width], ['height', g.height]] as const) {
      const s = num(v);
      if (s !== undefined) attrs.push(`${k}="${s}"`);
    }
  }
  if (g.relative) attrs.push('relative="1"');
  attrs.push('as="geometry"');
  let inner = '';
  if (g.points?.length) {
    inner += `<Array as="points">${g.points.map((p: any) => `<mxPoint x="${num(p.x)}" y="${num(p.y)}"/>`).join('')}</Array>`;
  }
  if (g.offset) inner += `<mxPoint x="${num(g.offset.x)}" y="${num(g.offset.y)}" as="offset"/>`;
  if (g.sourcePoint) inner += `<mxPoint x="${num(g.sourcePoint.x)}" y="${num(g.sourcePoint.y)}" as="sourcePoint"/>`;
  if (g.targetPoint) inner += `<mxPoint x="${num(g.targetPoint.x)}" y="${num(g.targetPoint.y)}" as="targetPoint"/>`;
  return inner ? `<mxGeometry ${attrs.join(' ')}>${inner}</mxGeometry>` : `<mxGeometry ${attrs.join(' ')}/>`;
}

function cellXml(cell: Cell): string {
  const id = cell.id as string;
  const value: any = cell.value;
  const isObj = value && typeof value === 'object' && value.nodeType === 1;
  const flags =
    (cell.isVertex() ? ' vertex="1"' : '') +
    (cell.isEdge() ? ' edge="1"' : '') +
    (cell.parent ? ` parent="${cell.parent.id}"` : '') +
    (cell.source ? ` source="${cell.source.id}"` : '') +
    (cell.target ? ` target="${cell.target.id}"` : '') +
    (!cell.visible ? ' visible="0"' : '') +
    (cell.collapsed ? ' collapsed="1"' : '') +
    (!cell.connectable ? ' connectable="0"' : '');
  const style = styleString(cell.style as any);
  const styleAttr = style ? ` style="${esc(style)}"` : '';
  const geo = geometryXml(cell);
  const body = geo ? `>${geo}</mxCell>` : '/>';
  if (isObj) {
    const attrs = Array.from(value.attributes as ArrayLike<Attr>)
      .filter((a) => a.name !== 'id')
      .map((a) => ` ${a.name}="${esc(a.value)}"`)
      .join('');
    return `<object id="${id}"${attrs}><mxCell${styleAttr}${flags}${body.startsWith('/>') ? '/>' : body}</object>`;
  }
  const valueAttr = value === null || value === undefined || value === '' ? '' : ` value="${esc(String(value))}"`;
  return `<mxCell id="${id}"${valueAttr}${styleAttr}${flags}${body}`;
}

export function exportDrawioModel(model: GraphDataModel): string {
  const out: string[] = [];
  const walk = (cell: Cell) => {
    if (cell !== model.getRoot()) out.push(cellXml(cell));
    for (const child of cell.getChildren()) walk(child);
  };
  const root = model.getRoot()!;
  for (const layer of root.getChildren()) {
    out.push(cellXml(layer));
    for (const child of layer.getChildren()) walk(child);
  }
  return `<mxGraphModel><root><mxCell id="${root.id}"/>${out.join('')}</root></mxGraphModel>`;
}
