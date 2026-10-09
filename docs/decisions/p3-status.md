# Phase 3: status

Branch `feature/p3-presentation` (not merged). This file is written section by section as work packages land.

## 3c-1 Frame source (`app/src/export/frames.ts`)

`createFrameSource({ svg, overlayRoot, overlay, clock, width, height })` rasterises the engine's SVG export once (no overlay), then `renderFrame(t)` sets the clock, lets the live `AnimationOverlay` draw time `t`, reads the result back from the overlay's SVG group, paints it with direct canvas calls over a copy of the static raster and returns an `ImageBitmap`. The overlay stays the single source of truth, so a frame cannot differ from the screen at the same time. The clock is paused while the source lives and restored by `dispose()`.

Decision: the plan's fallback (static raster once, overlay redrawn per frame) is the design, not a fallback after failure; the measurements below show per-frame full-SVG rasterisation is 5 to 100 times slower and scales with diagram size, while the overlay path scales only with particle count.

`SvgExport` gained an optional `view: { scale, x, y }` (set by `MaxGraphEngine.exportSvg`): a view-space overlay point `(px, py)` lands at `((px + x) / scale, (py + y) / scale)` in SVG px. The frame source uses it to place the overlay.

### Verified

Real Chrome (headless, this machine, software rendering, vite dev server), 1920x1080 frames, flows added to every edge (particle on all, a dash flow on every third):

| fixture | edges | dots + dashes at t=1 | full SVG per frame (decode + draw + bitmap), median / p95 | overlay-only `renderFrame`, median / p95 | 300 frames total |
|---|---|---|---|---|---|
| cloud-aws | 4 | 32 + 4 | 14.0 / 18.3 ms | 0.3 / 0.9 ms | 131 ms |
| network-campus | 21 | 102 + 15 | 28.7 / 36.1 ms | 0.8 / 1.6 ms | 260 ms |
| network-datacenter | 48 | 636 + 32 | 15.1 / 23.5 ms | 3.1 / 4.3 ms | 924 ms |

- 10 s at 30 fps is 300 frames: under 1 s of frame production for the largest diagram here, so almost all of the 60 s budget is left for encoding. Setup (one SVG decode and raster) took 6 to 9 ms.
- The full-SVG route was also measured without the overlay (it would still have to inject particles into the SVG), so its real per-frame cost is higher than shown. Drawing an already decoded SVG image repeatedly costs about 0.2 ms median, but that decode is at the SVG's own size, so it does not show the cost of a resolution change.
- Fonts and CSS: the engine's SVG export uses plain `<text>` in Arial/Helvetica with no `foreignObject`, so nothing depends on page CSS; the rasterised frame looks like the existing PNG export. Looked at the datacenter frame by eye: shapes, labels, arrowheads and the overlay line up.
- Determinism: `renderFrame(2.5)`, then another time, then `renderFrame(2.5)` again gave identical pixel hashes on all three fixtures (hash of every 7th byte of the RGBA data).
- Unit tests (`app/test/export-frames.test.ts`, jsdom, recording canvas): overlay state of a frame equals the live overlay's state at the same t whatever was drawn before; state moves with t and matches an independent DOM read; the same t twice records the identical canvas call log; the clock is paused and restored; absurd sizes are rejected; placement maths with a view offset and letterboxing.

### Failed / found

- **Pre-existing bug in `exportSvg` with a non-zero view translate.** After `zoomFit` or `zoomIn` (view translate about (390, 404) here) the exported SVG has its content shifted and cropped: the datacenter export at fit put the first shape 85 px off, and the leaf row fell outside the viewBox. At zoom reset (translate 0) the export is right. Measured: spine-1 expected x 122.2 got 207.3 at fit; expected 146.6 got 196.3 after one zoom in; the offset is neither constant nor linear in scale. This would also hit PNG, SVG and PDF export of a fitted or zoomed view. Not fixed here (cause not found in the time box). The frame source inherits it, so the export dialog (3c-4) must either fix `exportSvg` or export with the view at translate 0 and restore it. The measurements above were taken at zoom reset for that reason.
- Dots clipped around labels (`applyLabelClip` in the live overlay) are not clipped in frames: the canvas painter draws dots over label pills. Minor visual difference, not done.
- Dash flows are drawn with `Path2D(d)` per frame; a dash-heavy diagram was not stress tested beyond 32 dashes.

### Not checked

- Target hardware (still undefined in P0, see `p2-status.md`); these are one machine's numbers, headless, and the GPU path of a headed Chrome was not measured.
- Speed text on dots (`--font-mono`) in a frame: no fixture with link speed was run; the font is read from the page's `--font-mono` and falls back to `monospace`. The Tauri and Docker builds were not tried.
- Dark theme (the export is light-only by design; the frame background defaults to white).
- Firefox and Safari (`OffscreenCanvas`, `Path2D` and `createImageBitmap` from a canvas are used; a `<canvas>` element is the fallback when `OffscreenCanvas` is missing, untested).
- Memory with 300 live `ImageBitmap`s: the benchmark closed each frame; the encoder (3c-2) must do the same.
- Causal mode and scene filters in frames (they go through the same overlay, but no test covers them).
- Full-suite status: `npm run typecheck` clean. `npx vitest run` in `app/` on this tree: 165 failures in 13 files, all outside this work (React UI mounts fail with `act is not a function`, plus `content-colours.test.ts` expecting `#000000` and getting `#0f141c`). Other agents have uncommitted edits to `App.tsx`, `Toolbar.tsx`, `Inspector.tsx` and `overlay.ts` in the same tree, and the suite was not compared against a clean checkout. The new frame tests and `export-svg.test.ts` pass.
