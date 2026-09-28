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
