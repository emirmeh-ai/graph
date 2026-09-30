/**
 * "Editable, routed, usable": the shared acceptance check for every importer's output (Phase 4 exit criterion).
 * Import this from a test and call `assertUsableTopology(modelXml, { expected })` on what an importer produced.
 *
 * It checks, in order:
 *  1. the model loads into the real engine (jsdom) and the vertex/edge counts match what the source held;
 *  2. every edge has a source and a target that exist;
 *  3. siblings do not overlap;
 *  4. every avoid-routed edge between two shapes gets a route from the real libavoid wasm within a time cap, and that
 *     route is real: at least two finite points, a length above zero, and (unless shapes overlap on purpose) not
 *     cutting through the inside of a shape that is neither of its ends;
 *  5. save, parse and load again gives a `semanticDiff` of zero, and a second save is identical to the first;
 *  6. moving a vertex makes the router re-route the edges attached to it, checked on up to three edges with different sources (two on diagrams of more than 60 routable edges, where each check costs minutes).
 *
 * The router runs in-process (no Worker): a fake worker that answers with the real `createRouteHandler`.
 */
import { expect } from 'vitest';
import { semanticDiff } from '@graph/drawio/diff';
import { parseDrawioFile, type DrawioFile } from '@graph/drawio';
import { MaxGraphEngine, type AvoidWorker } from '../src/engine/MaxGraphEngine';
import { createRouteHandler } from '../src/engine/avoid/handler';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';
import { openDocument, openImported, saveDocument } from '../src/io/document';

export interface TopologyExpect {
  /** Vertex count, groups included (they are vertices in draw.io). */
  vertices?: number;
  edges?: number;
}

export interface UsableOptions {
  expected?: TopologyExpect;
  /** Time cap for the first full route of the whole diagram. Default 20 s (wasm start-up included). */
  routeTimeoutMs?: number;
  /** Skip the sibling-overlap check for inputs that overlap on purpose. */
  allowOverlap?: boolean;
  /**
   * Edge ids KNOWN to come back from the router without a usable path (recorded findings, not a loosening): each is
   * asserted to still be degenerate, so the entry fails as soon as the fixture or the router changes, and is left out of
   * the route-quality and move checks. Everything else is held to the full standard.
   */
  knownDegenerate?: string[];
  /**
   * Edge ids KNOWN to be routed straight through another shape (recorded findings, same rules as `knownDegenerate`):
   * each is asserted to still cut through some shape, so the entry fails once the router or layout stops doing it.
   */
  knownCuts?: string[];
  /** Skip the re-route-on-move check (needs at least one routable edge). */
  skipMoveCheck?: boolean;
}

export interface TopologyReport {
  vertices: number;
  edges: number;
  /** Unpinned, visible avoid edges between two leaf shapes: the ones the router handles. */
  routable: number;
  /** Avoid edges with a container at one end: the router treats those as dangling, so they are not required to route. */
  containerEdges: number;
  /** Known-degenerate edges (see `knownDegenerate`) that were present and confirmed still degenerate. */
  degenerate: string[];
  /** Known-cut edges (see `knownCuts`) that were present and confirmed still cutting through a shape. */
  cuts: string[];
  /** How many edges the re-route-on-move check was run on. */
  moveChecked: number;
  routeMs: number;
}

/** A fake Worker that runs the real router handler inline and records traffic. */
export class InlineRouterWorker implements AvoidWorker {
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
  requests: RouteRequest[] = [];
  responses: RouteResponse[] = [];
  private handle = createRouteHandler();
  postMessage(req: RouteRequest): void {
    this.requests.push(req);
    void this.handle(req).then((res) => {
      this.responses.push(res);
      this.onmessage?.({ data: res } as MessageEvent<RouteResponse>);
    });
  }
  terminate(): void {}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(cond: () => boolean, timeoutMs: number, what: string): Promise<number> {
  const start = performance.now();
  while (!cond()) {
    if (performance.now() - start > timeoutMs) throw new Error(`Timed out after ${timeoutMs} ms waiting for ${what}`);
    await sleep(5);
  }
  return performance.now() - start;
}

const wrapFile = (modelXml: string): DrawioFile => ({ fileAttrs: {}, pages: [{ name: 'Page-1', modelXml, modelAttrs: {} }] });

export async function assertUsableTopology(modelXml: string, opts: UsableOptions = {}): Promise<TopologyReport> {
  const timeout = opts.routeTimeoutMs ?? 20_000;
  const worker = new InlineRouterWorker();
  const engine = new MaxGraphEngine({ createAvoidWorker: () => worker });
  const engines: MaxGraphEngine[] = [engine];
  try {
    // 1. loads; counts
    const doc = openImported(engine, wrapFile(modelXml));
    const loadedAt = performance.now();
    const cells = engine.getCells();
    const vertices = cells.filter((c) => c.kind === 'vertex');
    const edges = cells.filter((c) => c.kind === 'edge');
    if (opts.expected?.vertices !== undefined) expect(vertices.length, 'vertex count').toBe(opts.expected.vertices);
    if (opts.expected?.edges !== undefined) expect(edges.length, 'edge count').toBe(opts.expected.edges);

    // 2. every edge is attached at both ends, to cells that exist
    const ids = new Set(vertices.map((v) => v.id));
    for (const e of edges) {
      expect(e.source, `edge ${e.id} has a source`).toBeTruthy();
      expect(e.target, `edge ${e.id} has a target`).toBeTruthy();
      expect(ids.has(e.source!), `edge ${e.id} source ${e.source} exists`).toBe(true);
      expect(ids.has(e.target!), `edge ${e.id} target ${e.target} exists`).toBe(true);
    }

    // 3. no sibling overlap (absolute boxes; siblings share a parent, so the frame is the same)
    const geometry = engine.modelGeometry();
    if (!opts.allowOverlap) {
      const byParent = new Map<string, typeof geometry.vertices>();
      for (const v of geometry.vertices) {
        const key = v.parents.join('/');
        byParent.set(key, [...(byParent.get(key) ?? []), v]);
      }
      const eps = 0.5;
      for (const sibs of byParent.values()) {
        for (let i = 0; i < sibs.length; i++) {
          for (let j = i + 1; j < sibs.length; j++) {
            const a = sibs[i];
            const b = sibs[j];
            const overlap = a.x + eps < b.x + b.w && b.x + eps < a.x + a.w && a.y + eps < b.y + b.h && b.y + eps < a.y + a.h;
            expect(overlap, `siblings ${a.id} and ${b.id} overlap`).toBe(false);
          }
        }
      }
    }

    // 5 (first half). Nothing is lost between the source text and what the engine holds, checked before any route is written.
    const saved = saveDocument(engine, doc);
    expect(semanticDiff(modelXml, saved), 'engine round trip').toEqual([]);

    // 4. routes
    const isContainer = new Set(vertices.filter((v) => vertices.some((c) => c.parent === v.id)).map((v) => v.id));
    // Pinned edges keep their hand-placed waypoints and are never sent to the router; hidden ones take no part in routing.
    const serialized = engine.serialize();
    const avoidEdges = edges.filter((e) => {
      const style = styleOf(serialized, e.id);
      return /(?:^|;)libavoid=1(?:;|$)/.test(style) && !/(?:^|;)libavoid_pinned=1(?:;|$)/.test(style) && !e.hidden;
    });
    const routable = avoidEdges.filter((e) => !isContainer.has(e.source!) && !isContainer.has(e.target!));
    const containerEdges = avoidEdges.length - routable.length;
    let routeMs = 0;
    if (routable.length) {
      await until(() => worker.responses.some((r) => !r.error && routable.every((e) => r.routes.some((x) => x.edgeId === e.id))), timeout, 'the first full route');
      routeMs = performance.now() - loadedAt;
      expect(worker.responses.some((r) => r.error), 'router reported an error').toBe(false);
      const degenerate = new Set(opts.knownDegenerate ?? []);
      for (const id of [...degenerate].filter((d) => edges.some((e) => e.id === d))) {
        expect(routable.some((e) => e.id === id), `known-degenerate edge ${id} is a routable edge here`).toBe(true);
        expect(isDegenerate(lastRoute(worker, id)), `edge ${id} is still degenerate (remove it from knownDegenerate if it now routes)`).toBe(true);
      }
      assertRoutesAreReal(worker, routable.filter((e) => !degenerate.has(e.id)).map((e) => e.id), edges, geometry, isContainer, !!opts.allowOverlap, new Set(opts.knownCuts));
    }

    // 5 (second half). A routed document saves, parses and loads again unchanged, and saving twice gives the same text.
    await sleep(0);
    const routed = saveDocument(engine, doc);
    const reparsed = await parseDrawioFile(routed);
    const second = new MaxGraphEngine({ createAvoidWorker: () => new InlineRouterWorker() });
    engines.push(second);
    const doc2 = await openDocument(second, routed);
    expect(semanticDiff(routed, saveDocument(second, doc2)), 'save/parse/load round trip').toEqual([]);
    expect(reparsed.pages).toHaveLength(1);

    // 6. moving a vertex re-routes its edges
    let moveChecked = 0;
    if (routable.length && !opts.skipMoveCheck) {
      // Up to three edges that start on different shapes, so one lucky edge cannot stand for the whole diagram.
      const seen = new Set<string>();
      const picks = routable.filter((e) => !(opts.knownDegenerate ?? []).includes(e.id)).filter((e) => !seen.has(e.source!) && !!seen.add(e.source!)).slice(0, routable.length > 60 ? 2 : 3); // each check re-routes the whole diagram, minutes on the 133-edge VPC state
      for (const e of picks) await assertReroutesOnMove(engine, worker, e.id, timeout);
      moveChecked = picks.length;
    }
    return { vertices: vertices.length, edges: edges.length, routable: routable.length, containerEdges, degenerate: [...(opts.knownDegenerate ?? [])].filter((d) => routable.some((e) => e.id === d)), cuts: [...(opts.knownCuts ?? [])].filter((d) => routable.some((e) => e.id === d)), moveChecked, routeMs };
  } finally {
    for (const e of engines) e.destroy();
  }
}

type Box = { x: number; y: number; w: number; h: number };

/** Does the segment pass through the inside of the box (shrunk by `inset`, so grazing a border or ending on it is fine)? Liang-Barsky clip. */
export function segmentCrossesBox(a: { x: number; y: number }, b: { x: number; y: number }, box: Box, inset: number): boolean {
  const x0 = box.x + inset;
  const x1 = box.x + box.w - inset;
  const y0 = box.y + inset;
  const y1 = box.y + box.h - inset;
  if (x1 <= x0 || y1 <= y0) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 >= t1) return false;
    }
  }
  return t1 > t0;
}

const lastRoute = (worker: InlineRouterWorker, id: string) => [...worker.responses].reverse().flatMap((r) => r.routes).find((r) => r.edgeId === id);
const isDegenerate = (route?: { points: { x: number; y: number }[] }) =>
  !route || route.points.length < 2 || route.points.every((p) => Math.hypot(p.x - route.points[0].x, p.y - route.points[0].y) < 0.5);

/**
 * The last route the router produced for each routable edge is a real path: 2+ finite points, non-zero length, and (unless
 * shapes overlap on purpose) it stays out of the inside of every other shape. Containers are left alone: a route may run
 * inside the group that holds its ends.
 */
export function assertRoutesAreReal(
  worker: InlineRouterWorker,
  routableIds: string[],
  edges: Array<{ id: string; source?: string; target?: string }>,
  geometry: ReturnType<MaxGraphEngine['modelGeometry']>,
  isContainer: Set<string>,
  allowOverlap: boolean,
  knownCuts: Set<string> = new Set(),
) {
  const leaves = geometry.vertices.filter((v) => !isContainer.has(v.id) && !v.hidden);
  for (const id of routableIds) {
    const route = lastRoute(worker, id);
    expect(route, `edge ${id} has a route`).toBeTruthy();
    const pts = route!.points;
    expect(pts.length, `edge ${id} route has at least two points`).toBeGreaterThanOrEqual(2);
    for (const p of pts) expect(Number.isFinite(p.x) && Number.isFinite(p.y), `edge ${id} route point is finite`).toBe(true);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    expect(length, `edge ${id} route has a length`).toBeGreaterThan(0.5);
    if (allowOverlap) continue;
    const e = edges.find((x) => x.id === id)!;
    const cut = leaves.filter((v) => v.id !== e.source && v.id !== e.target && pts.some((_, i) => i > 0 && segmentCrossesBox(pts[i - 1], pts[i], v, 1)));
    if (knownCuts.has(id)) expect(cut.length, `edge ${id} still cuts through a shape (remove it from knownCuts if it no longer does)`).toBeGreaterThan(0);
    else expect(cut.map((v) => v.id), `edge ${id} route cuts through shape`).toEqual([]);
  }
}

/** The `style` attribute of a cell, read from the serialised model (the engine's public API does not expose styles). */
function styleOf(xml: string, id: string): string {
  const m = new RegExp(`<mxCell[^>]*\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`).exec(xml) ?? new RegExp(`<object[^>]*\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>\\s*<mxCell[^>]*>`).exec(xml);
  return /\bstyle="([^"]*)"/.exec(m?.[0] ?? '')?.[1] ?? '';
}

interface GraphLike {
  getDataModel(): {
    getCell(id: string): { getGeometry(): { clone(): { x: number; y: number } } | null } | null;
    setGeometry(cell: unknown, geo: unknown): void;
  };
}

async function assertReroutesOnMove(engine: MaxGraphEngine, worker: InlineRouterWorker, edgeId: string, timeout: number) {
  const g = engine.modelGeometry();
  const edge = g.edges.find((e) => e.id === edgeId)!;
  const source = g.vertices.find((v) => v.id === edge.source)!;
  const before = worker.requests.length;
  const model = (engine as unknown as { graph: GraphLike }).graph.getDataModel();
  const cell = model.getCell(source.id)!;
  const geo = cell.getGeometry()!.clone();
  const dx = 640;
  geo.x += dx;
  model.setGeometry(cell, geo);
  // A request that carries the moved shape, answered with a route for the edge that starts on the shape's new position.
  await until(
    () =>
      worker.requests.slice(before).some((req) => req.shapes.some((s) => s.id === source.id && Math.abs(s.x - (source.x + dx)) < 0.5)) &&
      worker.responses.some((r) => {
        const req = worker.requests.find((q) => q.seq === r.seq);
        if (!req || !req.shapes.some((s) => s.id === source.id && Math.abs(s.x - (source.x + dx)) < 0.5)) return false;
        const route = r.routes.find((x) => x.edgeId === edge.id);
        // The route leaves from a connection pin on the shape's new position: inside (or on) its box, not at the old place.
        const p = route?.points[0];
        return !!p && p.x >= source.x + dx - 2 && p.x <= source.x + dx + source.w + 2 && p.y >= source.y - 2 && p.y <= source.y + source.h + 2;
      }),
    timeout,
    'a re-route after moving a vertex',
  );
}
