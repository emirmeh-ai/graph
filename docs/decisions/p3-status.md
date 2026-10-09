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

## 3b: embed viewer

Date: 2026-10-09. Branch `feature/p3-presentation`.

### What is built

- **Read-only engine.** `MaxGraphEngine({ readOnly: true })` installs no maxGraph plugins (no selection, cell editor, connection, panning or rubber band) and none of the editor's own pan, free-draw or escape handlers. Avoid-preset edges that already carry stored waypoints are left out of the router snapshot, so a file with stored routes never starts the routing worker; an avoid edge with no stored points still routes (iframe page only, see below).
- **`app/src/viewer/`.** `input.ts` (all untrusted input), `viewer.ts` (engine + `AnimationOverlay` + `ScenePlayer` + buttons and keys: previous, next, play/pause, Home, arrows, space), `element.ts` (`<graph-viewer>`), `frame.ts` (iframe page logic), `stubs/elk.ts`. `app/viewer.html` is the iframe page.
- **`<graph-viewer src="" data="" page="" theme="">`** in a shadow root (constructed stylesheet, so a host page's `style-src` does not block it). `data` is the diagram text (cap 1 MiB) and wins over `src`. Methods `play() pause() next() prev()`, property `scene`, event `graph-viewer-error`.
- **iframe page** `viewer.html?src=...&page=&theme=&origin=`. A parent can send `postMessage`: `graph-viewer:load` (`data` or `src`, optional `page`), `graph-viewer:scene` (`index`), `graph-viewer:play`, `graph-viewer:pause`. A message is acted on only when `event.source` is the parent window, `event.origin` is this page's origin or an exact origin listed in `?origin=` (comma-separated, no wildcards, no paths), and the object has exactly an allowed shape (plain object, known type, no extra keys, bounded fields). It posts `graph-viewer:ready` to each listed origin, never with `*`.
- **Second build** `app/vite.viewer.config.ts`, output `app/dist-viewer/` (git-ignored). `npm run build:viewer` runs `--mode lib` (IIFE `graph-viewer.js`, empties the directory) then `--mode page` (`viewer.html`, assets, `sw.js`). The page's CSP is the editor's except `connect-src https: http:` (a diagram can come from any origin whose server allows it by CORS). ELK is replaced by a stub in both passes (otherwise the IIFE inlines its 1.4 MB). The editor, React, jsPDF, mermaid and icon packs are not in either pass.

### Untrusted input

- **Labels** go through the existing `sanitizeLabelHtml` hook inside the engine (tested with `onerror`, `<script>`, `javascript:` in the page HTML).
- **`src`**: http, https or relative only (relative needs an http(s) base); `javascript:`, `data:`, `blob:`, `file:`, `ftp:`, credentials in the URL, control characters, and URLs over 2048 characters are refused before any request. Fetch uses `mode: cors`, `credentials: omit`, `referrerPolicy: no-referrer`, 15 s timeout.
- **Sizes**: file 5 MiB (declared `Content-Length` and the streamed byte count both checked), inline `data` 1 MiB, decompressed page 20 MiB (own capped inflate; the shared `parseDrawioFile` has no cap and is not used), 50,000 cells, DOCTYPE/ENTITY refused in the file and in an inflated page, then `validateModelXml`. Scenes are parsed by the existing capped `parseScenes`.
- Errors show as one text line (`textContent`) plus the `graph-viewer-error` event; the last good diagram stays.

### Size budget (measured first, then set)

| file | raw | gzip -9 |
|---|---|---|
| `graph-viewer.js` (IIFE, measured 2026-10-09) | 585,017 B | **163,462 B** (brotli 134,155) |
| page entry `assets/viewer-*.js` | 586,877 B | 163,618 B |
| `assets/router.worker-*.js` (lazy) | 46,826 B | 18,001 B |
| `assets/libavoid.wasm` (lazy) | 492,029 B | about 184 KB |

**Budget: 188,000 B gzip** (measured plus about 15 percent), asserted in `app/test/viewer-build.test.ts`, which runs both Vite passes into a temp directory on every test run (about 3 s). The worker and wasm are fetched only for a diagram with avoid edges lacking stored waypoints, so they are outside the budget. maxGraph is almost all of the 163 KB.

### Offline after first load

The iframe page registers a Workbox service worker (`autoUpdate`, production only, scope the `dist-viewer/` directory) that precaches `viewer.html`, `graph-viewer.js`, the page script, the router worker and `libavoid.wasm` (content revision kept so a replaced wasm is picked up, as in `p5-wasm-replace.md`); navigation falls back to `viewer.html`. `viewer-build.test.ts` checks that list against the real build output; `viewer-offline.test.ts` (same trap style as `offline.test.ts`) checks that open, play, pause, scene stepping, theme and fit make no request and start no worker, and that `fetch` appears only in `input.ts`. `offline.test.ts` now skips only `viewer/input.ts` in its static scan.

### Not verified

- **Real browser.** Nothing here ran in Chrome: the bundle, the shadow root, the iframe page, the service worker registration and a real offline reload were not exercised. Tests are jsdom plus build-output inspection.
- **Cross-origin worker.** A module worker must be same-origin, so `<graph-viewer>` is built with `routing: false`: edges without stored waypoints are drawn unrouted there. The iframe page routes them (same origin). The IIFE build's worker URL (`document.currentScript` / `baseURI`) is evaluated at call time and would be wrong anyway; a fix needs the engine to take the worker URL as an option.
- The web component cannot be made offline by its own script when the host page is on another origin (a service worker is per origin); only the iframe page, or a host that serves `dist-viewer/` itself, gets that.
- `X-Frame-Options` / `frame-ancestors` for the iframe page is a server header; a `<meta>` CSP cannot set it. Not decided who may embed.
- Touch, keyboard-only use and screen reader of the control bar; reduced motion (starts paused, same as the editor) only by code reading; dark theme by eye.
- Pan and zoom by the reader: a read-only engine has native scrolling only and fits the diagram to the box (a `ResizeObserver` refits); no wheel zoom.
- Large diagrams (cell cap 50,000 was not load-tested for render time).
- Full suite on this tree: 97 of 98 files pass, 1491 of 1492 tests; the one failure is the known `content-colours.test.ts:113`. `tsc -p .` clean.
