/** Mermaid's flowchart data to the neutral IR. Pure: no mermaid import, no DOM. */
import type { ArrangeDirection } from '../../engine/arrange';
import type { ShapeKind } from '../../engine/DiagramEngine';
import { emptyGraph, type IrEdge, type IrGraph } from '../ir';
import type { RawFlowchart } from './extract';

const DIRECTIONS: Record<string, ArrangeDirection> = { TB: 'DOWN', TD: 'DOWN', BT: 'UP', LR: 'RIGHT', RL: 'LEFT' };

const SHAPES: Record<string, ShapeKind> = {
  round: 'rounded',
  stadium: 'rounded',
  diamond: 'diamond',
  question: 'diamond',
  circle: 'ellipse',
  doublecircle: 'ellipse',
  ellipse: 'ellipse',
};

const safeChar = (n: number) => (n >= 32 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '');
/** Mermaid rewrites `#quot;` and `#35;` inside labels to private marker sequences (U+FB02 U+00B0 ... U+00B6 U+00DF). */
const NAMED: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" };
const decodeEntities = (s: string) =>
  s
    .replace(/ﬂ°°(\d+)¶ß/g, (_, n: string) => safeChar(Number(n)))
    .replace(/ﬂ°(\w+)¶ß/g, (m, n: string) => NAMED[n] ?? m)
    .replace(/&#(\d+);/g, (_, n: string) => safeChar(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => safeChar(parseInt(n, 16)))
    .replace(/&(quot|amp|lt|gt|nbsp|apos);/g, (_, n: string) => NAMED[n]);

/**
 * Labels arrive as HTML-ish strings. We keep the text only: line breaks survive, every tag is dropped, entities are decoded
 * afterwards (so `&lt;script&gt;` ends up as the literal characters, which the model writes escaped with `html=0`).
 */
export function plainLabel(raw: string | undefined): string {
  let s = raw ?? '';
  s = s.replace(/<br\s*\/?>/gi, '\n');
  for (let i = 0; i < 5 && /<[^>]*>/.test(s); i++) s = s.replace(/<[^>]*>/g, '');
  s = s.replace(/<[^>]*$/, ''); // an unterminated tag
  s = decodeEntities(s);
  s = s.replace(/^`([\s\S]*)`$/, '$1');
  return s.trim();
}

const ARROWS: Record<string, Record<string, string>> = {
  arrow_open: { endArrow: 'none' },
  arrow_cross: { endArrow: 'cross' },
  arrow_circle: { endArrow: 'oval' },
  double_arrow_point: { startArrow: 'classic', endArrow: 'classic' },
  double_arrow_cross: { startArrow: 'cross', endArrow: 'cross' },
  double_arrow_circle: { startArrow: 'oval', endArrow: 'oval' },
};

const countLines = (src: string, re: RegExp) => (src.match(re) ?? []).length;

export function flowchartToIr(raw: RawFlowchart, source: string): IrGraph {
  const g = emptyGraph();
  g.direction = DIRECTIONS[raw.direction] ?? 'DOWN';

  const used = new Set<string>();
  const claim = (want: string) => {
    let id = want === '0' || want === '1' ? `n${want}` : want;
    for (let i = 2; used.has(id); i++) id = `${want}_${i}`;
    used.add(id);
    return id;
  };

  // A subgraph used as an edge end also shows up as a vertex; it is the group, not a node.
  const groupSrc = new Set(raw.subGraphs.map((s) => s.id));
  const groupId = new Map<string, string>();
  for (const s of raw.subGraphs) groupId.set(s.id, claim(s.id));
  const nodeId = new Map<string, string>();
  for (const v of raw.vertices) if (!groupSrc.has(v.id)) nodeId.set(v.id, claim(v.id));

  // Nesting: a subgraph lists child subgraphs and nodes by id. A node listed twice goes to the deepest one.
  const parentGroup = new Map<string, string>();
  for (const s of raw.subGraphs) for (const c of s.nodes) if (groupSrc.has(c) && c !== s.id) parentGroup.set(c, s.id);
  const depth = (id: string): number => {
    let d = 0;
    for (let p = parentGroup.get(id), n = 0; p !== undefined && n < 1000; p = parentGroup.get(p), n++) d++;
    return d;
  };
  const nodeGroup = new Map<string, string>();
  for (const s of raw.subGraphs) {
    for (const c of s.nodes) {
      if (!nodeId.has(c)) continue;
      const cur = nodeGroup.get(c);
      if (cur === undefined || depth(s.id) > depth(cur)) nodeGroup.set(c, s.id);
    }
  }

  for (const s of raw.subGraphs) {
    const p = parentGroup.get(s.id);
    g.groups.push({ id: groupId.get(s.id)!, label: plainLabel(s.title) || s.id, ...(p !== undefined ? { group: groupId.get(p) } : {}) });
  }
  let approximated = 0;
  for (const v of raw.vertices) {
    const id = nodeId.get(v.id);
    if (id === undefined) continue;
    const shape = v.type ? SHAPES[v.type] : undefined;
    if (v.type && v.type !== 'square' && v.type !== 'rect' && !shape) approximated++;
    const grp = nodeGroup.get(v.id);
    g.nodes.push({ id, label: plainLabel(v.text) || v.id, shape: shape ?? 'rectangle', ...(grp !== undefined ? { group: groupId.get(grp) } : {}) });
  }

  let invisible = 0;
  let dangling = 0;
  for (const e of raw.edges) {
    const from = nodeId.get(e.start) ?? groupId.get(e.start);
    const to = nodeId.get(e.end) ?? groupId.get(e.end);
    if (from === undefined || to === undefined) {
      dangling++;
      continue;
    }
    if (e.stroke === 'invisible') {
      invisible++;
      continue;
    }
    const style: Record<string, string | number> = { ...(ARROWS[e.type ?? ''] ?? {}) };
    if (e.stroke === 'dotted') style.dashed = 1;
    if (e.stroke === 'thick') style.strokeWidth = 3;
    const edge: IrEdge = { id: claim(`e${g.edges.length + 1}`), from, to };
    const label = plainLabel(e.text);
    if (label) edge.label = label;
    if (Object.keys(style).length) edge.style = style;
    g.edges.push(edge);
  }

  const w = g.warnings;
  const styleN = countLines(source, /^[ \t]*(?:classDef|style)\s/gm);
  if (styleN) w.push(`${styleN} classDef/style line(s) ignored: colours and fonts from Mermaid are not imported.`);
  if (countLines(source, /^[ \t]*linkStyle\s/gm)) w.push('linkStyle ignored: edge colours from Mermaid are not imported.');
  if (raw.vertices.some((v) => v.link) || countLines(source, /^[ \t]*click\s/gm)) w.push('click / link actions ignored (never executed).');
  if (invisible) w.push(`${invisible} invisible link(s) (~~~) dropped.`);
  if (dangling) w.push(`${dangling} edge(s) with a missing end dropped.`);
  if (approximated) w.push(`${approximated} node shape(s) shown as plain rectangles.`);
  if (raw.subGraphs.some((s) => s.dir)) w.push('Direction set inside a subgraph ignored; the whole diagram uses one direction.');
  return g;
}
