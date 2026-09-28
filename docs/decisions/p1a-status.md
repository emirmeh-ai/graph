# Phase 1a status: editor shell

Date: 2026-09-28. Scope as agreed: shell only, no routing, no real-file round trip.

## Layout

- `packages/drawio` (`@graph/drawio`): file container parse/serialize (`import.ts`, `file.ts`), maxGraph model exporter (`export.ts`), semantic diff (`diff.ts`, Node-only, tests and tooling). Promoted from `spikes/src`.
- `app/`: Vite + React 19 + TypeScript + Tailwind 4 + Zustand.
  - `src/engine/DiagramEngine.ts`: the interface. Only `src/engine/` imports maxGraph.
  - `src/engine/MaxGraphEngine.ts`: the adapter. Runs headless (no container) for tests.
  - `src/engine/presets.ts`: shape and edge style presets (orthogonal, straight, curved). Written into each cell's own style so draw.io renders them the same.
  - `src/io/`: open/save (File System Access API, input/download fallback), IndexedDB autosave.
  - `src/state/editor.ts`: `EditorController` + store.
- `fixtures/`: the `.drawio` fixtures, shared by package and app tests.
- npm workspaces at the root (`packages/*`, `app`, `spikes`).

## Verified

- `npm test`: 72 tests pass (29 in `packages/drawio`, 43 in `app`). `npm run typecheck` clean. `npm run build` succeeds.
- Round trip through the real app code (`parseDrawioFile` -> `MaxGraphEngine.load` -> `serialize` -> `serializeDrawioFile`) is semantically preserved for all 6 fixtures, and stable over a second pass.
- No-network invariant: runtime test replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` with recorders and runs open/edit/undo/save/autosave/restore/theme/zoom over every fixture; static test scans `app/src` and `index.html` for request APIs and remote URLs. Both fail when a `fetch` is added (checked). In Chrome, page load requested only same-origin dev-server assets.
- In Chrome (dev server): add shape, move, connect (orthogonal edge attaches and saves with source/target), autosave to IndexedDB, restore after reload, dark theme.

## Not verified

- File System Access open/save against a real disk (headless browser cannot drive the pickers). Logic is tested with a fake `FileAccess`.
- Resize by handle, label editing, rubber-band selection, keyboard shortcuts: enabled through maxGraph defaults or `App.tsx`, not exercised.
- Light theme in the browser, mobile/touch, Firefox/Safari (no File System Access there; fallback path untested).
- Real draw.io files and re-opening our output in draw.io (still needs your files / the draw.io app).

## Findings

- The connect tool exists because maxGraph's hotspot connect makes moving a shape ambiguous. Connect mode starts a connection from anywhere on a shape.
- maxGraph's own `ConnectionHandler` passed `id=""` to `insertEdge`, producing `id=""` in the file. Fixed by passing `undefined`.
- Style flags are written as `1`/`0` (draw.io convention); the exporter also converts booleans.
- Multi-page files: only page 1 is shown. Other pages are kept verbatim and written back on save, so nothing is lost, but they cannot be viewed or edited yet.
- The production build warns that `@maxgraph/core` uses direct `eval` (`internal/utils.js`). It will matter if we ship a strict Content-Security-Policy (PWA/Tauri, Phase 5).
- Bundle is one chunk over 500 kB. Not addressed.
- Page-level `<mxGraphModel>` settings (grid, page size) are kept and written back; the engine does not read them.

## Next

- Waiting on the libavoid gate decision and real `.drawio` files (see `p0-status.md`).

## Correction (found in Phase 1b)

- maxGraph's default label for a metadata-carrying cell (`<object label="...">`) was the tag name, so every such cell drew the text "object", and editing a label would have replaced the element with a string and dropped its metadata. The 1a tests only exercised the model, so they missed it. Fixed in `MaxGraphEngine` (`convertValueToString` and `cellLabelChanged` read and write the `label` attribute); covered in `app/test/cell-data.test.ts` and seen working in Chrome.
