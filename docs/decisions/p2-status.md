# Phase 2: animation status

Date: 2026-09-30. Branch `feature/p2-animation` (not merged).

## What is built

- **Flow model** (`app/src/anim/flows.ts`). A flow is one edge attribute `anim_flow_<id>` holding `color=#rrggbb;speed=<px/s>;dir=forward|reverse|both;style=particle|dash;offset=<s>`. Up to 8 per edge. Bad parts fall back to defaults. The early fixtures' single-flow attributes (`anim_speed` multiplier of 80 px/s, `anim_color`, `anim_direction`/`anim_dir`) are read as a flow with id `legacy` and are replaced by an `anim_flow_<n>` attribute only when that flow is edited in the UI.
- **Clock** (`clock.ts`). One `TimelineClock`: play, pause, seek, `tick(now)`. It notifies subscribers; the overlay runs one requestAnimationFrame loop only while playing or when something changed.
- **Sampler** (`sampler.ts`). Each route is sampled once into a table (4 px step) from `getPointAtLength`; per-frame lookups have no DOM calls. Particles are a pure function of time, so scrubbing back gives the same frame.
- **Engine hooks.** `DiagramEngine.edgePaths()` (the stroke `d` from each edge's shape node, view coordinates), `overlayHost()` (maxGraph's overlay pane), and a `geometry` event fired after every `view.validate()`. Routes from the avoid worker arrive as model changes, so they raise the same event.
- **Overlay** (`overlay.ts`). One SVG group with a pooled circle per particle and one or two dashed paths per dash flow. It re-samples only when an edge's `d` changed.
- **UI** (`AnimationBar.tsx`). Play/pause, rewind, 60 s scrub bar, and a flow editor for the selected connector (colour from a palette, speed, direction, style, start offset, add, remove). Every edit is one undo step through `updateAttributes`.
- **Colours** (`palette.ts`, `contrast.ts`). Six colours, each at least 3:1 against the light (`#ffffff`) and dark (`#111827`) canvas, enforced by a test.
- A non-production build sets `window.__graph = { engine, clock }` for browser checks.

## Verified

- 420 tests pass and `tsc` is clean (unit tests for the model, clock, sampler, contrast, legacy attributes, and the overlay with a fake engine; the new fixture `fixtures/animated-flows-multi.drawio` runs through the existing round-trip test, which checks it with `semanticDiff`).
- Real Chrome (headless, 60 Hz), 1920x889 page, flows loaded through `engine.load`, played for 3 s:

  | flows | particles drawn | frame median | p95 | max | frames over 20 ms |
  |---|---|---|---|---|---|
  | 12 | 93 | 16.7 ms | 16.8 | 16.9 | 0 |
  | 30 | 268 | 16.7 ms | 16.8 | 17.0 | 0 |
  | 100 | 900 | 16.7 ms | 16.8 | 16.8 | 0 |

- After the review fixes (below), same page, 4 s each: 100 forward flows (700 particles) 0 frames over 20 ms; 30 and 10 flows in both directions (420 and 140 particles) 0; **100 flows in both directions (1400 particles): p95 33 ms, 29 of 211 frames over 20 ms.** So the load that holds 60fps here is up to roughly 1000 particles drawn at once; the exit criterion (10+ flows) is met with a wide margin, and the limit is per-frame SVG attribute writes on the circles. A canvas overlay would raise it if ever needed.
- A hostile file (one edge to a vertex at x=100,000,000) loads and plays without a freeze: the sample table is capped at 4096 points, a flow draws at most 200 particles per direction, and all flows together at most 3000.
- Edits during playback, in Chrome: adding a flow, removing a flow, deleting the edge's target (removes the edge), undo, zoom (routes change), pause, scrub. The overlay followed each one and the clock kept running or held its value as expected.

## Review

`ecc:typescript-reviewer` read the diff (it ran no tests). Fixed: untrusted path length (caps above), a clock jump after a hidden tab (a tick advances at most 100 ms), a rescan of all cells on every router-derived change, dot visibility written every frame, `legacy` accepted as a stored flow id, the debug hook not removed on unmount, and an unguarded `getPointAtLength`. Not changed: per-frame array allocation in `particleDistances` (no drops at the measured loads). The hook stays gated on `MODE !== 'production'` because `import.meta.env.DEV` was false under this machine's dev server.

## Not verified

- **Target hardware.** P0 gives no concrete definition (searched the plan and `docs/decisions`). The numbers above are this machine only, and rAF at the display rate shows no dropped frames but not how much headroom is left.
- **draw.io round trip.** Covered by the `semanticDiff` test and no human GUI check, the same open item as Phase 1. draw.io shows `anim_*` as plain custom properties and ignores them.
- Dark theme by eye: the green (#15803d) is dim on the dark canvas though it passes 3:1.
- Jump-connector and curved-edge paths were sampled from the DOM path; a curved and a hopped edge were only checked in the browser numbers above, not by pixel comparison.
- Export: PNG, SVG and PDF are built from the model, so the overlay is not in them (animation is not exported; that is Phase 3).
- Keyboard use, screen reader and touch of the new bar.
- Multi-page files: only the open page is animated, as with the schedule.
