# libavoid live-routing integration — design

Date: 2026-09-28. Phase 1 item from `diagram-app-plan.md` ("Orthogonal auto-routing, live re-route while dragging"). Builds on the accepted revised gate in `docs/decisions/p0-libavoid-spike.md`.

## Scope

In scope: a new `'avoid'` edge preset that live-routes around obstacles while dragging, two quality tiers (cheap while dragging, full on settle), off the main thread, with dense meshes degrading rather than freezing the UI.

Out of scope (deferred): manual waypoint pinning/override, a global routing toggle that replaces the preset dropdown, browser-wasm perf re-verification (the spike only measured Node).

## Worker & router lifecycle

One `libavoid-js` `Router` instance per diagram, owned entirely by a Web Worker — the main thread never touches libavoid directly. `AvoidLib.load()` runs once at worker startup.

**Shape/edge mirroring**: the engine keeps a `cellId -> {x,y,w,h}` map synced to the worker on every graph event that could move an obstacle — vertex add/move/resize/delete, edge add/delete/reconnect. Every shape is mirrored, not just the endpoints of avoid-routed edges, since libavoid treats every shape as an obstacle. Messages are batched one per `graph.batchUpdate` transaction, not per micro-edit.

**Two-tier quality**: the worker holds two `RoutingParameter`/`RoutingOption` presets — `cheap` (crossing penalty 0, nudging off) and `full` (defaults). The engine tags each message `tier: 'cheap'` while a vertex-drag is in progress (mouseDown → mouseMove → mouseUp) and `tier: 'full'` once it settles. Switching tiers is just `setRoutingParameter`/`setRoutingOption` before `processTransaction()` — the cheap tier is what Result 2 of the spike measured meeting the 100ms gate on tidy graphs.

**Cancellation & budget**: each `postMessage` carries a monotonic `seq`. libavoid's `processTransaction()` has no yield points, so true mid-computation cancellation isn't possible — instead the main thread drops any response whose `seq` is stale (a newer request superseded it) before applying it. A wall-clock budget wraps the call; past ~600ms (dense mesh, full tier) the worker replies `degraded: true` and the engine falls back to the cheap tier's last-good result instead of blocking further.

## Engine integration & data flow

**New edge preset**: `EdgePreset` gains `'avoid'` alongside `orthogonal | straight | curved`. `EDGE_PRESETS.avoid` sets a style with no maxGraph-side routing (points come from libavoid, maxGraph just draws the polyline through them — the same as today's manual-waypoint edges).

**Engine → worker**: `MaxGraphEngine` gains a lazily-constructed `AvoidRouter` collaborator (only spun up once an `'avoid'`-preset edge exists, so diagrams without one never pay for the worker or the wasm load). It listens to the same `model.addListener(InternalEvent.CHANGE, ...)` hook the engine already uses, filters for moves/resizes/adds/deletes touching tracked cells, and posts a batched update. It also hooks maxGraph's drag lifecycle (`GraphHandler`'s mouse events via the existing plugin) to flag `tier: 'cheap'` mid-drag, `tier: 'full'` on mouseUp.

**Worker → engine**: for each routed `ConnRef` response, the router writes `edge.getGeometry().points = route` inside a `model.beginUpdate()/endUpdate()` — the same path `updateAttributes` already uses — so it becomes one undo step and fires the existing `change` event. This write sets a new `this.routing = true` guard (parallel to the existing `this.loading` guard) so it does not re-trigger the mirror-to-worker sync and loop.

**Fallback**: if the worker fails to load (wasm blocked, older browser) or a route request errors, the edge keeps whatever points it last had (or none — a straight line) and a console warning fires. Routing is additive to geometry, never required for the edge to exist, so failure never blocks editing.

**Persistence**: no change needed to `packages/drawio/export.ts` — it already serializes `geometry.points` as `<Array as="points">`. A saved `.drawio` file with avoid-routed edges opens in draw.io as a normal polyline edge — correctly losing the live re-route behavior there, since draw.io has no libavoid.

## Testing & file layout

Workers don't exist under Vitest/jsdom by default. Fix: extract all libavoid calls into a plain module with no `postMessage`, just `route(shapes, edges, tier): Route[]`, matching the pattern the existing spike already proved out. The worker is a thin `onmessage → core.route(...) → postMessage` wrapper around it. Tests exercise the plain module directly in Node; the worker wrapper gets one thin contract test (postMessage shape only, not the routing logic again).

Test fixtures: reuse `spikes/fixtures/perf-local.txt` / `perf-random.txt` shapes for a "routes without throwing" test at both tiers, plus a small hand-built 3-shape case asserting the route actually avoids the obstacle (regression anchor, not perf).

```
app/src/engine/avoid/
  core.ts          — pure libavoid wrapper: route(shapes, edges, tier) -> Map<edgeId, Point[]>
  router.worker.ts — postMessage wrapper around core.ts
  AvoidRouter.ts   — main-thread collaborator: owns worker, batching, seq/staleness, tier tracking
```

`MaxGraphEngine` gets one new private field (`avoidRouter?: AvoidRouter`, lazy) and a handful of call sites into existing listener/plugin hooks — no change to the `DiagramEngine` interface except the `EdgePreset` union.

## Rollout order

1. `core.ts` + tests (pure, no worker, fastest feedback).
2. `router.worker.ts` + contract test.
3. `AvoidRouter.ts` wired into `MaxGraphEngine`.
4. Manual click-through in the running app (drag a shape across an avoid-routed edge, watch it re-route).
5. Add `libavoid-js` to `app/package.json` (currently spikes-only).

## Implementation notes

Status: implemented on branch `feature/libavoid-routing`. Routes update on drop; live preview while dragging is NOT working yet (see Known gap). Deviations from the design above:

- **Edge marker**: avoid-routed edges are marked with a `libavoid=1` style entry; the engine detects them by that marker rather than by preset alone.
- **Coordinates**: the engine sends the worker a snapshot of shapes in absolute coordinates on each request, not incremental diffs.
- **Containers**: container vertices are excluded from the obstacle set (they would otherwise enclose and block their children).
- **Endpoints**: libavoid returns full polylines including endpoints; only the interior bend points are stored (`slice(1,-1)`), since maxGraph draws the terminals itself.
- **Undo**: route writes happen outside the undo history (a route is derived data, not a user edit), tracked in `routedEdges`; `clearOrphanedRoutes` clears stale route points when an undo leaves an edge without a valid route.
- **Dedupe**: `lastRequestKey` skips requests identical to the previous one; it is reset whenever routes are invalidated.
- **Worker lifecycle**: the worker is respawned after a crash; after repeated failures the router sets `gaveUp` (sticky) and edges keep their last points.
- **Protocol**: the worker response carries an `error?: true` field so failures are distinguishable from empty routes.
- **Drag hooks**: `SelectionHandler.start` and `SelectionHandler.reset` are wrapped to track drag begin/end for the tier logic.
- **shapeBufferDistance = 10**: found necessary during the browser check; without it routes hugged shape borders.
- **Pin placement**: connection pins sit at shape centres, so routes pass over the tops of shapes rather than attaching at the border.
- **ConnType**: `A.ConnType` is missing from the `.d.ts` and was confirmed at runtime, as the spike suggested; no other empirical discovery was needed.
- **Node detection**: the Node-vs-browser wasm load path is chosen via `process.versions` so the same core runs under Vitest and in the browser.

### KNOWN GAP: no live preview during drag

maxGraph's SelectionHandler moves a preview and does not change the model until mouse-up, so the mirror never sees intermediate positions. The cheap tier therefore never fires; routes update on drop only, at full quality. Follow-up: route from `CellState` (the live preview geometry) during the drag.
