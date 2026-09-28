import { AvoidLib, type Avoid, type Router, type ShapeRef, type ConnRef, type Polygon } from 'libavoid-js';
import { AVOID_WASM_URL } from './wasm-url';

// The shipped .d.ts declares `moveShape_poly(shape, newPolygon)` (2 args), but the actual wasm
// binding requires a trailing boolean and throws "BindingError: function Router.moveShape_poly
// called with 2 arguments, expected 3" without it (verified empirically against the installed
// libavoid-js build by calling it directly against a live Router/ShapeRef, mirroring the setup in
// spikes/scripts/bench-libavoid.mjs). This narrow local type carries the real, 3-arg signature for
// the one call site that needs it.
type MoveShapePoly = (shape: ShapeRef, newPolygon: Polygon, firstMove: boolean) => void;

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
      this.setTier('full');
    });
  }

  setTier(tier: Tier): void {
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

  private rect(s: ShapeInput): Polygon {
    return new this.A.Rectangle(new this.A.Point(s.x, s.y), new this.A.Point(s.x + s.w, s.y + s.h));
  }

  dispose(): void {
    this.router?.delete();
  }
}
