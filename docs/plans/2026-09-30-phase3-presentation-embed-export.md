# Phase 3 plan: Presentation, Embed, GIF/Video

Date: 2026-09-30. Status: planned, not started. **Sequencing: Phase 3 is scheduled last**, after the other remaining phases (P4 icons and interop, P5 PWA/packaging/MCP). Nothing here should be started until the user says so. Source scope: `diagram-app-plan.md` lines 150-160, building on `docs/decisions/p2-status.md`.

## Goal

Three deliverables on top of the Phase 2 animation engine:

1. **Presentation mode.** Fullscreen, editor UI hidden, keyboard stepping through scenes.
2. **Embed viewer.** A standalone read-only bundle (iframe and web component) that loads a `.drawio` file from a URL or inline and plays the animation.
3. **GIF/video export.** Fixed-step clock, offscreen frames, WebM/MP4 through WebCodecs, GIF in a worker, MediaRecorder as fallback.

## Exit criteria (from the master plan)

- Exported clips match live playback frame for frame at the chosen fps.
- A 10s 1080p clip exports in under 60s (starting target; P0 never set one, so record it in `p3-status.md`).
- The embed works offline once loaded and meets a size budget (P0 never set one; propose and record it).
- Presentation mode steps through 5+ scenes with no animation drift.

## What already helps

- `anim/clock.ts`, `sampler.ts`, `overlay.ts`: particles are a pure function of time, so seeking and fixed-step rendering are deterministic.
- `export/png.ts`, `export/pdf.ts`: exports are built from the model, not the screen.
- `engine/avoid/*.worker.ts` plus `protocol.ts`: worker pattern to copy for the GIF encoder.
- `engine/sanitize.ts`, the Phase 2 path caps: reuse for untrusted embedded files.
- `test/offline.test.ts`: pattern for the embed's offline check.

## Gaps

- No scene concept exists. It has to be designed.
- No second build entry: `app/` is one Vite app, so the embed needs a library build.
- The overlay is a DOM SVG group. Offscreen frames need a rasterisation path.
- P0 left target hardware, the export time target and the embed size budget undefined.

## Open decisions (resolve before starting)

| Decision | Default |
|---|---|
| Scene definition: flow sets, layers, or both | Both |
| Video formats in v1 | WebM first; MP4 if the muxer is small |
| Embed size budget and export time target | Plan's starting values (60s per 10s 1080p clip); set the size budget from a first measured build |
| Branch | One branch, `feature/p3-presentation`, in place |

## Work packages

### 3a. Scenes and presentation mode (medium)

1. `anim/scenes.ts`: scene model (name, visible flow ids or layer ids, optional duration). Stored as a diagram-level attribute so it survives a draw.io round trip as a plain property.
2. Overlay visibility filter so only the active scene's flows draw.
3. `ui/Presentation.tsx`: Fullscreen API, UI hidden, arrow/space/Esc keys, clock reset per scene so nothing drifts.
4. Scene editor in the side panel.
5. Tests: scene serialise and round trip, filter, and stepping through 5+ scenes with a deterministic clock.

### 3b. Embed viewer (medium-high)

1. `viewer/` entry with a read-only engine: no editing handlers, and no avoid worker when stored routes exist.
2. `<graph-viewer src="" data="">` web component, plus an iframe page taking `?src=` or `postMessage`.
3. Second Vite build config for the bundle, with a size-budget check in the test run.
4. Untrusted input: sanitiser path, file size and path-length caps, URL and CORS handling.
5. Offline after first load (service worker or precache), checked in the style of `offline.test.ts`.

### 3c. GIF/video export (high, the riskiest part)

1. Frame source: `renderFrame(t)` sets the clock, rasterises diagram plus overlay to a canvas, returns an `ImageBitmap`. Prototype this first; SVG-to-canvas can be slow and can lose fonts.
2. Video: `VideoEncoder` (WebCodecs) to WebM; MP4 through a muxer if size allows; MediaRecorder fallback when WebCodecs is missing.
3. GIF: a worker with a palette-quantising, dithering encoder; frames passed as transferable buffers.
4. Export dialog: fps, resolution, time range, format, progress, cancel.
5. Tests: frame parity (`renderFrame(t)` equals live overlay state at the same t, unit level plus a browser pixel diff), and a timed 10s 1080p export.

### 3d. Verification and close-out

- Implementer, then reviewers (`ecc:typescript-reviewer`, `ecc:security-reviewer`), then a fix loop.
- Browser checks in Chrome with `ecc:e2e-runner` (playwright-core, each agent on its own vite port, against a frozen `vite build` + `vite preview`).
- Re-run tests and `tsc` after every agent report; do not rely on agent summaries.
- Write `docs/decisions/p3-status.md` with verified results, failures and things not checked.
- Merge to `main` only after explicit user OK.

## Order and parallelism

- 3c-1 (frame source) and 3a can run in parallel once the scene visibility API is agreed.
- 3b starts after 3a lands, because the viewer needs scenes.
- 3c-2 (encoders) follows 3c-1.
- Each parallel agent commits only its own paths and never stashes, checks out, resets or kills node by name.

## Risks

| Risk | Level | Mitigation |
|---|---|---|
| SVG rasterisation is slow or loses fonts and CSS | High | Prototype first; fall back to direct canvas drawing |
| MP4 muxing and WebCodecs support vary by browser | High | WebM first, feature-detect MP4, MediaRecorder fallback |
| Exit criteria have no P0 baseline | Medium | Adopt starting targets and record them |
| GIF size and quality at 1080p | Medium | Cap fps, dither, warn in the dialog |
| Embedding untrusted `.drawio` (XSS, huge files) | Medium | Reuse `sanitize.ts` and the Phase 2 caps |
| Only the open page of a multi-page file animates | Low | Same as today; document it |

## Still owed from earlier phases

The draw.io GUI round trip, the P0 target-hardware definition and a dark-theme look at the green flow colour (see `docs/decisions/p2-status.md`). Phase 3's timing exit criteria need the hardware definition, so settle it before measuring.
