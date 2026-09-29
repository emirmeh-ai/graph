import { AvoidLib, type Avoid, type Router, type ShapeRef, type ConnRef, type Polygon } from 'libavoid-js';
import { AVOID_WASM_URL } from './wasm-url';

// The shipped .d.ts declares `moveShape_poly(shape, newPolygon)` (2 args), but the actual wasm
// binding requires a trailing boolean and throws "BindingError: function Router.moveShape_poly
// called with 2 arguments, expected 3" without it (verified empirically against the installed
// libavoid-js build by calling it directly against a live Router/ShapeRef, mirroring the setup in
// spikes/scripts/bench-libavoid.mjs). This narrow local type carries the real, 3-arg signature for
// the one call site that needs it.
type MoveShapePoly = (shape: ShapeRef, newPolygon: Polygon, firstMove: boolean) => void;

// The shipped .d.ts's `PolyLine` interface declares only `size()`/`at()`, but like every other
// embind-wrapped wasm heap object in this library (ShapeRef, Router, ...) the actual installed
// build's `PolyLine` also has a working `.delete()` that frees the underlying C++ object — verified
// empirically against the installed libavoid-js build. This narrow local type carries that real
// method for the one call site that needs it (route()'s extraction loop).
type PolyLineWithDelete = { delete(): void };

export type Tier = 'cheap' | 'full';

export interface ShapeInput {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EdgeInput {
  id: string;
  from: string;
  to: string;
}

export interface Route {
  edgeId: string;
  points: { x: number; y: number }[];
}

const PIN = 1;
const CONN_DIR_ALL = 15;

/** Wraps one persistent libavoid Router. Diffs each sync call against what the router already
 * knows so a small change (move one shape) stays cheap — never rebuilds from scratch. No
 * postMessage here; router.worker.ts is the only thing that talks to this over a message channel,
 * so this class can be constructed and driven directly in a Vitest/Node test. */
export class AvoidCore {
  readonly ready: Promise<void>;
  private A!: Avoid;
  private router!: Router;
  private shapes = new Map<string, { ref: ShapeRef; x: number; y: number; w: number; h: number }>();
  private conns = new Map<string, { ref: ConnRef; from: string; to: string }>();
  private tier?: Tier;

  constructor() {
    // Detect Node by the presence of `process.versions.node`, not by `typeof window`: this
    // project's Vitest setup (packages/drawio/test/setup-dom.ts) installs jsdom's `window` onto
    // globalThis for every test — including these, run under Node — so a `window` check would
    // always (wrongly) pick the browser branch here and try to fetch a dev-server asset URL
    // instead of reading the wasm file off disk.
    const isNode = typeof process !== 'undefined' && !!process.versions?.node;
    this.ready = (isNode ? AvoidLib.load() : AvoidLib.load(AVOID_WASM_URL)).then(() => {
      this.A = AvoidLib.getInstance();
      this.router = new this.A.Router(this.A.RouterFlag.OrthogonalRouting.value);
      this.router.setRoutingParameter(this.A.RoutingParameter.segmentPenalty, 10);
      this.router.setRoutingParameter(this.A.RoutingParameter.idealNudgingDistance, 8);
      this.router.setRoutingParameter(this.A.RoutingParameter.shapeBufferDistance, 10);
      this.setTier('full');
    });
  }

  /** No-op when the tier is unchanged: libavoid re-routes every connector after any settings write, which would double
   * the cost of each drag frame (measured: 1.3 s instead of 0.6 s for one moved shape among 1000). */
  setTier(tier: Tier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    const cheap = tier === 'cheap';
    this.router.setRoutingParameter(this.A.RoutingParameter.crossingPenalty, cheap ? 0 : 50);
    this.router.setRoutingOption(this.A.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, !cheap);
    this.router.setRoutingOption(this.A.RoutingOption.nudgeSharedPathsWithCommonEndPoint, !cheap);
  }

  /** Full current shape list. Creates new shapes, moves changed ones, deletes missing ones. */
  syncShapes(shapes: ShapeInput[]): void {
    const seen = new Set<string>();
    for (const s of shapes) {
      seen.add(s.id);
      const existing = this.shapes.get(s.id);
      if (!existing) {
        const rect = this.rect(s);
        const ref = new this.A.ShapeRef(this.router, rect);
        new this.A.ShapeConnectionPin(ref, PIN, 0.5, 0.5, true, 0, CONN_DIR_ALL);
        this.shapes.set(s.id, { ref, ...s });
      } else if (existing.x !== s.x || existing.y !== s.y || existing.w !== s.w || existing.h !== s.h) {
        // `false` = not the shape's first move, which matches every call here (shapes are only
        // moved after syncShapes already created them via ShapeRef). See MoveShapePoly above for
        // why the 3rd argument is needed despite the .d.ts's 2-arg signature.
        (this.router.moveShape_poly as unknown as MoveShapePoly)(existing.ref, this.rect(s), false);
        this.shapes.set(s.id, { ref: existing.ref, ...s });
      }
    }
    for (const [id, { ref }] of this.shapes) {
      if (!seen.has(id)) {
        this.router.deleteShape(ref);
        this.shapes.delete(id);
      }
    }
    // libavoid queues shape add/move/delete as pending actions; without flushing them the
    // router's internal actionList still holds a shape's ShapeAdd entry, and deleting that shape
    // later trips a hard C++ assertion (router.cpp: "ShapeAdd ... == actionList.end()") that
    // aborts the whole wasm instance (verified empirically: a shape added and, in a later call,
    // removed without an intervening processTransaction() crashes the module and every AvoidCore
    // sharing it, since AvoidLib's wasm module is a process-wide singleton).
    this.router.processTransaction();
  }

  /** Full current edge list. Creates new connectors, re-creates ones whose endpoints changed,
   * deletes missing ones. Dangling edges (endpoint shape not yet synced) are skipped silently —
   * mirrors syncShapes' create/move/delete diffing pattern keyed by id. */
  syncEdges(edges: EdgeInput[]): void {
    const seen = new Set<string>();
    for (const e of edges) {
      seen.add(e.id);
      const existing = this.conns.get(e.id);
      // Caller contract: `edges` and the most recent `syncShapes` call must be derived from the
      // same consistent graph snapshot. This fast path only compares tracked from/to id strings —
      // it does not check this.shapes.has(existing.from/to) — so if a shape were ever removed via
      // syncShapes while an edge still referencing it remained in a later syncEdges call, this
      // ConnRef would stay wired to a ShapeRef the router already deleted (same class of lifecycle
      // hazard syncShapes' delete path guards against for shapes; see Task 2's note above).
      if (existing && existing.from === e.from && existing.to === e.to) continue;
      if (existing) {
        this.router.deleteConnector(existing.ref);
        this.conns.delete(e.id);
      }
      const from = this.shapes.get(e.from);
      const to = this.shapes.get(e.to);
      if (!from || !to) continue; // dangling edge: no obstacle to route to, skip silently
      const ref = new this.A.ConnRef(this.router, new this.A.ConnEnd(from.ref, PIN), new this.A.ConnEnd(to.ref, PIN));
      // The .d.ts declares no `ConnType` member on `Avoid` at all (it only lists the routing-type
      // constants `PolyLineRouting`/`OrthogonalRouting` used by the Router, which are unrelated to
      // per-connector routing type). `A.ConnType.ConnType_Orthogonal.value` is what
      // spikes/scripts/bench-libavoid.mjs uses against this same installed libavoid-js build and it
      // ran successfully there; verified here too (both new edge-routing tests pass using it), so
      // the runtime does expose `ConnType` as a nested enum-of-objects even though the shipped
      // typings omit it entirely (this is the same category of typings gap Task 2 hit with
      // `moveShape_poly`). `Avoid`'s `[x: string]: any` index signature is what lets this compile
      // despite the member being undeclared.
      ref.setRoutingType(this.A.ConnType.ConnType_Orthogonal.value);
      this.conns.set(e.id, { ref, from: e.from, to: e.to });
    }
    for (const [id, { ref }] of this.conns) {
      if (!seen.has(id)) {
        this.router.deleteConnector(ref);
        this.conns.delete(id);
      }
    }
    // Same reasoning as syncShapes: flush pending connector add/delete actions immediately so a
    // later mutation in a different sync call can't trip the actionList assertion described above.
    this.router.processTransaction();
  }

  /** Sets the routing-quality tier, runs the router, and returns each live edge's current route.
   * setTier must run before processTransaction so the parameter/option changes it makes are
   * actually in effect for the transaction this call triggers. */
  route(tier: Tier): Route[] {
    this.setTier(tier);
    this.router.processTransaction();
    const out: Route[] = [];
    for (const [edgeId, { ref }] of this.conns) {
      const line = ref.displayRoute();
      const points: { x: number; y: number }[] = [];
      const size = line.size();
      for (let i = 0; i < size; i++) {
        const p = line.at(i);
        points.push({ x: p.x, y: p.y });
      }
      // `displayRoute()` returns a distinct embind-wrapped PolyLine on the wasm heap each call;
      // points are copied into the plain array above, so free the wrapper immediately or it leaks.
      // Unlike syncShapes' Rectangle/ShapeConnectionPin (which only allocate on state changes),
      // route() is called repeatedly and often — once per edge per drag frame/tier pass once the
      // live-routing worker lands — so an unfreed PolyLine here leaks at edges × routing frequency.
      (line as unknown as PolyLineWithDelete).delete();
      out.push({ edgeId, points });
    }
    return out;
  }

  private rect(s: ShapeInput): Polygon {
    return new this.A.Rectangle(new this.A.Point(s.x, s.y), new this.A.Point(s.x + s.w, s.y + s.h));
  }

  dispose(): void {
    this.router?.delete();
  }
}
