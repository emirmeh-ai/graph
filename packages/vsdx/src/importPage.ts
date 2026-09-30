/**
 * One Visio page (`PageContents`) to one draw.io `<mxGraphModel>`. Shapes become vertices (groups keep their children),
 * one-dimensional shapes (connectors, lines) become edges, `Connects` supply their source and target, and the
 * `libavoid` marker leaves the routing to the app. Visio is inches with Y up; draw.io is 96 px per inch with Y down.
 */
import type { ImportLimits } from './importZip';
import { buildSvg, classify, PX, readGeometry, type Basic } from './importGeometry';
import {
  cellOf,
  colourOf,
  foreignOf,
  has,
  kids,
  makeNode,
  num,
  numOf,
  sectionOf,
  textOf,
  type Doc,
  type MasterInfo,
  type Part,
  type SNode,
} from './importSheet';

export type WarnKind =
  | 'svg'
  | 'image'
  | 'dangling'
  | 'guide'
  | 'rotatedGroup'
  | 'richText'
  | 'arrow'
  | 'shapeCap'
  | 'approximated'
  | 'skipped'
  | 'junction';

export interface LayerInfo {
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface PageJob {
  doc: Doc;
  part: Part;
  contents: Element;
  heightIn: number;
  layers: LayerInfo[];
  limits: ImportLimits;
  budget: { shapes: number; media: number };
  warn: (k: WarnKind, n?: number) => void;
  sanitizeSvg?: (svg: string) => string;
  /** Media already turned into data URIs, shared across pages. */
  media: Map<string, string | null>;
}

const EDGE_BASE = 'html=0;rounded=0';
const ROUTED = 'jettySize=auto;orthogonalLoop=1;libavoid=1';
const local = (e: Element) => e.localName || e.tagName;
const kid = (e: Element, n: string) => Array.from(e.children).find((c) => local(c) === n);

const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
export const attr = (s: string): string =>
  s
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\r/g, '&#xd;')
    .replace(/\n/g, '&#xa;');

const f = (n: number): string => (Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0');

/** A draw.io style value must not contain `;` or `=` structure of its own. */
const styleSafe = (v: string): string => v.replace(/[;=\u0000-\u001f]/g, '');

const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|bmp|webp|svg\+xml)[,;]/i;
/** Keys that carry a URL in a draw.io style (or a link a click would follow); dropped whatever the value. */
const URL_KEYS = /^(?:link|tooltip|backgroundimage|href|src|url|action)$/i;
/** Anything that names a network location or a script: a scheme, a protocol-relative `//`, `url(`. */
const URLISH = /(?:^|[^a-z0-9])[a-z][a-z0-9+.-]*:|\/\/|url\s*\(|@import/i;

/**
 * Makes a `drawio_style` from Shape Data safe to use as a cell style: the file's author controls it, and draw.io
 * would fetch `image=https://...` when it renders. Only an embedded `data:image/...` picture may stay in `image=`,
 * link/tooltip-like keys and any value that names a scheme or a network location are dropped, and so is a stencil
 * (its XML can reference pictures). Everything else (colours, shapes, arrows, fonts) passes through unchanged.
 * `onImage` gets the size of each kept embedded picture and may refuse it (over budget).
 */
export function safeStyle(style: string, onImage?: (bytes: number) => boolean): string {
  const out: string[] = [];
  for (const raw of style.replace(INVALID_XML, '').split(';')) {
    const tok = raw.trim();
    if (!tok) continue;
    const eq = tok.indexOf('=');
    if (eq < 0) {
      if (!URLISH.test(tok)) out.push(tok);
      continue;
    }
    const key = tok.slice(0, eq).trim();
    const value = tok.slice(eq + 1).trim();
    if (URL_KEYS.test(key)) continue;
    if (/^image$/i.test(key)) {
      if (DATA_IMAGE.test(value) && !/url\s*\(/i.test(value) && (!onImage || onImage(value.length))) out.push(`${key}=${value}`);
      continue;
    }
    if (/^shape$/i.test(key) && /^stencil\(/i.test(value)) continue;
    if (URLISH.test(value)) continue;
    out.push(`${key}=${value}`);
  }
  return out.join(';');
}

interface Frame {
  /** Absolute px of the parent's top-left corner. */
  ox: number;
  oy: number;
  /** Parent height in inches (its local Y axis runs 0..h from the bottom). */
  h: number;
  /** The draw.io cell id children hang off, or undefined for the page (then the shape's layer is used). */
  parentId?: string;
  depth: number;
}

interface EdgeRec {
  id: string;
  sheetId: string;
  layer: number;
  node: SNode;
  begin: { x: number; y: number };
  end: { x: number; y: number };
  style: string;
  own: boolean;
  label: string;
  attrs: [string, string][];
}

const RESERVED = new Set(['label', 'id', 'placeholders', 'tooltip', 'link', 'style', 'parent', 'vertex', 'edge', 'source', 'target', 'as']);

function attrName(raw: string, used: Set<string>): string | undefined {
  let n = raw.replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^(?![A-Za-z_])/, '_');
  if (!n || /^xml/i.test(n)) return undefined;
  if (RESERVED.has(n.toLowerCase())) n = `${n}_`;
  let u = n;
  for (let i = 2; used.has(u); i++) u = `${n}_${i}`;
  used.add(u);
  return u;
}

function dataUri(mime: string, bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime},${btoa(s)}`;
}

function sniffImage(b: Uint8Array): string | undefined {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return undefined;
}

const ARROWS: Record<number, string> = { 0: 'none', 1: 'open', 2: 'classic', 3: 'classic', 4: 'classic', 5: 'open', 13: 'classic', 14: 'block' };

export function convertPage(job: PageJob): string {
  const { doc } = job;
  const ids = new Set<string>(['0', '1']);
  const layerIds = job.layers.map((_, i) => (i === 0 ? '1' : `layer${i}`));
  const cells: string[] = [];
  const edges: EdgeRec[] = [];
  const vertexBySheet = new Map<string, string>();
  const uniqueId = (wanted: string | undefined, fallback: string): string => {
    let id = wanted && !ids.has(wanted) && !layerIds.includes(wanted) ? wanted : fallback;
    for (let i = 2; ids.has(id) || layerIds.includes(id); i++) id = `${fallback}_${i}`;
    ids.add(id);
    return id;
  };

  const layerOf = (node: SNode): number => {
    const v = cellOf(node, 'LayerMember');
    if (v === undefined) return 0;
    const first = Number(v.split(';')[0]);
    return Number.isInteger(first) && first >= 0 && first < job.layers.length ? first : 0;
  };

  const paintOf = (node: SNode) => {
    const strokeRaw = colourOf(node, cellOf(node, 'LineColor')) ?? '#000000';
    const linePattern = num(node, 'LinePattern', 1);
    const fillPattern = num(node, 'FillPattern', 1);
    const fg = colourOf(node, cellOf(node, 'FillForegnd')) ?? '#FFFFFF';
    return {
      stroke: linePattern === 0 ? null : strokeRaw,
      dashed: linePattern > 1,
      strokeWidth: Math.max(num(node, 'LineWeight', 1 / PX) * PX, 0),
      fill: fillPattern === 0 ? null : fg,
      fillTrans: num(node, 'FillForegndTrans', 0),
      lineTrans: num(node, 'LineColorTrans', 0),
    };
  };

  /** Font, colour and alignment cells shared by vertices and edges. */
  const textStyle = (node: SNode, text: string): string[] => {
    if (!text) return [];
    const out: string[] = [];
    const ch = sectionOf(node, 'Character');
    const row = ch.rows.find((r) => r.key === '0') ?? ch.rows[0];
    if (ch.rows.length > 1) job.warn('richText');
    const size = numOf(row?.cells.get('Size'), 0);
    if (size > 0) out.push(`fontSize=${f(size * PX)}`);
    const colour = colourOf(node, row?.cells.get('Color'));
    if (colour && colour !== '#000000') out.push(`fontColor=${colour}`);
    const fs = numOf(row?.cells.get('Style'), 0) & 7;
    if (fs) out.push(`fontStyle=${fs}`);
    const para = sectionOf(node, 'Paragraph');
    const horz = numOf((para.rows.find((r) => r.key === '0') ?? para.rows[0])?.cells.get('HorzAlign'), 1);
    if (horz === 0) out.push('align=left');
    else if (horz === 2) out.push('align=right');
    return out;
  };

  const shapeData = (node: SNode): { attrs: [string, string][]; drawioId?: string; drawioStyle?: string } => {
    const sec = sectionOf(node, 'Property');
    let drawioId: string | undefined;
    let drawioStyle: string | undefined;
    for (const r of sec.rows) {
      if (r.key === 'drawio_id') drawioId = r.cells.get('Value');
      if (r.key === 'drawio_style') drawioStyle = r.cells.get('Value');
    }
    const used = new Set<string>();
    const attrs: [string, string][] = [];
    for (const r of sec.rows) {
      if (r.key === 'drawio_id' || r.key === 'drawio_style') continue;
      const value = r.cells.get('Value') ?? '';
      if (value === '' && drawioId === undefined) continue;
      const name = attrName(r.cells.get('Label') || r.key, used);
      if (name) attrs.push([name, value.replace(INVALID_XML, '')]);
    }
    return { attrs, drawioId, drawioStyle };
  };

  /** Media bytes are counted per use: draw.io keeps the picture inside each cell's style, so a shared picture is copied. */
  const spend = (n: number): boolean => {
    if (job.budget.media + n > job.limits.mediaBytes) return false;
    job.budget.media += n;
    return true;
  };

  const imageFor = (path: string): string | null => {
    const bytes = doc.pkg.bytes(path);
    if (!bytes || bytes.length > job.limits.imageBytes) return null;
    if (!spend(Math.ceil(bytes.length / 3) * 4 + 24)) return null;
    if (job.media.has(path)) return job.media.get(path)!;
    const mime = sniffImage(bytes);
    const uri = mime ? dataUri(mime, bytes) : null;
    job.media.set(path, uri);
    return uri;
  };

  const svgUri = (svg: string): string | null => {
    const clean = job.sanitizeSvg ? job.sanitizeSvg(svg) : svg;
    if (!clean || !/<svg[\s>]/i.test(clean)) return null;
    if (clean.length > job.limits.imageBytes || !spend(Math.ceil((clean.length * 4) / 3) + 40)) return null;
    return dataUri('image/svg+xml', new TextEncoder().encode(clean));
  };

  const wrap = (id: string, label: string, attrs: [string, string][], inner: string): string =>
    attrs.length
      ? `<object label="${attr(label)}" id="${attr(id)}"${attrs.map(([k, v]) => ` ${k}="${attr(v)}"`).join('')}>${inner}</object>`
      : inner.replace('<mxCell ', `<mxCell id="${attr(id)}" value="${attr(label)}" `);

  const ownStyle = (raw: string): string =>
    safeStyle(raw, (n) => {
      if (n <= job.limits.imageBytes * 2 && spend(n)) return true;
      job.warn('image');
      return false;
    });

  const walk = (shapesEl: Element, frame: Frame, master: MasterInfo | undefined, part: Part) => {
    for (const el of kids(shapesEl, 'Shape')) {
      if (++job.budget.shapes > job.limits.shapes) {
        job.warn('shapeCap');
        return;
      }
      if (el.getAttribute('Type') === 'Guide') {
        job.warn('guide');
        continue;
      }
      const node = makeNode(doc, el, part, master);
      const sheetId = el.getAttribute('ID') ?? String(job.budget.shapes);
      const data = shapeData(node);
      const text = textOf(node);
      const childrenEl = kid(el, 'Shapes');

      // One-dimensional shapes are edges.
      if (has(node, 'BeginX') && has(node, 'EndX')) {
        const px = (x: number) => frame.ox + x * PX;
        const py = (y: number) => frame.oy + (frame.h - y) * PX;
        const own = data.drawioId !== undefined;
        const p = paintOf(node);
        const style = own && data.drawioStyle ? ownStyle(data.drawioStyle) : edgeStyle(node, p, text);
        edges.push({
          id: uniqueId(data.drawioId, `e${sheetId}`),
          sheetId,
          layer: layerOf(node),
          node,
          begin: { x: px(num(node, 'BeginX')), y: py(num(node, 'BeginY')) },
          end: { x: px(num(node, 'EndX')), y: py(num(node, 'EndY')) },
          style,
          own: own && !!data.drawioStyle,
          label: text,
          attrs: data.attrs,
        });
        continue;
      }

      const w = num(node, 'Width');
      const h = num(node, 'Height');
      const foreign = foreignOf(node) ?? (el.getAttribute('Type') === 'Foreign' ? { type: '', compression: '', path: '' } : undefined);
      const geo = readGeometry(node, w, h);
      const basic: Basic | null = geo.length ? classify(geo, w, h) : null;
      const hasKids = !!childrenEl && kids(childrenEl, 'Shape').length > 0;

      let uri: string | null = null;
      if (foreign) {
        uri = foreign.path ? imageFor(foreign.path) : null;
        if (!uri) job.warn('image');
      }
      const drawable = !!uri || geo.length > 0 || !!foreign;
      if (!drawable && !hasKids && !text) {
        job.warn('skipped');
        continue;
      }

      const pinX = num(node, 'PinX');
      const pinY = num(node, 'PinY');
      const locX = has(node, 'LocPinX') ? num(node, 'LocPinX') : w / 2;
      const locY = has(node, 'LocPinY') ? num(node, 'LocPinY') : h / 2;
      const angle = num(node, 'Angle');
      const dx = w / 2 - locX;
      const dy = h / 2 - locY;
      const cx = pinX + dx * Math.cos(angle) - dy * Math.sin(angle);
      const cy = pinY + dx * Math.sin(angle) + dy * Math.cos(angle);
      const wpx = Math.max(w * PX, 1);
      const hpx = Math.max(h * PX, 1);
      const x = cx * PX - wpx / 2;
      const y = (frame.h - cy) * PX - hpx / 2;
      let rotation = ((-angle * 180) / Math.PI) % 360;
      if (rotation < 0) rotation += 360;
      if (Math.abs(rotation) < 0.01 || Math.abs(rotation - 360) < 0.01) rotation = 0;

      const p = paintOf(node);
      const own = data.drawioId !== undefined && !!data.drawioStyle;
      const parts: string[] = [];
      if (own) parts.push(ownStyle(data.drawioStyle!));
      else {
        if (uri) parts.push('shape=image', `image=${uri}`, 'imageAspect=0');
        else if (basic) {
          const sec = geo[0];
          const noFill = sec.noFill || !p.fill;
          const noLine = sec.noLine || !p.stroke;
          if (basic.kind === 'ellipse') parts.push('ellipse');
          else if (basic.kind === 'diamond') parts.push('rhombus');
          else if (basic.kind === 'rounded' || num(node, 'Rounding') > 0) {
            const r = basic.kind === 'rounded' ? basic.radius : num(node, 'Rounding');
            parts.push('rounded=1', `arcSize=${f(Math.min(50, (r / Math.max(Math.min(w, h), 1e-6)) * 100))}`);
          }
          parts.push(noFill ? 'fillColor=none' : `fillColor=${p.fill}`, noLine ? 'strokeColor=none' : `strokeColor=${p.stroke}`);
          if (!noLine) parts.push(`strokeWidth=${f(p.strokeWidth)}`);
          if (p.dashed && !noLine) parts.push('dashed=1');
          if (p.fillTrans > 0 && !noFill) parts.push(`fillOpacity=${f((1 - p.fillTrans) * 100)}`);
          if (p.lineTrans > 0 && !noLine) parts.push(`strokeOpacity=${f((1 - p.lineTrans) * 100)}`);
        } else if (geo.length) {
          const svg = buildSvg(geo, w, h, p);
          const u = svgUri(svg);
          if (u) {
            parts.push('shape=image', `image=${u}`, 'imageAspect=0');
            job.warn('svg');
          } else {
            parts.push(`fillColor=${p.fill ?? 'none'}`, `strokeColor=${p.stroke ?? 'none'}`);
            job.warn('approximated');
          }
        } else if (foreign) parts.push('fillColor=none', 'strokeColor=#999999', 'dashed=1');
        else if (hasKids) parts.push('group');
        else parts.push('text', 'strokeColor=none', 'fillColor=none');
        parts.push('html=0');
        if (text) {
          parts.push('whiteSpace=wrap', ...textStyle(node, text));
          const va = num(node, 'VerticalAlign', 1);
          const txtPinY = cellOf(node, 'TxtPinY');
          if (txtPinY !== undefined && numOf(txtPinY) < -1e-6) parts.push('verticalLabelPosition=bottom', 'verticalAlign=top');
          else if (txtPinY !== undefined && numOf(txtPinY) > h + 1e-6) parts.push('verticalLabelPosition=top', 'verticalAlign=bottom');
          else if (va === 0) parts.push('verticalAlign=top');
          else if (va === 2) parts.push('verticalAlign=bottom');
        }
        if (rotation) parts.push(`rotation=${f(rotation)}`);
        if (num(node, 'FlipX') === 1) parts.push('flipH=1');
        if (num(node, 'FlipY') === 1) parts.push('flipV=1');
      }
      if (rotation && hasKids) job.warn('rotatedGroup');

      const id = uniqueId(data.drawioId, `s${sheetId}`);
      vertexBySheet.set(sheetId, id);
      const parent = frame.parentId ?? layerIds[layerOf(node)];
      const style = parts.filter(Boolean).join(';');
      cells.push(
        wrap(
          id,
          text,
          data.attrs,
          `<mxCell style="${attr(style)}" vertex="1" parent="${attr(parent)}"><mxGeometry x="${f(x)}" y="${f(y)}" width="${f(wpx)}" height="${f(hpx)}" as="geometry"/></mxCell>`,
        ),
      );
      if (hasKids && frame.depth < job.limits.depth) {
        walk(childrenEl!, { ox: frame.ox + x, oy: frame.oy + y, h, parentId: id, depth: frame.depth + 1 }, node.master, node.part);
      } else if (hasKids) job.warn('shapeCap');
    }
  };

  const edgeStyle = (node: SNode, p: ReturnType<typeof paintOf>, text: string): string => {
    const parts = [EDGE_BASE];
    parts.push(p.stroke ? `strokeColor=${p.stroke}` : 'strokeColor=none', `strokeWidth=${f(p.strokeWidth)}`);
    if (p.dashed) parts.push('dashed=1');
    const arrow = (cell: string, dflt: number): string => {
      const n = num(node, cell, dflt);
      const a = ARROWS[n];
      if (a === undefined) {
        job.warn('arrow');
        return 'classic';
      }
      return a;
    };
    parts.push(`startArrow=${arrow('BeginArrow', 0)}`, `endArrow=${arrow('EndArrow', 0)}`);
    parts.push(...textStyle(node, text));
    return parts.join(';');
  };

  walk(kid(job.contents, 'Shapes') ?? job.contents, { ox: 0, oy: 0, h: job.heightIn, depth: 0 }, undefined, job.part);

  // Glue: Begin/End of a connector to the shape it is attached to.
  const glue = new Map<string, { begin?: string; end?: string }>();
  const connects = kid(job.contents, 'Connects');
  for (const c of connects ? kids(connects, 'Connect') : []) {
    const from = c.getAttribute('FromSheet') ?? '';
    const cell = c.getAttribute('FromCell') ?? '';
    const to = c.getAttribute('ToSheet') ?? '';
    const g = glue.get(from) ?? {};
    if (cell.startsWith('Begin')) g.begin ??= to;
    else if (cell.startsWith('End')) g.end ??= to;
    glue.set(from, g);
  }

  const edgeSheets = new Set(edges.map((e) => e.sheetId));
  const edgeXml: string[] = [];
  for (const e of edges) {
    const g = glue.get(e.sheetId);
    // A connector glued to another connector: draw.io cannot attach an edge to an edge, so a small junction dot stands in.
    const junction = (glueTo: string | undefined, at: { x: number; y: number }, tag: string): string | undefined => {
      if (!glueTo || !edgeSheets.has(glueTo) || glueTo === e.sheetId) return undefined;
      const id = uniqueId(undefined, `j${e.id}${tag}`);
      job.warn('junction');
      cells.push(
        `<mxCell id="${attr(id)}" value="" style="ellipse;html=0;aspect=fixed;fillColor=#000000;strokeColor=none;connectable=1" vertex="1" parent="${attr(layerIds[e.layer])}"><mxGeometry x="${f(at.x - 4)}" y="${f(at.y - 4)}" width="8" height="8" as="geometry"/></mxCell>`,
      );
      return id;
    };
    const source = (g?.begin ? vertexBySheet.get(g.begin) : undefined) ?? junction(g?.begin, e.begin, 's');
    const target = (g?.end ? vertexBySheet.get(g.end) : undefined) ?? junction(g?.end, e.end, 't');
    const routed = !!source && !!target;
    if (!routed) job.warn('dangling');
    let style = e.style;
    if (routed && !e.own) style = `${style};${ROUTED}`;
    if (routed && e.own) {
      // Our own export: keep the styling, hand the path back to the router.
      const map = style.split(';').filter(Boolean).filter((t) => !/^(?:edgeStyle|curved|elbow|orthogonalLoop|jettySize|rounded|libavoid|libavoid_pinned)=/.test(t));
      style = [...map, 'rounded=0', 'jettySize=auto', 'orthogonalLoop=1', 'libavoid=1'].join(';');
    }
    const pts =
      (source ? '' : `<mxPoint x="${f(e.begin.x)}" y="${f(e.begin.y)}" as="sourcePoint"/>`) + (target ? '' : `<mxPoint x="${f(e.end.x)}" y="${f(e.end.y)}" as="targetPoint"/>`);
    const inner = `<mxCell style="${attr(style)}" edge="1" parent="${attr(layerIds[e.layer])}"${source ? ` source="${attr(source)}"` : ''}${target ? ` target="${attr(target)}"` : ''}><mxGeometry relative="1" as="geometry">${pts}</mxGeometry></mxCell>`;
    edgeXml.push(wrap(e.id, e.label, e.attrs, inner));
  }

  const layerCells = job.layers.map((l, i) => `<mxCell id="${layerIds[i]}"${l.name ? ` value="${attr(l.name)}"` : ''}${l.visible ? '' : ' visible="0"'}${l.locked ? ' style="locked=1"' : ''} parent="0"/>`);
  return `<mxGraphModel><root><mxCell id="0"/>${layerCells.join('')}${cells.join('')}${edgeXml.join('')}</root></mxGraphModel>`;
}
