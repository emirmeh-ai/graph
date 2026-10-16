# P4 editing depth: status

Branch `feature/p4-editing-depth` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P4). Items were built against the plan text; the "check the live GravelGraph page first" step was not done.

## Built

- **11 Insert image.** `io/images.ts`: PNG, JPEG and SVG by content (first bytes, not the file name), 8 MB cap, PNG/JPEG size read from the header, SVG cleaned by the existing `sanitizeSvg` (no script, handlers, foreignObject, DOCTYPE; needs a viewBox or size), stored as draw.io's `data:image/<type>,<base64>` (no `;base64`, which would split the style string). `DiagramEngine.addImage` (a `shape=image;imageAspect=1` vertex), `EditorController.insertImage` (bad file or locked layer gives a notice and changes nothing). UI: "Insert picture…" in the Shapes flyout, and dropping a PNG/JPEG/SVG file on the canvas (centred on the drop point). Longer side is fitted to 400 px.
- **12 Edge options.** Inspector: an "Arrowheads" row (End, Start, Both, None) for one connector and for a multi-selection (one undo step). Edges menu: "Animate new connectors" (per-user, off by default) gives each connector drawn from then on one default particle flow.
- **13 Canvas background and snap to grid.** View menu: Snap to grid (on by default, which is the old behaviour) and Background: lines, dots, crosses, none. Per-user preferences in `localStorage` (`ui/canvasPref.ts`), never saved in the file or exported. Snap off places shapes at the exact point. **The line grid pitch changed from 24 px to 20 px** so it lines up with the 10 px snap grid (it did not before).
- **14 Font.** Inspector "Font" section for shapes and connectors: family (Arial, Helvetica, Verdana, Tahoma, Trebuchet MS, Georgia, Times New Roman, Courier New, Monospace; "Default" clears it), size 6 to 96 px, Bold and Italic (bits of `fontStyle`, other bits kept), text colour with hex field and swatches ("Default text color" clears it). `ColorField` already had a hex field and a native picker, so no new colour code. No web fonts: the app is offline-first.

## Verified

- `tsc` clean; full suite 1756 tests pass. New `p4-editing.test.ts` (18): picture sniffing and sizes, PNG bytes kept exactly, SVG script and handler removal, refusals, fit; insert, save and reopen in .drawio keeps shape, image and aspect; bad file notice; arrowhead mapping and a two-connector change with undo; font helpers and a font round trip through .drawio; preferences; snap rounding; default flow. `canvas-theme.test.ts` now expects the 20 px grid.
- Real Chrome (headless, `vite preview`, Playwright, file chooser): View menu lists snap and the four backgrounds, "dots" sets `data-bg`; a PNG and an SVG with `<script>` and `onload` inserted and drew, `window.__pwned` stayed undefined; a text file named x.png was refused with "only PNG, JPEG and SVG pictures can be inserted"; selecting "Visitors" shows the Font section, Georgia and Bold applied on canvas; selecting a connector shows Arrowheads and "Both" draws heads at both ends; the Edges menu shows "Animate new connectors"; no console errors.

## Not checked

- Round trip through the real draw.io app (the plan's exit criterion is a `.drawio` round trip; done only through our own reader), and a Visio export of a picture.
- Crosses and none backgrounds, dark theme look of dots and crosses, Firefox and Safari, touch drop of a file.
- A very large picture (8 MB) in autosave and in a share link (the link cap is 1.5 MB, so a diagram with a big picture cannot be shared by link; the embed code cap is 1 MB).
- GIF/WebP pictures are refused on purpose (plan: PNG/JPG/SVG).
