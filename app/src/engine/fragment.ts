import type { ModelGeometry } from './DiagramEngine';

/** A piece of a diagram as a self-contained `<mxGraphModel>`: its cells moved so the top-left of the piece is the origin. */
export interface Fragment {
  xml: string;
  /** Size of the piece in diagram units. */
  w: number;
  h: number;
}

const num = (v: string | null | undefined, d = 0) => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

/** The `<mxCell>` of a root child: the element itself, or the one inside an `<object>` / `<UserObject>` wrapper. */
const cellOf = (el: Element): Element | null => (el.tagName === 'mxCell' ? el : [...el.children].find((c) => c.tagName === 'mxCell') ?? null);

const shiftPoints = (geometry: Element, dx: number, dy: number) => {
  for (const p of geometry.getElementsByTagName('mxPoint')) {
    p.setAttribute('x', String(num(p.getAttribute('x')) + dx));
    p.setAttribute('y', String(num(p.getAttribute('y')) + dy));
  }
};

/**
 * Cuts the selected cells (with everything inside a selected group, and every connector between two kept shapes) out of a
 * diagram. A connector with an end on a shape that is not kept is left out, so the piece stands alone. Cells sit in the
 * first layer of the result. Returns null when nothing usable is selected.
 *
 * Works on the saved XML and the absolute geometry (`modelGeometry()`), so it does not depend on the engine's internals.
 */
export function extractFragment(modelXml: string, ids: string[], geo: ModelGeometry): Fragment | null {
  const doc = new DOMParser().parseFromString(modelXml, 'text/xml');
  const root = doc.getElementsByTagName('root')[0];
  if (!root || ids.length === 0) return null;

  const wrappers = new Map<string, Element>();
  const parentOf = new Map<string, string | null>();
  for (const el of root.children) {
    const cell = cellOf(el);
    const id = el.getAttribute('id');
    if (!cell || !id) continue;
    wrappers.set(id, el);
    parentOf.set(id, cell.getAttribute('parent'));
  }

  // Selected cells, plus everything below them.
  const kept = new Set<string>();
  const chosen = new Set(ids);
  const inSelection = (id: string): boolean => {
    for (let at: string | null | undefined = id, hops = 0; at && hops < 1000; at = parentOf.get(at), hops++) if (chosen.has(at)) return true;
    return false;
  };
  for (const id of wrappers.keys()) {
    const cell = cellOf(wrappers.get(id)!)!;
    if (cell.getAttribute('edge') !== '1' && cell.getAttribute('vertex') === '1' && inSelection(id)) kept.add(id);
  }
  // Connectors: selected or between two kept shapes, and only when every end that exists is on a kept shape.
  for (const [id, el] of wrappers) {
    const cell = cellOf(el)!;
    if (cell.getAttribute('edge') !== '1') continue;
    const src = cell.getAttribute('source');
    const dst = cell.getAttribute('target');
    const ends = [src, dst].filter((e): e is string => !!e);
    const endsKept = ends.every((e) => kept.has(e));
    const wanted = inSelection(id) || (ends.length === 2 && endsKept);
    if (wanted && endsKept) kept.add(id);
  }
  if (kept.size === 0) return null;

  const abs = new Map(geo.vertices.map((v) => [v.id, v]));
  const edgeGeo = new Map(geo.edges.map((e) => [e.id, e]));
  const isTop = (id: string) => !kept.has(parentOf.get(id) ?? '');
  /** Where a parent vertex sits in the diagram (a connector in a group is positioned relative to it); the layer is the origin. */
  const parentOrigin = (id: string) => {
    const v = abs.get(parentOf.get(id) ?? '');
    return v ? { x: v.x, y: v.y } : { x: 0, y: 0 };
  };

  // The box of the kept top-level pieces.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const id of kept) {
    if (!isTop(id)) continue;
    const v = abs.get(id);
    if (v) (grow(v.x, v.y), grow(v.x + v.w, v.y + v.h));
    const e = edgeGeo.get(id);
    if (e) for (const p of e.points) grow(p.x, p.y);
  }
  if (!Number.isFinite(x0)) return null;

  const out = new DOMParser().parseFromString('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>', 'text/xml');
  const outRoot = out.getElementsByTagName('root')[0]!;
  for (const [id, el] of wrappers) {
    if (!kept.has(id)) continue;
    const copy = out.importNode(el, true) as Element;
    const cell = cellOf(copy)!;
    const geometry = [...cell.children].find((c) => c.tagName === 'mxGeometry');
    if (isTop(id)) {
      cell.setAttribute('parent', '1');
      const v = abs.get(id);
      if (cell.getAttribute('vertex') === '1' && geometry) {
        geometry.setAttribute('x', String((v?.x ?? num(geometry.getAttribute('x'))) - x0));
        geometry.setAttribute('y', String((v?.y ?? num(geometry.getAttribute('y'))) - y0));
      } else if (cell.getAttribute('edge') === '1' && geometry) {
        const p = parentOrigin(id);
        shiftPoints(geometry, p.x - x0, p.y - y0);
      }
    }
    outRoot.appendChild(copy);
  }
  return { xml: new XMLSerializer().serializeToString(out.documentElement), w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) };
}
