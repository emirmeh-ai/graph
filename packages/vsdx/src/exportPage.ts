/** Writes one Visio page (`visio/pages/pageN.xml`) from a `PageModel`. Coordinates: inches, origin bottom-left, Y up. */
import { cell, escapeXml, inch, NS_MAIN, NS_REL, XML_HEAD } from './exportXml';
import type { EdgeModel, PageModel, Pt, Style, VertexModel } from './exportModel';

export type FallbackKind =
  | 'stencil'
  | 'shape'
  | 'gradient'
  | 'shadow'
  | 'opacity'
  | 'curved'
  | 'richText'
  | 'font'
  | 'arrow'
  | 'colour'
  | 'image'
  | 'hidden'
  | 'layers'
  | 'noEnds';

export interface PageContext {
  /** Counts one use of a fallback; reported once per kind after the export. */
  fallback(kind: FallbackKind): void;
  /** The image embedded for a vertex (relationship id and codec); absent means it could not be embedded. */
  image(vertexId: string): { rel: string; jpeg: boolean } | undefined;
  counts: { shapes: number; connectors: number };
}

const MARGIN_PX = 20;
const NS = `xmlns="${NS_MAIN}" xmlns:r="${NS_REL}" xml:space="preserve"`;

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb`/`#rrggbb` to `#RRGGBB`; `none` to null; anything else (named colours, `default`, `light-dark(...)`) to undefined. */
export function colour(v: string | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  if (t.toLowerCase() === 'none') return null;
  if (!HEX.test(t)) return undefined;
  const h = t.slice(1);
  return `#${(h.length === 3 ? h.replace(/./g, '$&$&') : h).toUpperCase()}`;
}

export type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'diamond' | 'text' | 'group' | 'image';

/** Which Visio geometry a draw.io style becomes; `fallback` names why it is only an approximation. */
export function shapeKind(style: Style, hasChildren: boolean): { kind: ShapeKind; fallback?: FallbackKind } {
  const shape = style.map.get('shape');
  const has = (n: string) => style.names.includes(n);
  if (has('text') || shape === 'text') return { kind: 'text' };
  if (has('group') || shape === 'group') return { kind: 'group' };
  if (shape === 'image' || has('image')) return { kind: 'image' };
  if (has('ellipse') || shape === 'ellipse') return { kind: 'ellipse' };
  if (has('rhombus') || shape === 'rhombus') return { kind: 'diamond' };
  const rounded = style.map.get('rounded') === '1' || has('rounded');
  if (shape && shape !== 'rectangle') return { kind: rounded ? 'rounded' : 'rect', fallback: shape.startsWith('mxgraph.') ? 'stencil' : 'shape' };
  if (has('swimlane') && !hasChildren) return { kind: 'rect', fallback: 'shape' };
  return { kind: rounded ? 'rounded' : 'rect' };
}

const numOf = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

/** Line and fill cells shared by shapes and connectors. */
function lineCells(style: Style, ctx: PageContext, defaults: { stroke: string | null; fill?: string | null }): string {
  const out: string[] = [];
  const strokeRaw = style.map.get('strokeColor');
  let stroke = colour(strokeRaw);
  if (stroke === undefined) {
    if (strokeRaw && strokeRaw !== 'default') ctx.fallback('colour');
    stroke = defaults.stroke;
  }
  if (stroke) {
    out.push(cell('LinePattern', style.map.get('dashed') === '1' ? 2 : 1), cell('LineColor', stroke), cell('LineWeight', inch(numOf(style.map.get('strokeWidth'), 1))));
    const so = style.map.get('strokeOpacity');
    if (so !== undefined) out.push(cell('LineColorTrans', 1 - numOf(so, 100) / 100));
  } else out.push(cell('LinePattern', 0));
  if (defaults.fill !== undefined) {
    const fillRaw = style.map.get('fillColor');
    let fill = colour(fillRaw);
    if (fill === undefined) {
      if (fillRaw && fillRaw !== 'default') ctx.fallback('colour');
      fill = defaults.fill;
    }
    if (fill) {
      out.push(cell('FillPattern', 1), cell('FillForegnd', fill), cell('FillBkgnd', fill));
      const fo = style.map.get('fillOpacity');
      if (fo !== undefined) out.push(cell('FillForegndTrans', 1 - numOf(fo, 100) / 100));
    } else out.push(cell('FillPattern', 0));
  }
  if (style.map.get('gradientColor') && colour(style.map.get('gradientColor'))) ctx.fallback('gradient');
  if (style.map.get('shadow') === '1') ctx.fallback('shadow');
  const opacity = style.map.get('opacity');
  if (opacity !== undefined && numOf(opacity, 100) < 100) ctx.fallback('opacity');
  return out.join('');
}

/** Font, alignment and text block cells. Sizes in inches. `box` is the shape's size, for placing the text block. */
function textParts(text: string, style: Style, w: number, h: number, ctx: PageContext): { cells: string; sections: string; xml: string } {
  if (!text) return { cells: '', sections: '', xml: '' };
  if (style.map.get('fontFamily') && !/^(helvetica|arial)$/i.test(style.map.get('fontFamily')!)) ctx.fallback('font');
  const sizePx = numOf(style.map.get('fontSize'), 12);
  const fs = numOf(style.map.get('fontStyle'), 0);
  const fontRaw = style.map.get('fontColor');
  const fontColour = colour(fontRaw) ?? '#000000';
  if (fontRaw && colour(fontRaw) === undefined && fontRaw !== 'default') ctx.fallback('colour');
  const align = style.map.get('align');
  const valign = style.map.get('verticalAlign');
  const lines = text.split('\n').length;
  // Text block: the shape's own box, or a strip above/below it when the label sits outside (icons).
  const lp = style.map.get('verticalLabelPosition');
  const txtH = Math.max(inch(sizePx * 1.4 * lines), 0.1);
  let pinY = h / 2;
  let blockH = h;
  if (lp === 'bottom') {
    blockH = txtH;
    pinY = -txtH / 2;
  } else if (lp === 'top') {
    blockH = txtH;
    pinY = h + txtH / 2;
  }
  const cells = [
    cell('TxtPinX', w / 2),
    cell('TxtPinY', pinY),
    cell('TxtLocPinX', w / 2),
    cell('TxtLocPinY', blockH / 2),
    cell('TxtWidth', w),
    cell('TxtHeight', blockH),
    cell('TxtAngle', 0),
    cell('VerticalAlign', valign === 'top' ? 0 : valign === 'bottom' ? 2 : 1),
  ].join('');
  const sections =
    `<Section N="Character"><Row IX="0">${cell('Size', inch(sizePx))}${cell('Color', fontColour)}${cell('Style', fs & 7)}</Row></Section>` +
    `<Section N="Paragraph"><Row IX="0">${cell('HorzAlign', align === 'left' ? 0 : align === 'right' ? 2 : 1)}</Row></Section>`;
  return { cells, sections, xml: `<Text><cp IX="0"/><pp IX="0"/>${escapeXml(text)}</Text>` };
}

/** Shape Data: a hidden `drawio_id` and `drawio_style` (kept so an import can restore them) then the custom attributes. */
function dataSection(id: string, rawStyle: string, attrs: [string, string][]): string {
  const rows: string[] = [];
  const used = new Set<string>();
  const add = (name: string, value: string, hidden = false) => {
    let key = name.replace(/[^A-Za-z0-9_]/g, '_');
    if (!/^[A-Za-z_]/.test(key)) key = `_${key}`;
    let unique = key;
    for (let i = 2; used.has(unique); i++) unique = `${key}_${i}`;
    used.add(unique);
    rows.push(
      `<Row N="${escapeXml(unique)}">${cell('Label', name)}${cell('Prompt', '')}${cell('Type', 0)}${cell('Format', '')}${cell('Value', value, 'STR')}${hidden ? cell('Invisible', 1) : ''}</Row>`,
    );
  };
  add('drawio_id', id, true);
  if (rawStyle) add('drawio_style', rawStyle, true);
  for (const [k, v] of attrs) add(k, v);
  return `<Section N="Property">${rows.join('')}</Section>`;
}

const layerCell = (i: number, keepLayers: boolean) => (keepLayers ? cell('LayerMember', String(i)) : '');

class PageWriter {
  private nextId = 1;
  private readonly ids = new Map<string, number>();
  private originX: number;
  private originY: number;
  private heightPx: number;
  widthIn: number;
  heightIn: number;

  constructor(
    private readonly page: PageModel,
    private readonly ctx: PageContext,
    private readonly keepLayers: boolean,
  ) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const grow = (x: number, y: number) => {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    };
    const walk = (v: VertexModel) => {
      grow(v.x, v.y);
      grow(v.x + v.w, v.y + v.h);
      v.children.forEach(walk);
    };
    page.vertices.forEach(walk);
    page.edges.forEach((e) => e.points.forEach((p) => grow(p.x, p.y)));
    if (!Number.isFinite(minX)) [minX, minY, maxX, maxY] = [0, 0, 0, 0];
    this.originX = minX - MARGIN_PX;
    this.originY = minY - MARGIN_PX;
    this.heightPx = Math.max(maxY - minY + 2 * MARGIN_PX, 96);
    this.widthIn = inch(Math.max(maxX - minX + 2 * MARGIN_PX, 96));
    this.heightIn = inch(this.heightPx);
  }

  private id(drawioId: string): number {
    const n = this.nextId++;
    this.ids.set(drawioId, n);
    return n;
  }

  /** Page point (draw.io px, y down) to page inches, y up. */
  private toPage(p: Pt): Pt {
    return { x: inch(p.x - this.originX), y: inch(this.heightPx - (p.y - this.originY)) };
  }

  private geometry(kind: ShapeKind, w: number, h: number, noFill: boolean, noLine: boolean): string {
    const head = `<Section N="Geometry" IX="0">${cell('NoFill', noFill ? 1 : 0)}${cell('NoLine', noLine ? 1 : 0)}${cell('NoShow', 0)}${cell('NoSnap', 0)}${cell('NoQuickDrag', 0)}`;
    const row = (t: string, i: number, x: number, y: number) => `<Row T="${t}" IX="${i}">${cell('X', x)}${cell('Y', y)}</Row>`;
    const poly = (pts: [number, number][]) => pts.map(([x, y], i) => row(i === 0 ? 'MoveTo' : 'LineTo', i + 1, x, y)).join('');
    let rows: string;
    if (kind === 'ellipse') {
      rows = `<Row T="Ellipse" IX="1">${cell('X', w / 2)}${cell('Y', h / 2)}${cell('A', w)}${cell('B', h / 2)}${cell('C', w / 2)}${cell('D', h)}</Row>`;
    } else if (kind === 'diamond') {
      rows = poly([[0, h / 2], [w / 2, h], [w, h / 2], [w / 2, 0], [0, h / 2]]);
    } else {
      rows = poly([[0, 0], [w, 0], [w, h], [0, h], [0, 0]]);
    }
    return `${head}${rows}</Section>`;
  }

  vertex(v: VertexModel, parent?: VertexModel): string {
    const id = this.id(v.id);
    this.ctx.counts.shapes++;
    const { kind, fallback } = shapeKind(v.style, v.children.length > 0);
    if (fallback) this.ctx.fallback(fallback);
    if (v.richText) this.ctx.fallback('richText');
    return this.shapeXml(v, id, kind, this.frame(v, parent));
  }

  /** The vertex's centre in the coordinate frame of its parent (the page, or a group): y up, inches. */
  private frame(v: VertexModel, parent?: VertexModel) {
    const cx = v.x + v.w / 2;
    const cy = v.y + v.h / 2;
    if (!parent) {
      const c = this.toPage({ x: cx, y: cy });
      return { pinX: c.x, pinY: c.y };
    }
    return { pinX: inch(cx - parent.x), pinY: inch(parent.h - (cy - parent.y)) };
  }

  private shapeXml(v: VertexModel, id: number, kind: ShapeKind, at: { pinX: number; pinY: number }): string {
    const w = inch(v.w);
    const h = inch(v.h);
    const style = v.style;
    const img = kind === 'image' ? this.ctx.image(v.id) : undefined;
    if (kind === 'image' && !img) this.ctx.fallback('image');
    const drawKind: ShapeKind = kind === 'image' && !img ? 'rect' : kind;
    const invisible = drawKind === 'text' || drawKind === 'group';
    const isImage = kind === 'image' && !!img;
    const rotation = numOf(style.map.get('rotation'), 0);
    const type = v.children.length ? 'Group' : isImage ? 'Foreign' : 'Shape';
    const rounding = drawKind === 'rounded' ? inch(Math.min(v.w, v.h) * (numOf(style.map.get('arcSize'), 15) / 100)) : 0;
    const text = textParts(v.text, style, w, h, this.ctx);
    const cells = [
      cell('PinX', at.pinX),
      cell('PinY', at.pinY),
      cell('Width', w),
      cell('Height', h),
      cell('LocPinX', w / 2),
      cell('LocPinY', h / 2),
      rotation ? cell('Angle', (-rotation * Math.PI) / 180) : '',
      style.map.get('flipH') === '1' ? cell('FlipX', 1) : '',
      style.map.get('flipV') === '1' ? cell('FlipY', 1) : '',
      layerCell(v.layer, this.keepLayers),
      isImage || invisible ? cell('LinePattern', 0) + cell('FillPattern', 0) : lineCells(style, this.ctx, { stroke: '#000000', fill: '#FFFFFF' }),
      rounding ? cell('Rounding', rounding) : '',
      text.cells,
    ].join('');
    const sections = [
      dataSection(v.id, v.rawStyle, v.attrs),
      text.sections,
      isImage ? '' : this.geometry(drawKind, w, h, invisible, invisible),
    ].join('');
    const foreign = img ? `<ForeignData ForeignType="Bitmap" CompressionType="${img.jpeg ? 'JPEG' : 'PNG'}"><Rel r:id="${img.rel}"/></ForeignData>` : '';
    const children = v.children.length ? `<Shapes>${v.children.map((c) => this.vertex(c, v)).join('')}</Shapes>` : '';
    return `<Shape ID="${id}" Type="${type}">${cells}${sections}${text.xml}${foreign}${children}</Shape>`;
  }

  /** A connector: a 1-D shape whose local polyline is the routed path. Glue is written as `Connect` elements by `connects()`. */
  edge(e: EdgeModel): string | null {
    if (e.points.length < 2) {
      this.ctx.fallback('noEnds');
      return null;
    }
    const id = this.id(e.id);
    this.ctx.counts.connectors++;
    if (e.richText) this.ctx.fallback('richText');
    if (e.style.map.get('curved') === '1') this.ctx.fallback('curved');
    const pts = e.points.map((p) => this.toPage(p));
    const minX = Math.min(...pts.map((p) => p.x));
    const maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    const maxY = Math.max(...pts.map((p) => p.y));
    const w = maxX - minX;
    const h = maxY - minY;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const arrow = (v: string | undefined, dflt: string): number => {
      const a = v ?? dflt;
      if (a === 'none') return 0;
      if (a === 'classic' || a === 'block' || a === 'classicThin' || a === 'blockThin') return 13;
      if (a === 'open' || a === 'openThin') return 1;
      this.ctx.fallback('arrow');
      return 13;
    };
    const cells = [
      cell('PinX', minX + w / 2),
      cell('PinY', minY + h / 2),
      cell('Width', w),
      cell('Height', h),
      cell('LocPinX', w / 2),
      cell('LocPinY', h / 2),
      cell('ObjType', 2),
      cell('BeginX', first.x),
      cell('BeginY', first.y),
      cell('EndX', last.x),
      cell('EndY', last.y),
      layerCell(e.layer, this.keepLayers),
      lineCells(e.style, this.ctx, { stroke: '#000000' }),
      cell('BeginArrow', arrow(e.style.map.get('startArrow'), 'none')),
      cell('EndArrow', arrow(e.style.map.get('endArrow'), 'classic')),
      cell('FillPattern', 0),
    ].join('');
    // A straight line can have a zero-width or zero-height box; the text block still needs a size.
    const text = textParts(e.text, e.style, Math.max(w, 0.1), Math.max(h, 0.1), this.ctx);
    const geo = `<Section N="Geometry" IX="0">${cell('NoFill', 1)}${cell('NoLine', 0)}${cell('NoShow', 0)}${cell('NoSnap', 0)}${cell('NoQuickDrag', 0)}${pts
      .map((p, i) => `<Row T="${i === 0 ? 'MoveTo' : 'LineTo'}" IX="${i + 1}">${cell('X', p.x - minX)}${cell('Y', p.y - minY)}</Row>`)
      .join('')}</Section>`;
    return `<Shape ID="${id}" Type="Shape">${cells}${text.cells}${dataSection(e.id, e.rawStyle, e.attrs)}${text.sections}${geo}${text.xml}</Shape>`;
  }

  connects(edges: EdgeModel[]): string {
    const out: string[] = [];
    for (const e of edges) {
      const from = this.ids.get(e.id);
      if (from === undefined) continue;
      // FromPart 9 = begin of a 1-D shape, 12 = end; ToPart 3 = the whole shape (glue to its centre/PinX).
      if (e.source && this.ids.has(e.source)) out.push(`<Connect FromSheet="${from}" FromCell="BeginX" FromPart="9" ToSheet="${this.ids.get(e.source)}" ToCell="PinX" ToPart="3"/>`);
      if (e.target && this.ids.has(e.target)) out.push(`<Connect FromSheet="${from}" FromCell="EndX" FromPart="12" ToSheet="${this.ids.get(e.target)}" ToCell="PinX" ToPart="3"/>`);
    }
    return out.length ? `<Connects>${out.join('')}</Connects>` : '';
  }

  xml(): string {
    const shapes = this.page.vertices.map((v) => this.vertex(v)).join('');
    const edgeXml = this.page.edges.map((e) => this.edge(e)).filter((s): s is string => s !== null).join('');
    return `${XML_HEAD}<PageContents ${NS}>${shapes || edgeXml ? `<Shapes>${shapes}${edgeXml}</Shapes>` : ''}${this.connects(this.page.edges)}</PageContents>`;
  }
}

/** Visio's `Layer` section for the page sheet. Empty when layers are flattened. */
export function layerSection(page: PageModel): string {
  const rows = page.layers
    .map(
      (l, i) =>
        `<Row IX="${i}">${cell('Name', l.name)}${cell('Color', 255)}${cell('Status', 0)}${cell('Visible', l.visible ? 1 : 0)}${cell('Print', 1)}${cell('Active', i === 0 ? 1 : 0)}${cell('Lock', l.locked ? 1 : 0)}${cell('Snap', 1)}${cell('Glue', 1)}${cell('NameUniv', l.name)}${cell('ColorTrans', 0)}</Row>`,
    )
    .join('');
  return `<Section N="Layer">${rows}</Section>`;
}

export function writePage(page: PageModel, ctx: PageContext, keepLayers: boolean): { xml: string; widthIn: number; heightIn: number } {
  const w = new PageWriter(page, ctx, keepLayers);
  const xml = w.xml();
  return { xml, widthIn: w.widthIn, heightIn: w.heightIn };
}
