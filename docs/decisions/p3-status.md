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

- **Pre-existing bug in `exportSvg` under zoom: FIXED in 3c (commit "Fix exportSvg shift under zoom").** The original note (content shifted and cropped after `zoomFit` / `zoomIn`) blamed the view translate; that was wrong. Root cause: maxGraph shapes call `canvas.scale(view.scale)` and paint in unscaled units, and `SvgCanvas2D` applies its translate before that scale (`(x + dx) * scale`), so the translate given in output pixels was multiplied by the view scale. Any view scale other than 1 shifted the content (at scale 1 it was exact, which is why zoom reset looked right). Fix: pass the translate divided by the scale. `export-svg.test.ts` exports at six scale/translate pairs and checks position and containment in the viewBox. It affected SVG, PNG and PDF export of a zoomed view too; the `view` field the frame source uses was already right.
- Dots clipped around labels (`applyLabelClip` in the live overlay) were not clipped in frames. FIXED in the review round (see "Review fixes" below).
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

- **Real browser.** (Superseded: see "Chrome check" below.) When this section was written nothing had run in Chrome; tests were jsdom plus build-output inspection.
- **Cross-origin worker.** A module worker must be same-origin with the page that creates it. Originally `<graph-viewer>` ran with `routing: false`; the review round added the worker URL option (see "Review fixes" F). A script served from another origin than the host page still cannot route: its edges stay unrouted (the iframe page routes them).
- The web component cannot be made offline by its own script when the host page is on another origin (a service worker is per origin); only the iframe page, or a host that serves `dist-viewer/` itself, gets that.
- `X-Frame-Options` / `frame-ancestors` for the iframe page is a server header; a `<meta>` CSP cannot set it. `docker/nginx.conf` now has a `/viewer/` location for it (see "Review fixes" G); who may embed is the operator's list, default same-origin only.
- Touch, keyboard-only use and screen reader of the control bar; reduced motion (starts paused, same as the editor) only by code reading; dark theme by eye.
- Pan and zoom by the reader: a read-only engine has native scrolling only and fits the diagram to the box (a `ResizeObserver` refits); no wheel zoom.
- Large diagrams (cell cap 50,000 was not load-tested for render time).
- Full suite on this tree: 97 of 98 files pass, 1491 of 1492 tests; the one failure is the known `content-colours.test.ts:113`. `tsc -p .` clean.

## 3c-2 to 3c-5 Video, GIF, dialog (`app/src/export/*`, `app/src/ui/ExportDialog.tsx`)

### What was built

- `webm.ts`: own WebM muxer (EBML header, Info with duration, one track, a cluster per key frame, Cues). `video.ts`: `encodeWebm` (WebCodecs `VideoEncoder`, VP9 (level chosen by size, see Review fixes C), VP8 when VP9 is not offered, key frame every 2 s, queue depth 4, every `ImageBitmap` and `VideoFrame` closed in `finally`), `recordWithMediaRecorder` (real-time canvas capture, used when WebCodecs is missing or has no codec for the size), `encodeVideo` (picks one).
- `gif.ts` + `gif.worker.ts` + `gifExport.ts` + `gifProtocol.ts`: own GIF89a encoder in a worker, frames as transferred `ArrayBuffer`s, at most 2 frames in flight. 255-colour global palette from median cut over 8 sample frames (sqrt-weighted histogram so a white background does not crowd out the small coloured dots; palette entries are averages of true pixels, so flat colours stay exact), Floyd-Steinberg dither, delta frames (cropped to the changed box, unchanged pixels the transparent index 255, disposal "leave"), delays spread so the clip keeps its length (3,3,4 at 30 fps), NETSCAPE loop. Cap 50 fps in the encoder; the dialog offers 10, 15, 24, 30.
- `animationExport.ts`: ties engine, overlay, clock, frame source and encoder together; `outputSize` (the resolution names a 16:9 box; frame shape "fit to the diagram" or "16:9 with margins"; even sizes; longest side 4096).
- `ExportDialog.tsx`, opened from the Export menu entry "Animation (WebM or GIF)...": format, frame rate, resolution, frame shape, start, length, frame and size summary, GIF-size warning above 20 MB (estimate 0.01 to 0.06 bytes per pixel-frame, calibrated on the measurements below), `<progress>`, Cancel and Esc (stop a running export; close when idle), focus moved into the dialog, kept inside it (Tab trap) and returned to the Export button. Toolbar changes: one menu item, an optional `anim` prop, one dialog mount. `App.tsx` passes `anim`, and the dev-only `window.__graph` now also carries `overlay`.
- `EditorController.saveAnimation(blob, ext, mime)` downloads next to the other exports, named after the document.

### Decisions

- **No MP4.** Both published muxers (webm-muxer 5.1.4, mp4-muxer 5.2.2, MIT) are deprecated in favour of mediabunny (MPL-2.0, not allowed here) and weigh 150 to 156 kB unpacked. A WebM writer for one silent track is about 200 lines, so it is our own code. MP4/H.264 would also need the encoder's avcC description and a sample table; not done. WebM plays in Chrome, Firefox, Edge and VLC; Safari and PowerPoint want MP4 (open item). The MediaRecorder fallback saves MP4 when that is all the browser can record.
- **No GIF dependency.** gifenc 1.0.3 (MIT, 172 kB unpacked) was the candidate; an own encoder gives the shared palette and delta frames we need and leaves the dependency list unchanged. **Licences: no dependency was added, so nothing new to record; the candidates checked (webm-muxer, mp4-muxer, gifenc) are all MIT.** The LZW code follows the usual GIF scheme (table reset at 4096, as omggif does); it is round-trip tested against an independent decoder in the tests.
- Bitrate 0.08 bits per pixel per frame, clamped 1 to 40 Mbit/s (1080p30 about 5 Mbit/s).

### Verified

Unit tests (jsdom, vitest): `export-encoders.test.ts` (LZW round trip at 700 lengths and table-filling input; GIF frames equal the source for flat colours; delta crop and transparency; gradient dithering error; a 4-pixel colour next to 9996 white pixels stays in the palette; WebM structure parsed back: header, ids, a cluster per key frame, cue offsets equal cluster positions, duration, key flags) and `export-animation.test.ts` (WebCodecs stand-in: frame times, key frames, timestamps, VP9 to VP8 fallback, no-encoder and no-WebCodecs errors, encoder error, cancel mid-run, pre-aborted signal, every bitmap and frame closed; GIF through the real worker module in-process: output frames equal the rendered frames, delays sum to the clip, cancel terminates the worker and closes bitmaps, worker error surfaces; output size maths). Frame parity at the overlay level stays in `export-frames.test.ts`.

Real Chrome (headless, system Chrome 154, vite dev on port 5184, this machine, software rendering). Fixture network-datacenter with flows on every edge (a dash flow on every third), view at zoom-fit (so this also ran through the exportSvg fix), 1920 x 1080 frames ("16:9 with margins"):

| export | time | file | notes |
|---|---|---|---|
| WebM, 10 s, 30 fps, 1080p (300 frames) | **6.0 s** (target 60 s) | 6.1 MB | `<video>` reads 1920 x 1080, duration 10 |
| WebM, same, network-campus | 5.5 s | 4.9 MB | |
| GIF, 10 s, 15 fps, 720p (150 frames) | 4.4 s | 2.9 MB | campus 4.1 s, 1.9 MB |
| GIF, 10 s, 30 fps, 1080p (300 frames) | 13.9 s | 8.5 MB | |

With "fit to the diagram" the datacenter frame at 1080p is 1920 x 436 (a very wide diagram), which is cheaper still. All exports are far inside the 60 s target here; the P0 hardware definition is still missing (see `p2-status.md`), so this is one machine only.

Browser pixel parity (480p wide frame, 20 fps, t = 2.5 s): the decoded GIF frame 25 (via `ImageDecoder`) against `renderFrame(2.5)`: mean absolute difference 0.06 per channel and no pixel off by more than 120 in channel sum, against 2.6 and 10,715 pixels for the frame at t = 0. The WebM frame at 2.5 s (lossy VP9) against `renderFrame` at 2.3, 2.4, 2.45, 2.5, 2.55, 2.6, 2.7: 3.25, 3.66, 3.45, **2.50**, 3.46, 3.74, 3.26, so the video frame is the one for t = 2.5.

Dialog in Chrome (Playwright script, scratchpad): opens from the Export menu with focus on the Format select; GIF at 1080p, 30 fps, 60 s showed the size warning; a 20 s GIF export showed progress (45 of 600 after 1.5 s) with focus on "Cancel export"; Esc cancelled the run and left the dialog open and idle; a 2 s 480p WebM export downloaded `Untitled.webm` (249 kB) and closed the dialog; Esc on the idle dialog closed it and focus returned to the Export button. No console errors.

### Not checked

- No human compared a zoomed PNG or PDF export by eye after the exportSvg fix (unit tests and the Chrome runs above only).
- The GIF-size estimate was recalibrated after the dialog check (0.05 to 0.35 down to 0.01 to 0.06 bytes per pixel-frame, from 0.014 to 0.029 measured); the new warning thresholds were checked in the unit test but not looked at in the browser again.
- Playback of the WebM outside Chrome (Firefox, VLC, Safari, PowerPoint) and of the GIF in other viewers. The WebM was only parsed by Chrome and the tests' EBML reader.
- The `MediaRecorder` fallback: written, never run (Chrome has WebCodecs).
- Memory: not measured. The WebM path keeps all encoded chunks until the file is made (about 75 MB for 120 s at 5 Mbit/s); the GIF path holds 2 buffers plus the previous frame.
- Causal mode, scenes and layer filters in exported frames (same overlay path, no test); the time range is typed in, not taken from a causal cycle or a scene.
- Tauri and Docker builds, the production build (CSP `worker-src 'self' blob:` should allow the GIF worker; not run), headed Chrome with a GPU, screen reader behaviour of the dialog (roles, labels, `<progress>` and live region are in place).

## Review fixes (2026-10-09)

One commit per group on `feature/p3-presentation`. Each finding was re-read in the code before changing it.

- **A. Export frames** (`frames.ts`, `animationExport.ts`, `overlay.ts`, `MaxGraphEngine.exportSvg`). Confirmed: `readOverlayState` also read the `<path>` inside the overlay's `<clipPath data-label-clip>` and painted it as a dash (a huge even-odd path with a 3 px stroke: the black box round label pills). It now skips anything inside a `clipPath`, reads from the overlay group only (not the speed-badge group when handed the host), and carries the clip path data in `OverlayState.clip`; `paintOverlay` replays it with `ctx.clip(path, 'evenodd')` after the placement transform, so dots and speed texts hide under label pills like on screen. Double drawing confirmed: `exportSvg` drew the static speed badge on every edge with a speed while the overlay drew the same text on the particles. `exportSvg(margin, { skipBadge })` leaves the badge out for edges where `AnimationOverlay.drawsSpeedText(id)` is true (speed text plus a particle flow; dash-only flows draw no text, so their badge stays). The static PNG/SVG export is unchanged. Tests: edge label clip (state and `.clip(...)` call), `drawsSpeedText`.
- **B. Presentation** (`Presentation.tsx`). Space/Enter with focus inside the controls group are left to the focused button (no `preventDefault`, no blur, no step); Escape and the other keys stay global. A `closed` flag makes a late `requestFullscreen` resolution call `exitFullscreen`. `zoomFit` now runs from a `requestAnimationFrame` after a `ResizeObserver` callback on the page, window `resize`, fullscreen entry, fullscreen exit and a refused request. New `presentation.test.ts` (jsdom, fake engine).
- **C. Video, GIF, animation export.** `encodeWebm`: the wait for `dequeue` and the final `flush` race against the encoder's error callback and the abort signal (before: a dead encoder hung the loop and Cancel was ignored). `recordWithMediaRecorder`: `onerror` sets a failure flag checked each frame and the `stopped` promise is observed (no unhandled rejection). VP9 codec string by size and bitrate (`vp9Codec`; before: level 1.0 for everything, now 1080p is `vp09.00.40.08`). `outputSize` throws for zero, negative and NaN sizes and resolutions; frames are capped at 8,388,608 pixels. `WebmMuxer` (`maxBytes`) and `GifEncoder` (`maxBytes`) throw past 512 MB. `exportAnimation` checks the abort signal before and after `createFrameSource`; `FrameSource.dispose` shrinks both canvases to 0 x 0, is idempotent and survives a gone overlay; the GIF readback canvas is released. Tests: stuck-encoder error, stuck-encoder cancel, recorder error without unhandled rejection, level table, budgets, size guards, canvases disposed on abort.
- **D. Export dialog.** The diagram size is read once on open (`useState` initialiser) instead of `exportSvg()` per keystroke (it flips the theme and lays everything out). Escape and Tab are handled on `window` (capture) while the dialog is mounted, so they work when focus is on the body. Progress is announced in the status region at every quarter, not every frame; the problem text is an `aria-live="polite"` paragraph (a failed export keeps `role="alert"`). A diagram without a usable size disables Export. New `export-dialog.test.ts`.
- **E. Sanitizer, scenes.** Confirmed: a CSS escape such as `u\72l(...)` passed the style filter (the regex saw no `url(`). A style declaration is now dropped if it contains a backslash or, after removing comments, matches `url(`, `image(`/`image-set(`, `src(`, `element(`, `cross-fade(`, `expression(`, `@import`, `javascript:`, `-moz-binding` or `behavior:`. Ordinary styles such as gradients are kept. Scene names also lose bidi controls and zero-width characters; `<` and `>` handling is unchanged. Tests include the bypass payloads (escapes of several forms, comments splitting a name, an escaped `expression`, image-set).
- **F. Viewer routing.** `MaxGraphEngine({ avoidWorkerUrl })` builds the module worker from an explicit URL. `<graph-viewer>` resolves it with `resolveWorkerUrl` (`input.ts`): the `worker-src` attribute (read when the element connects), else `assets/router.worker.js` beside the script (the script URL is captured at load from `document.currentScript`). It must be http(s), same origin as the document and free of credentials, else the element runs with `routing: false` as before. For the derived path to work the viewer build now gives the worker a stable name (`assets/router.worker.js`, was hashed); the service worker keeps a content revision for it. `libavoid.wasm` is found beside the worker file, so a separate `wasm-src` attribute was not added (it would need a worker protocol change). `readOnly` engines also call `graph.setEnabled(false)`; the viewer tests stay green. `readCapped` with no body: refuses a declared length (nothing to stream and bound), measures the text in bytes otherwise. Size: `graph-viewer.js` measured 164,119 B gzip in the build test (was 163,462); budget 188,000 B unchanged.
- **G. nginx** (`docker/nginx.conf`). A `location ^~ /viewer/` carries its own full header set: CSP with `connect-src https: http:` and `frame-ancestors $graph_viewer_frame_ancestors`, no `X-Frame-Options`. The variable comes from a `map` at the top of the file whose default is `'self'` (no weakening); edit that one line, or use the image's envsubst templates, to list embedding origins. `graph-viewer.js` also gets `Access-Control-Allow-Origin: *`. Cache rules for `/viewer/...` are in the cache map; `.wasm` gets its type in a nested location. The editor's headers are untouched. The Docker image does not build or copy `dist-viewer/` yet (a comment names the `COPY` line). **Not run: there is no nginx or Docker here, so `nginx -t` and the real headers were not checked.**

### Not verified in the review round

A real browser for A (the clip replay is tested with a recording canvas only), B (fullscreen and the resize observer were exercised with stubs), the worker address in a real host page (jsdom has an opaque origin, so the element test covers only the refusal path; the positive path is `resolveWorkerUrl` plus the engine test), and the nginx file.

## Chrome check (2026-10-09)

Run by hand in a visible Chrome through the chrome-devtools tools (not a script), against the vite dev server (editor) and a static server of a fresh `npm run build:viewer` (viewer), on this machine. After the review fixes, branch `feature/p3-presentation`.

| Check | Result |
|---|---|
| Presentation: three scenes added in the Scenes tab, Present | Passed. Editor chrome hidden, control bar "1 / 3 Scene 1", fullscreen entered. |
| Keys | Passed. Right then Space went 1 to 3 (one step each, no double step). Home returned to scene 1. Tab moved focus to Next, Enter stepped once (to scene 2). Tab to Exit, Space left the show, fullscreen closed, editor restored. |
| Viewer iframe `viewer.html?src=` | Passed. Campus fixture renders, no console messages. `src=javascript:...` and `src=data:...` refused with "src must be an http or https URL". |
| `<graph-viewer>` same origin, avoid edges without waypoints | Passed. `assets/router.worker.js` requested; both edges route around a blocking shape. |
| `<graph-viewer>` script from another origin | Passed as designed. No worker, edges drawn straight, one console warning ("Web Workers are unavailable; avoid-preset edges will not be auto-routed"), no errors. |
| Offline | Passed. After the service worker was active (10 precache entries) the server was stopped and the page reloaded: the viewer shell loads from the worker; the diagram file (user data, fetched live) fails with "the file could not be loaded (network error or blocked by CORS)". |
| WebM export 10 s, 30 fps, 1080p, 16:9, network-linkspeed fixture | **6.6 s** (target 60 s), 584 KB, `<video>` 1920 x 1080 and 10 s. A decoded frame at 2.5 s shows moving dots with "1 Gbps" label, the link-speed badges and the "uplink" label pill, with no black boxes round label pills. |
| Export dialog Esc with focus on the page body | Passed (dialog closed). |
| SVG export at 288 % zoom | Passed. Whole diagram present and positioned correctly, not cropped. |
| Console errors and warnings in the editor | None. |

### Found and fixed in this check

- **Viewer service worker took over its folder.** `navigateFallback: 'viewer.html'` had no allowlist, and a worker's scope is the folder it is served from, so any other page served beside it (a host page on the same origin, a diagram link) was answered with the viewer. A same-origin `host.html` rendered blank until the worker was unregistered. Fix (`vite.viewer.config.ts`): `navigateFallbackAllowlist: [/\/viewer\.html(?:[?#]|$)/]`. The query form is still needed because precache lookups miss `viewer.html?src=...`. `viewer-build.test.ts` pins the allowlist (verified to fail with the line removed and pass with it). Re-checked in Chrome on a fresh origin: `host.html` renders as itself under the active worker, and `viewer.html?src=` still loads offline. Behind `docker/nginx.conf` the worker lives under `/viewer/`, so its scope is that folder.

### Looked at and not a defect

- The campus fixture draws a line across the `edge-rtr-2` box. The editor draws the same picture from the same file, so it is not the viewer. Cause: the router-to-switch links use plain `orthogonalEdgeStyle` (no `libavoid`, no waypoints), and maxGraph's default elbow runs them along the router row through the second router. It is the fixture's geometry, not the viewer or the router.

### Still not checked

Cancel mid-export and GIF export in the browser (covered by unit tests and the earlier scripted run), wrong-origin `postMessage` and an over-cap file in the viewer (unit tests only), `<graph-viewer>` offline, dark theme, Firefox and Safari, a headed GPU Chrome, nginx and Docker, Tauri, WebM playback outside Chrome, a human comparison of zoomed PNG and PDF output.

## Close-out

**Scope delivered.** 3a scenes and presentation mode; 3b embed viewer (`<graph-viewer>`, iframe page, size budget, offline); 3c frame source, WebM, GIF, export dialog. Reviewed by `ecc:typescript-reviewer` and `ecc:security-reviewer`; the findings that held up are fixed (Review fixes above).

**Exit criteria**

| Criterion | State |
|---|---|
| Exported clips match live playback frame for frame at the chosen fps | Met at overlay level (unit) and by pixel diff in Chrome for GIF (mean abs diff 0.06 per channel) and WebM (closest to the t = 2.5 frame). WebM is lossy, so "match" means closest frame, not identical pixels. |
| 10 s 1080p clip within the time target | Met on this machine: 6.0 s and 6.6 s against 60 s. Target hardware is still undefined, so this is one machine. |
| Embed works offline once loaded, within a size budget | Met. Budget 188,000 B gzip, measured 164,119 B; offline reload checked in Chrome. Diagram data is fetched live, so an offline reload shows the shell and an error until the file is reachable. |
| Presentation steps through 5+ scenes with no animation drift | Met by unit test (6 scenes, deterministic clock; the clock resets per scene). Checked by hand in Chrome with 3 scenes only. |

**Open items**

- No MP4 (the published muxers are deprecated; the replacement is MPL-2.0). Safari and PowerPoint want MP4.
- Target-hardware definition (P0) and the draw.io GUI round trip are still owed, as are a dark-theme look at the green flow colour and Visio checks from earlier phases.
- `content-colours.test.ts:113` fails (expects `#000000`, gets `#0f141c`); it was not changed by this phase and was not compared against `main`.
- nginx: `docker/nginx.conf` has an unrun `/viewer/` block, and the Dockerfile does not copy `dist-viewer/` yet.
- Who may embed the iframe page is the operator's choice (`graph_viewer_frame_ancestors`, default same-origin).
- The `<graph-viewer>` script gets no offline caching from a host page on another origin.
