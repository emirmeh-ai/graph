# P3 export polish: status

Branch `feature/p3-export-polish` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P3).

## Built

- **Item 7, export area.** `ExportArea = 'diagram' | 'view'` (`DiagramEngine.ts`). `MaxGraphEngine.exportSvg(margin, { area })`: `view` exports exactly the canvas rectangle (scroll offset and client size, no margin; cells outside fall outside the viewBox); null when no part of the diagram is in view, or the canvas has no size. A headless engine (no container) falls back to the whole diagram. The choice is `EditorState.exportArea` (session only, not persisted), set by two checked entries at the bottom of the Export menu. It applies to PNG, SVG, PDF and the copy actions; VSDX, Web page and Animation always take the whole diagram (the menu says so only in the code comment; the labels do not).
- **Item 8, copy to clipboard.** Export menu: "Copy as PNG image" (`ClipboardItem` `image/png`, 2x raster as in PNG export) and "Copy as SVG text" (`writeText`, because browsers do not take SVG as a clipboard image). `EditorController.copyDiagram(kind, io)` takes the clipboard as a parameter, sets an info or error notice, returns a boolean.
- Items 9 (MP4) dropped by decision; GIF presets (optional) and item 10 (record screen, "later add-on") not started.

## Verified

- `tsc` clean; full suite 1734 tests pass. New `test/export-area.test.ts`: whole-diagram default, view rectangle size and viewBox, scroll position moves content (x=1000 lands at 50 when scrolled to 950), null when nothing in view, headless fallback, copy SVG text, copy honours area, refused clipboard and nothing-in-view notices, SVG export honours area.
- Real Chrome (headless, `vite preview` of a fresh build, Playwright, clipboard permissions granted), System architecture template zoomed in 4 steps: whole-diagram PNG 1843 x 483; with "current view only" PNG 1631 x 1020 showing the cropped canvas; Copy as PNG left an `image/png` of 67,849 bytes on the clipboard; Copy as SVG put `<svg ...` with `viewBox="0 0 1280 800"` there; the checked menu entry follows the choice; no console errors.

## Found, not fixed

- **Speed badges overlap edge-label pills in static PNG/SVG export** (e.g. "1 Gbps" printed over "HTTPS" on the template). Same in whole-diagram export, so it predates P3. On screen the badge sits clear of the label.

## Not checked

- Firefox and Safari clipboard (`ClipboardItem` image support), PDF with `view` area by eye, dark theme, Tauri (desktop clipboard permission).
- Record screen (`getDisplayMedia`) and the Safari/Firefox support matrix the plan asks for.
