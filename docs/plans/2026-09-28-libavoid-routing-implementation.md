# libavoid Live Routing Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add an `'avoid'` edge preset that live-routes around obstacles via libavoid, running in a Web Worker with two quality tiers (cheap while dragging, full on settle), degrading gracefully on dense graphs instead of freezing the UI.

**Architecture:** A pure, worker-hostable `AvoidCore` class wraps `libavoid-js` and holds one persistent `Router` for the diagram's life — it diffs shape/edge state against what libavoid already knows and calls the cheapest matching libavoid API (`moveShape_poly` for a changed rect, not a full rebuild), so incremental moves stay cheap. `router.worker.ts` is a thin `postMessage` shell around one `AvoidCore` instance. `AvoidRouter.ts` (main thread) owns the `Worker`, batches graph-change events into one message per transaction, tags each with a monotonic `seq` and a `tier`, and drops stale responses. `MaxGraphEngine` gets a lazily-constructed `AvoidRouter` and writes returned routes into `edge.getGeometry().points`.

**Tech Stack:** `libavoid-js` 0.5.0-beta.5 (already a dependency in `spikes/`, not yet in `app/`), Vite (`?url` wasm asset import), Vitest, Web Worker (no bundler-specific worker plugin needed — Vite has native `new Worker(new URL(...), { type: 'module' })` support).

**Design doc:** `docs/plans/2026-09-28-libavoid-integration-design.md`. **Gate data:** `docs/decisions/p0-libavoid-spike.md`.

**Reference API** (confirmed working in `spikes/scripts/bench-libavoid.mjs`, against `node_modules/libavoid-js/dist/index.d.ts` — the `.d.ts` is incomplete, e.g. it's missing `RouterFlag` and `ConnType`, which the spike code proves exist at runtime; trust the spike over the `.d.ts` when they disagree):

```js
await AvoidLib.load();               // or AvoidLib.load(wasmUrl) — see Task 1
const A = AvoidLib.getInstance();
const router = new A.Router(A.RouterFlag.OrthogonalRouting.value);
router.setRoutingParameter(A.RoutingParameter.segmentPenalty, 10);
router.setRoutingParameter(A.RoutingParameter.crossingPenalty, 50); // 0 for cheap tier
router.setRoutingOption(A.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, true); // false for cheap tier
router.setRoutingOption(A.RoutingOption.nudgeSharedPathsWithCommonEndPoint, true);       // false for cheap tier

const rect = new A.Rectangle(new A.Point(x, y), new A.Point(x + w, y + h));
const shapeRef = new A.ShapeRef(router, rect);
new A.ShapeConnectionPin(shapeRef, PIN /* = 1 */, 0.5, 0.5, true, 0, CONN_DIR_ALL /* = 15 */);
router.moveShape_poly(shapeRef, newRect); // reposition/resize an existing shape
router.deleteShape(shapeRef);

const conn = new A.ConnRef(router, new A.ConnEnd(fromShapeRef, PIN), new A.ConnEnd(toShapeRef, PIN));
conn.setRoutingType(A.ConnType.ConnType_Orthogonal.value);
router.deleteConnector(conn);

router.processTransaction();
const line = conn.displayRoute(); // PolyLine: .size(), .at(i) -> {x, y}
```

---

### Task 1: Add libavoid-js to the app and prove the wasm loads under Vite

**Files:**
- Modify: `app/package.json`
- Create: `app/src/engine/avoid/wasm-url.ts`
- Create: `app/src/vite-env.d.ts` addition (or new `app/src/engine/avoid/wasm.d.ts`) for the `?url` import type

**Step 1:** Add the dependency.

```bash
cd app
npm install libavoid-js@^0.5.0-beta.5
```

**Step 2:** Vite doesn't know the type of a `*.wasm?url` import by default in a strict TS project. Create `app/src/engine/avoid/wasm.d.ts`:

```ts
declare module '*.wasm?url' {
  const url: string;
  export default url;
}
```

**Step 3:** Create `app/src/engine/avoid/wasm-url.ts` — the one place that imports the binary asset, so every other module just imports a string:

```ts
import wasmUrl from 'libavoid-js/dist/libavoid.wasm?url';

export const AVOID_WASM_URL = wasmUrl;
```

**Step 4:** Prove it resolves. Add a throwaway smoke check — start the dev server and confirm no 404 for the `.wasm` file:

```bash
npm run dev
```

In another terminal, or via the ecc chrome-devtools MCP tools already used earlier in this session: open `http://localhost:5173/`, then in the page console run:

```js
import('/src/engine/avoid/wasm-url.ts').then(m => fetch(m.AVOID_WASM_URL)).then(r => console.log(r.status))
```

Expected: `200`. If it 404s, the `?url` suffix isn't being handled — check the Vite version supports it natively (it does, Vite 8), and that the import specifier is exactly `'libavoid-js/dist/libavoid.wasm?url'` (the package's `dist/libavoid.wasm` is the real file per `node_modules/libavoid-js/dist/`).

**Step 5:** Stop the dev server. Commit.

```bash
git add app/package.json app/package-lock.json app/src/engine/avoid/wasm-url.ts app/src/engine/avoid/wasm.d.ts
git commit -m "Add libavoid-js dependency and wasm asset URL"
```

---

### Task 2: `AvoidCore` — construction and shape sync (create + move)

**Files:**
- Create: `app/src/engine/avoid/core.ts`
- Test: `app/test/avoid-core.test.ts`

This is the pure, worker-hostable class. No `postMessage` anywhere in this file — it's tested directly in Node via Vitest, same as the existing engine tests.

**Step 1: Write the failing test.**

```ts
// app/test/avoid-core.test.ts
import { describe, expect, it, afterEach } from 'vitest';
import { AvoidCore } from '../src/engine/avoid/core';

describe('AvoidCore shape sync', () => {
  let core: AvoidCore;
  afterEach(() => core?.dispose());

  it('accepts a shape with no error', async () => {
    core = new AvoidCore();
    await core.ready;
    expect(() => core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }])).not.toThrow();
  });

  it('moving a shape does not throw and does not require re-adding it', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }]);
    expect(() => core.syncShapes([{ id: 'a', x: 100, y: 0, w: 40, h: 40 }])).not.toThrow();
  });

  it('removing a shape does not throw', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([{ id: 'a', x: 0, y: 0, w: 40, h: 40 }]);
    expect(() => core.syncShapes([])).not.toThrow();
  });
});
```

**Step 2: Run it, confirm it fails.**

```bash
cd app
npx vitest run test/avoid-core.test.ts
```

Expected: fails with "Cannot find module '../src/engine/avoid/core'" (file doesn't exist yet).

**Step 3: Write `core.ts`.**

```ts
// app/src/engine/avoid/core.ts
import { AvoidLib, type Avoid, type Router, type ShapeRef, type ConnRef } from 'libavoid-js';
import { AVOID_WASM_URL } from './wasm-url';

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
    this.ready = AvoidLib.load(AVOID_WASM_URL).then(() => {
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
        this.router.moveShape_poly(existing.ref, this.rect(s));
        this.shapes.set(s.id, { ref: existing.ref, ...s });
      }
    }
    for (const [id, { ref }] of this.shapes) {
      if (!seen.has(id)) {
        this.router.deleteShape(ref);
        this.shapes.delete(id);
      }
    }
  }

  private rect(s: ShapeInput) {
    return new this.A.Rectangle(new this.A.Point(s.x, s.y), new this.A.Point(s.x + s.w, s.y + s.h));
  }

  dispose(): void {
    this.router?.delete();
  }
}
```

**Step 4: Run the test, confirm it passes.**

```bash
npx vitest run test/avoid-core.test.ts
```

Expected: 3 passed. (`AvoidLib.load()` in Node resolves `libavoid-js`'s Node build per its `package.json` `exports` map — same as the spike script, which already runs under plain Node. If the wasm URL import breaks the Node test path because `?url` only means something to Vite, see the troubleshooting note in Task 3 Step 2.)

**Step 5: Commit.**

```bash
git add app/src/engine/avoid/core.ts app/test/avoid-core.test.ts
git commit -m "Add AvoidCore: persistent libavoid router with shape sync"
```

---

### Task 3: `AvoidCore` — edge sync and route extraction

**Files:**
- Modify: `app/src/engine/avoid/core.ts`
- Test: `app/test/avoid-core.test.ts`

**Step 1: Write the failing test.**

```ts
it('routes a straight line between two shapes with no obstacle between them', async () => {
  core = new AvoidCore();
  await core.ready;
  core.syncShapes([
    { id: 'a', x: 0, y: 0, w: 40, h: 40 },
    { id: 'b', x: 200, y: 0, w: 40, h: 40 },
  ]);
  core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
  const routes = core.route('full');
  expect(routes).toHaveLength(1);
  expect(routes[0].edgeId).toBe('e1');
  expect(routes[0].points.length).toBeGreaterThanOrEqual(2);
});

it('drops a route when its edge is removed', async () => {
  core = new AvoidCore();
  await core.ready;
  core.syncShapes([
    { id: 'a', x: 0, y: 0, w: 40, h: 40 },
    { id: 'b', x: 200, y: 0, w: 40, h: 40 },
  ]);
  core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
  core.route('full');
  core.syncEdges([]);
  expect(core.route('full')).toHaveLength(0);
});
```

**Step 2: Run, confirm failure** (`syncEdges`/`route` don't exist yet). If Task 2's test run already showed a wasm-loading problem under Node, fix it now before adding more surface — the likely fix is a second entry point: `AvoidLib.load()` with **no** argument works fine in Node (the spike proves this), so make the wasm URL argument conditional:

```ts
// in the constructor, replace the load() call:
this.ready = (typeof window === 'undefined' ? AvoidLib.load() : AvoidLib.load(AVOID_WASM_URL)).then(...)
```

This keeps Node tests using the package's own Node-resolved wasm path (like the spike) and only forces the explicit URL in the browser, where bundler-mangled `import.meta.url` is the actual risk (see Task 1 Step 4's manual check).

**Step 3: Implement.**

```ts
// add to core.ts

const CONN_TYPE_ORTHOGONAL = 1; // A.ConnType.ConnType_Orthogonal.value in the spike; verify at runtime in Step 4

syncEdges(edges: EdgeInput[]): void {
  const seen = new Set<string>();
  for (const e of edges) {
    seen.add(e.id);
    const existing = this.conns.get(e.id);
    if (existing && existing.from === e.from && existing.to === e.to) continue;
    if (existing) {
      this.router.deleteConnector(existing.ref);
      this.conns.delete(e.id);
    }
    const from = this.shapes.get(e.from);
    const to = this.shapes.get(e.to);
    if (!from || !to) continue; // dangling edge: no obstacle to route to, skip silently
    const ref = new this.A.ConnRef(this.router, new this.A.ConnEnd(from.ref, PIN), new this.A.ConnEnd(to.ref, PIN));
    ref.setRoutingType(this.A.ConnType.ConnType_Orthogonal.value);
    this.conns.set(e.id, { ref, from: e.from, to: e.to });
  }
  for (const [id, { ref }] of this.conns) {
    if (!seen.has(id)) {
      this.router.deleteConnector(ref);
      this.conns.delete(id);
    }
  }
}

route(tier: Tier): Route[] {
  this.setTier(tier);
  this.router.processTransaction();
  const out: Route[] = [];
  for (const [edgeId, { ref }] of this.conns) {
    const line = ref.displayRoute();
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < line.size(); i++) {
      const p = line.at(i);
      points.push({ x: p.x, y: p.y });
    }
    out.push({ edgeId, points });
  }
  return out;
}
```

**Step 4: Run the tests.**

```bash
npx vitest run test/avoid-core.test.ts
```

Expected: 5 passed. If `A.ConnType` is undefined at runtime, `console.log(Object.keys(A))` inside the test temporarily to find the actual enum name/shape (the `.d.ts` doesn't declare it at all, so this is the one spot worth double-checking empirically rather than trusting either source blindly) — the spike (`bench-libavoid.mjs:53`) used `A.ConnType.ConnType_Orthogonal.value` and ran successfully, so start there.

**Step 5: Commit.**

```bash
git add app/src/engine/avoid/core.ts app/test/avoid-core.test.ts
git commit -m "Add AvoidCore edge sync and route extraction"
```

---

### Task 4: `AvoidCore` — obstacle-avoidance regression anchor and tier test

**Files:**
- Modify: `app/test/avoid-core.test.ts`

**Step 1: Write the failing test** — three shapes in a row, edge from the outer two, obstacle in the middle directly on the straight-line path. A real router must route around it (route bounding box must extend beyond the direct line's y-span, or the route must have more than the 2 points a straight line would need).

```ts
it('routes around an obstacle placed directly between two shapes', async () => {
  core = new AvoidCore();
  await core.ready;
  core.syncShapes([
    { id: 'a', x: 0, y: 0, w: 40, h: 40 },
    { id: 'obstacle', x: 100, y: 0, w: 40, h: 40 },
    { id: 'b', x: 200, y: 0, w: 40, h: 40 },
  ]);
  core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
  const [route] = core.route('full');
  // A straight line from a to b would pass through `obstacle`'s bounding box (y in [0,40] the whole way).
  // A real orthogonal route around it must leave that band at some point.
  const leavesTheBand = route.points.some((p) => p.y < -1 || p.y > 41);
  expect(leavesTheBand).toBe(true);
});

it('cheap tier still produces a route (just lower quality)', async () => {
  core = new AvoidCore();
  await core.ready;
  core.syncShapes([
    { id: 'a', x: 0, y: 0, w: 40, h: 40 },
    { id: 'b', x: 200, y: 0, w: 40, h: 40 },
  ]);
  core.syncEdges([{ id: 'e1', from: 'a', to: 'b' }]);
  const routes = core.route('cheap');
  expect(routes[0].points.length).toBeGreaterThanOrEqual(2);
});
```

**Step 2: Run, confirm the obstacle test's shape matches your library version's actual routing behavior** — if libavoid routes obstacles differently than assumed (e.g. it only avoids shapes that are registered as *connector* endpoints' neighbours, not any shape in the router), this test will fail honestly and tell you so; don't weaken the assertion to make it pass, adjust the fixture (e.g. shrink the gap so the obstacle truly blocks the straight path) until it's a real regression anchor.

```bash
npx vitest run test/avoid-core.test.ts
```

Expected: 7 passed.

**Step 3: Commit.**

```bash
git add app/test/avoid-core.test.ts
git commit -m "Add obstacle-avoidance regression test for AvoidCore"
```

---

### Task 5: `router.worker.ts` — postMessage wrapper

**Files:**
- Create: `app/src/engine/avoid/router.worker.ts`
- Create: `app/src/engine/avoid/protocol.ts`
- Test: `app/test/avoid-worker-protocol.test.ts`

**Step 1:** Define the message protocol as plain types first — this is what's actually worth unit testing (the shape of the contract), since the worker plumbing itself needs a real `Worker` (jsdom doesn't have one; see Step 4).

```ts
// app/src/engine/avoid/protocol.ts
import type { EdgeInput, Route, ShapeInput, Tier } from './core';

export interface RouteRequest {
  seq: number;
  shapes: ShapeInput[];
  edges: EdgeInput[];
  tier: Tier;
}

export interface RouteResponse {
  seq: number;
  routes: Route[];
  degraded: boolean;
}
```

**Step 2: Write a test that just checks the types compile and a request round-trips through `structuredClone`** (the real serialization boundary a `postMessage` crosses) **without loss:**

```ts
// app/test/avoid-worker-protocol.test.ts
import { describe, expect, it } from 'vitest';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

describe('avoid router protocol', () => {
  it('a request survives structuredClone unchanged', () => {
    const req: RouteRequest = {
      seq: 1,
      shapes: [{ id: 'a', x: 0, y: 0, w: 10, h: 10 }],
      edges: [{ id: 'e1', from: 'a', to: 'b' }],
      tier: 'cheap',
    };
    expect(structuredClone(req)).toEqual(req);
  });

  it('a response survives structuredClone unchanged', () => {
    const res: RouteResponse = { seq: 1, routes: [{ edgeId: 'e1', points: [{ x: 0, y: 0 }] }], degraded: false };
    expect(structuredClone(res)).toEqual(res);
  });
});
```

**Step 3: Run, confirm it passes** (this test can't fail against not-yet-written code since it only imports types — it exists to lock the contract before the worker is built, and to catch a future accidental addition of a non-cloneable field, e.g. a class instance or a function).

```bash
npx vitest run test/avoid-worker-protocol.test.ts
```

**Step 4:** Write the worker itself. This file is intentionally thin — all logic already lives in and is tested via `core.ts`:

```ts
// app/src/engine/avoid/router.worker.ts
import { AvoidCore } from './core';
import type { RouteRequest, RouteResponse } from './protocol';

const core = new AvoidCore();
const BUDGET_MS = 600;

self.onmessage = async (e: MessageEvent<RouteRequest>) => {
  const { seq, shapes, edges, tier } = e.data;
  await core.ready;
  core.syncShapes(shapes);
  core.syncEdges(edges);
  const started = performance.now();
  const routes = core.route(tier);
  const degraded = tier === 'full' && performance.now() - started > BUDGET_MS;
  const response: RouteResponse = { seq, routes, degraded };
  self.postMessage(response);
};
```

Note: `processTransaction()` is synchronous with no yield points (per the design doc), so `BUDGET_MS` here can only be measured *after the fact* — it can't abort mid-call. Its only job is to tell the main thread "that took too long, treat this response as a signal to fall back to cheap tier for now," not to bound wall-clock time itself. This matches the design's cancellation section.

This file has no test of its own — `self`/`Worker` isn't available in the Vitest/jsdom environment used by the rest of this project (confirmed: `app/vite.config.ts` test environment has no worker support configured). It's covered by the manual click-through in Task 8.

**Step 5: Commit.**

```bash
git add app/src/engine/avoid/router.worker.ts app/src/engine/avoid/protocol.ts app/test/avoid-worker-protocol.test.ts
git commit -m "Add avoid router worker and message protocol"
```

---

### Task 6: `AvoidRouter` — main-thread collaborator (seq/staleness, no engine wiring yet)

**Files:**
- Create: `app/src/engine/avoid/AvoidRouter.ts`
- Test: `app/test/avoid-router.test.ts`

This class owns the `Worker` and the seq/staleness logic. To keep it testable without a real `Worker`, its constructor takes a minimal worker-like interface (`{ postMessage, onmessage }`) rather than constructing `new Worker(...)` itself — production code passes a real `Worker`, tests pass a fake.

**Step 1: Write the failing test** with a fake worker that echoes back whatever it's asked, so the test controls response timing/order directly:

```ts
// app/test/avoid-router.test.ts
import { describe, expect, it, vi } from 'vitest';
import { AvoidRouter } from '../src/engine/avoid/AvoidRouter';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

class FakeWorker {
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
  sent: RouteRequest[] = [];
  postMessage(req: RouteRequest) {
    this.sent.push(req);
  }
  respond(res: RouteResponse) {
    this.onmessage?.({ data: res } as MessageEvent<RouteResponse>);
  }
}

describe('AvoidRouter', () => {
  it('applies the response matching the latest request and ignores a stale one', () => {
    const worker = new FakeWorker();
    const applied: RouteResponse[] = [];
    const router = new AvoidRouter(worker as never, (res) => applied.push(res));

    router.request({ shapes: [], edges: [], tier: 'cheap' });
    router.request({ shapes: [], edges: [], tier: 'full' }); // supersedes the first before it replies

    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: false }); // stale — must be dropped
    worker.respond({ seq: worker.sent[1].seq, routes: [], degraded: false }); // current — must be applied

    expect(applied).toHaveLength(1);
    expect(applied[0].seq).toBe(worker.sent[1].seq);
  });
});
```

**Step 2: Run, confirm it fails** (module doesn't exist).

**Step 3: Implement.**

```ts
// app/src/engine/avoid/AvoidRouter.ts
import type { EdgeInput, ShapeInput, Tier } from './core';
import type { RouteRequest, RouteResponse } from './protocol';

interface WorkerLike {
  postMessage(req: RouteRequest): void;
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null;
}

export interface RouteInput {
  shapes: ShapeInput[];
  edges: EdgeInput[];
  tier: Tier;
}

/** Owns the worker connection. Tags every request with a monotonic seq and drops any response
 * that isn't for the most recent request — a superseded drag frame's route never overwrites a
 * newer one that already arrived, or a stale one that arrives after. */
export class AvoidRouter {
  private seq = 0;
  private latestSeq = 0;

  constructor(
    private readonly worker: WorkerLike,
    private readonly onRoutes: (res: RouteResponse) => void,
  ) {
    this.worker.onmessage = (e) => {
      if (e.data.seq !== this.latestSeq) return; // stale, drop
      this.onRoutes(e.data);
    };
  }

  request(input: RouteInput): void {
    this.seq += 1;
    this.latestSeq = this.seq;
    this.worker.postMessage({ seq: this.seq, ...input });
  }
}
```

**Step 4: Run, confirm it passes.**

```bash
npx vitest run test/avoid-router.test.ts
```

**Step 5: Commit.**

```bash
git add app/src/engine/avoid/AvoidRouter.ts app/test/avoid-router.test.ts
git commit -m "Add AvoidRouter: worker owner with stale-response guarding"
```

---

### Task 7: Wire `'avoid'` into `EdgePreset` and `MaxGraphEngine`

**Files:**
- Modify: `app/src/engine/DiagramEngine.ts:7`
- Modify: `app/src/engine/presets.ts`
- Modify: `app/src/engine/MaxGraphEngine.ts`
- Modify: `app/src/ui/Toolbar.tsx:87-90` (add the dropdown option)
- Test: `app/test/engine.test.ts` (existing file — add cases)

**Step 1:** Read `app/src/engine/presets.ts` in full before editing — it defines `EDGE_PRESETS` and `EDGE_PRESET_KEYS`, both used by `setEdgePreset` in `MaxGraphEngine.ts:258-273`, which deletes all `EDGE_PRESET_KEYS` from an edge's style before applying the new preset's keys. Whatever style keys `EDGE_PRESETS.avoid` introduces must be added to `EDGE_PRESET_KEYS` too, or switching an edge away from `'avoid'` back to `'orthogonal'` will leave stale style behind.

**Step 2: Write the failing test** in `app/test/engine.test.ts` (match the file's existing style — check its current imports/helpers first):

```ts
it('creates an avoid-preset edge with no maxGraph-side edge routing style', () => {
  const engine = new MaxGraphEngine();
  const a = engine.addShape('rectangle');
  const b = engine.addShape('rectangle', { x: 300, y: 0 });
  engine.select([a, b]);
  // however this test file currently creates edges — reuse its existing helper, e.g. connectShapes(a, b)
  engine.setEdgePreset('avoid');
  const edge = engine.getCells().find((c) => c.kind === 'edge')!;
  expect(edge).toBeDefined();
});
```

Adapt this to however `app/test/engine.test.ts` already builds edges (read the file first — do not guess at a `connectShapes` helper that may not exist; the existing tests must show the real pattern, likely via `graph.insertEdge` exposed some other way, or via simulating the connect tool).

**Step 3: Run, confirm failure** (`'avoid'` isn't a valid `EdgePreset` yet, TS error).

**Step 4: Implement.**

In `DiagramEngine.ts:7`:

```ts
export type EdgePreset = 'orthogonal' | 'straight' | 'curved' | 'avoid';
```

In `presets.ts`, add an `avoid` entry to `EDGE_PRESETS` alongside the existing three — read the existing entries first to match their shape exactly (likely `{ edgeStyle: ..., rounded: ..., curved: ... }` style objects), then set `edgeStyle: 'none'` (or whatever maxGraph's "no automatic routing, just draw through `points`" value is — check `@maxgraph/core`'s `EdgeStyle` export for the right constant if `'none'` isn't literal; `orthogonalEdgeStyle` is what's presumably already used for `'orthogonal'`, so the no-op sibling is the thing to find). Add every new key it introduces to `EDGE_PRESET_KEYS`.

In `MaxGraphEngine.ts`, add the `AvoidRouter` wiring:

```ts
// new fields
private avoidRouter?: AvoidRouter;
private routing = false; // guards against the router's own geometry writes re-triggering a sync back to itself

// new private method, called from setEdgePreset when preset === 'avoid', and lazily from the
// change listener once any avoid-preset edge exists in the model
private ensureAvoidRouter(): AvoidRouter {
  if (!this.avoidRouter) {
    const worker = new Worker(new URL('./avoid/router.worker.ts', import.meta.url), { type: 'module' });
    this.avoidRouter = new AvoidRouter(worker, (res) => this.applyRoutes(res));
  }
  return this.avoidRouter;
}

private applyRoutes(res: RouteResponse): void {
  this.routing = true;
  try {
    const model = this.graph.getDataModel();
    model.beginUpdate();
    try {
      for (const { edgeId, points } of res.routes) {
        const cell = model.getCell(edgeId);
        if (!cell) continue;
        const geo = cell.getGeometry()?.clone();
        if (!geo) continue;
        geo.points = points.map((p) => new Point(p.x, p.y)); // check the exact maxGraph Point/mxPoint import used elsewhere in this file
        model.setGeometry(cell, geo);
      }
    } finally {
      model.endUpdate();
    }
  } finally {
    this.routing = false;
  }
}
```

Hook the existing `model.addListener(InternalEvent.CHANGE, ...)` at `MaxGraphEngine.ts:104-106` to also, when `!this.loading && !this.routing`, check whether any `'avoid'`-preset edge exists (cheapest check: keep a `Set<string>` of avoid-edge ids, updated in `setEdgePreset`) and if so call `this.ensureAvoidRouter().request(this.snapshotForRouter())`, where `snapshotForRouter()` walks `getCells()` (already implemented) to build the `ShapeInput[]`/`EdgeInput[]` pair.

Tier tracking (cheap while dragging): hook `GraphHandler`'s existing plugin the same way `ConnectionHandler` is already grabbed at `MaxGraphEngine.ts:86` — find its mouseDown/mouseUp equivalents (check `@maxgraph/core`'s `SelectionHandler`/`GraphHandler` exports; this may need a short exploration spike of its own inside this task, since the design doc flagged this hook only in outline). Track a `private dragging = false` flag, set `true` on drag-start, `false` (and trigger one final `tier: 'full'` request) on drag-end.

**Step 5: Run the full test suite, not just the new test** — this task touches shared code paths (`setEdgePreset`, the change listener):

```bash
npx vitest run
```

Expected: all previous 94 plus new ones pass.

**Step 6: Commit.**

```bash
git add app/src/engine/DiagramEngine.ts app/src/engine/presets.ts app/src/engine/MaxGraphEngine.ts app/src/ui/Toolbar.tsx app/test/engine.test.ts
git commit -m "Wire avoid-preset edges into MaxGraphEngine via AvoidRouter"
```

---

### Task 8: Manual click-through verification

**Files:** none (verification only)

**Step 1:** Start the dev server.

```bash
cd app
npm run dev
```

**Step 2:** Using the ecc chrome-devtools MCP tools (same pattern as the earlier verification this session): open the app, add two shapes, connect them, switch the edge preset to `'Avoid'`, add a third shape and drag it so it sits between the other two. Take a screenshot before and after the drag. Confirm the edge visibly bends around the dragged shape rather than passing through it.

**Step 3:** Check `list_console_messages` for any worker errors (wasm load failure, `postMessage` structured-clone errors, etc.) — these won't show up in the Vitest suite since no test exercises the real `Worker`.

**Step 4:** Drag the same shape rapidly back and forth a few times — this is the two-tier/staleness path's actual test: confirm the UI doesn't freeze or visibly lag behind the cursor, and that after releasing, the route settles into a "full quality" shape (a beat after release, not immediately — expected given the design).

**Step 5:** If anything fails here, it's real signal the unit tests structurally couldn't catch (worker wiring, wasm loading, bundler asset resolution, actual libavoid behavior in a browser rather than Node) — fix forward in this same task, re-test, don't defer.

**Step 6:** Stop the dev server.

---

### Task 9: Update docs and close out

**Files:**
- Modify: `docs/plans/2026-09-28-libavoid-integration-design.md` (mark implemented, note any deviations found during Task 7/8, e.g. the real `EdgeStyle` constant name or `GraphHandler` API used)
- Modify: `diagram-app-plan.md` (Phase 1 checklist item for live routing)

**Step 1:** Add a short "Implementation notes" section at the end of the design doc capturing anything that turned out different from the plan (expected: the exact `EdgeStyle` no-op constant, the exact `GraphHandler`/`SelectionHandler` drag-lifecycle hook, whether `A.ConnType` needed empirical discovery).

**Step 2:** Run the full suite and typecheck one more time as a final gate.

```bash
cd app
npx vitest run
npx tsc --noEmit
```

**Step 3:** Commit.

```bash
git add docs/plans/2026-09-28-libavoid-integration-design.md diagram-app-plan.md
git commit -m "Update docs: libavoid live routing implemented"
```

**Step 4:** Follow `superpowers:finishing-a-development-branch` to merge `feature/libavoid-routing` back and clean up the worktree.
