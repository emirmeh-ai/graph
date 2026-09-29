# Phase 1: performance above 300 shapes

Date: 2026-09-29. Branch `feature/phase-close`.

## Method

- **Diagrams.** A generated tidy grid of N shapes (80x40 on a 160x120 pitch). Each diagram has about 1.2N avoid edges: right neighbour, diagonal (bends), skip-one (detours around a shape) and down links. It is loaded through the Open button. The generator is `zgen.mjs` in the session scratchpad.
- **Browser.** Real Chrome (installed) through Playwright with real mouse events, at 1600x1000 and zoom 100%.
- **Before.** A `git archive` of the branch before this change, served from a second Vite dev server.
- **Drag.** A single shape is dragged 80x60 px into a gap between shapes, over 41 mouse moves 16 ms apart. Then the mouse is released. A second drag and drop of another shape shows the steady state.
- **What was measured:**
  - **Load:** time until the first full route response arrives.
  - **Per move:** main-thread time per mousemove. This is the time from pointer-event dispatch until a posted message runs, plus CDP `TaskDuration` per move.
  - **rAF:** frame intervals during the drag.
  - **Worker:** worker round trip per preview request, taken from a `Worker` wrapper.
  - **Drop:** mouse-up until the full response lands.
  - **Heap:** CDP `JSHeapUsedSize`.
  - **Profiles:** CDP CPU profiles for attribution.
- **Numbers.** Each cell below is the median of two runs. Noise between runs was about 10-20%, and more while another agent used the machine.

## Results

| N shapes / edges | | load (routes on screen) | preview round trip | previews per 41 moves | dispatch per move p95 | task per move | rAF p95 | drop, first | drop, second | heap |
|---|---|---|---|---|---|---|---|---|---|---|
| 300 / 363 | before | 0.5-1.2 s | 105 ms (max 209) | 13 | 5.5 ms | 6.2 ms | 16.8 ms | 150 ms | 147 ms | 17-20 MB |
| | after | 0.4 s | **3 ms** | 14 | 5.8 ms | 5.4 ms | 16.8 ms | 150 ms | 145 ms | 16-21 MB |
| 600 / 728 | before | 1.7-2.0 s | 770 ms (max 1.1 s) | 2 | 10.9 ms | 7.8 ms | 16.8 ms | 0.75-1.2 s | 1.1-1.3 s | 20-21 MB |
| | after | 1.2 s | **6 ms** | 14 | 9.8 ms | 9.0 ms | 16.9 ms | **0.2 s** | **0.2 s** | 20 MB |
| 1000 / 1252 | before | 6.2 s | never (0 of 1 during the drag) | 0 | 17.7 ms | 10.6 ms | 16.8 ms | 4.6 s | 5.6 s | 25-30 MB |
| | after | 3.7 s | **10 ms** | 14 | 16.3 ms | 14.0 ms | 16.9 ms | **0.5-0.7 s** | **0.6-0.7 s** | 25-35 MB |

Control without avoid edges (plain edges, same grid): dispatch p95 was 0.9 ms at 300 and 17.6-32.7 ms at 1000. The 1000-shape per-move cost is maxGraph's own drag: it runs a whole-view `validate()` and a `getCellAt` hit test on every move, and the browser has to paint a 16k-node SVG. With the change, the avoid preview adds little on top of that, and the preview is now actually live.

Before, the snapshot plus `JSON.stringify` dedupe cost about 0.5 ms per move at 1000 shapes (profile: `snapshotForRouter` + `requestPreviewRoutes`, inclusive). It was never the bottleneck. The worker was the bottleneck: each cheap request re-routed the whole diagram, twice.

## What changed

1. **Tier writes only on change** (`avoid/core.ts`). libavoid treats any routing-parameter or option write as "settings changed" and re-routes every connector on the next transaction. `route()` wrote them on every request, so each drag frame routed the whole diagram twice. Node bench, one moved shape among 1000: 1.3 s before, 0.6 s after. Settings are now also applied before the sync (`avoid/handler.ts`), so a tier switch routes once.
2. **Local-neighbourhood previews** (`avoid/neighbourhood.ts`, `LOCAL_PREVIEW_MIN_SHAPES = 150`). From 150 routed shapes up, the drag index is built once per drag. It holds absolute shapes and the current route points of the avoid edges. Each mouse move then sends only this set:
   - the dragged shapes, shifted;
   - every edge attached to them;
   - every other edge whose current route passes within 100 px of the swept box;
   - the shapes within 100 px of all that.

   The dedupe key is `local:<drag>:<dx>,<dy>`: there is no whole-graph walk or stringify per move. The worker routes these on a second libavoid router (`scope: 'local'`), so the whole-diagram router keeps its state. A drop still routes the whole diagram. Below 150 shapes, previews stay whole-graph, as before.
3. **One validate per preview response** (`MaxGraphEngine.applyPreviewRoutes`). Only edges whose preview route changed are invalidated, and the frame re-run lays them out. Before, a second whole-view `validate()` ran for every response. When nothing changed, nothing is done.
4. **Automatic degrade** (`avoid/handler.ts`; this is the revised gate's "dense meshes degrade to cheap mode automatically"). Once a whole-diagram full-quality route takes longer than 600 ms, later full requests use the cheap settings (no crossing penalty, no nudging) and are reported as `degraded`. This lasts until the diagram shrinks below half that size. Full quality costs about 0.17 s per moved shape at 300 shapes, about 0.8 s at 600 and 2.1-2.3 s at 1000 (Node bench). Cheap costs 0.23 s at 600 and 0.58 s at 1000. The 300-shape grid stays at full quality; the 600 and 1000 grids degrade after their first load.

## Against the revised gate

- **"Tidy 200/300: drag re-route under 100 ms in cheap mode":** met at 300, 600 and 1000. The preview round trip is 3-10 ms.
- **"Full-quality settle under 500 ms off the main thread":** met at 300 (about 150 ms per drop). Above that, drops degrade, and settle takes 0.2 s at 600 and about 0.6 s at 1000.
- **Drag frames:** rAF p95 was 16.8-16.9 ms at every size, with no frame over 33 ms in the final runs. Per-move main-thread p95 is under 16 ms up to 600 and about 16 ms at 1000, which is the same as the plain-edge control. That is maxGraph's cost, not routing.

## Known limits

- **First load of a large diagram routes once at full quality** before the degrade applies: about 2.8 s of worker time at 1000 shapes. The UI stays responsive, and edges show their saved or straight routes until the response lands.
- **Preview accuracy.** Neighbourhood previews do not see obstacles or crossings outside the neighbourhood, so a preview route can differ from the route that lands on the drop.
- **Worst case.** One very long edge that passes the dragged shape widens the neighbourhood along its whole length. In the worst case that is the whole diagram, which is still correct but slower.
- **Not measured:** zoomed-out views, meshes denser than the tidy grid, and memory over long sessions. Heap stayed at 16-35 MB.
