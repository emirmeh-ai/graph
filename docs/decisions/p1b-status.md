# Phase 1b status: cable schedule

Date: 2026-09-28. Built on the Phase 1a shell. The full Phase 1b scope from the plan is not done; see "Not done".

## What exists

- **Schedule model** (`app/src/schedule/schedule.ts`): one row per edge, read from the edge's attributes and its two devices. Pure functions over `CellInfo[]`, no maxGraph.
- **Engine additions**: `getCells()`, `updateAttributes()` (atomic, one undo step, several changes to one cell build on each other), `select()`, a `load` event.
- **Panel** (`app/src/ui/SchedulePanel.tsx`, Toolbar "Schedule"): editable table, row click selects the edge on the canvas and canvas selection highlights the row, "Assign IDs", Export CSV, Print / PDF (browser print dialog, landscape, black on white, `print:` styles hide the canvas and toolbar).
- Rows with a duplicate cable ID or a missing endpoint are highlighted with a tooltip.

## Attribute schema (our choice, not a standard)

Edge: `cable_id`, `link_type`, `cable`, `port_a` (source end), `port_b` (target end), `length`, `vlan`, `circuit`, `notes`.
Device name: `hostname`, else the label as text (HTML stripped), else the cell id. Devices are read-only in the table (rename on the canvas).
These are the names the synthetic fixtures already used. Real Drawbridge or draw.io files may use others; that is a mapping to add once we have real files.

## Verified

- `npm test`: 110 tests pass (30 in `packages/drawio`, 80 in `app`). Typecheck clean, build succeeds.
- Schedule vs file: for every fixture with edges, each row equals the attributes read straight from the file by a different parser (fast-xml-parser, not maxGraph). Also stable across save and re-open.
- A table edit changes exactly that attribute in the saved file (`semanticDiff` shows only it) and survives reopen. Assigning IDs to a 21-cable network is one undo step and changes nothing but `cable_id`.
- Bugs the tests caught while writing this: `<br>` in an HTML device label glued words together ("fw-01HA pair"); a batch with two changes to one cell kept only the last; a failing batch was half-applied. All fixed.
- In Chrome: opened `network-branch` and `network-campus` (21 cables), edited a cell, saw dirty flag and undo, row click selected on canvas, Assign IDs then Undo, CSV downloaded with the expected content.
- The runtime offline test now also runs the schedule, ID assignment and CSV; still no requests.

## Not verified

- **Real networks.** The exit criterion says "3+ real sample networks". We have 3 synthetic ones with link metadata (`network-campus`, `network-datacenter`, `network-branch`). Passing on them shows the code is consistent with our own schema, not that real files match.
- **Printing.** The print rules exist in the stylesheet, but I did not see a printed page or a saved PDF (no print emulation available here).
- Keyboard use of the table beyond Enter/Escape, very large schedules (hundreds of rows), touch.
- Once, right after opening `network-branch` in Chrome, one shape showed as selected with no click. I could not reproduce it in four later attempts.

## Not done (Phase 1b scope)

- **"PDF export with the schedule attached."** There is no diagram PDF export yet (planned for a later Phase 1 slice, needs a PDF library choice). Today: the schedule alone through the browser's Save as PDF, plus CSV.
- Device metadata editing (role, mgmt IP, ...) and typed-connector presets: the Phase 1 metadata panel slice. Until then link and device attributes are edited only in the schedule (edges) or come from imported files (devices).
- Schedule for pages other than the first, and per-layer or selection-only schedules.

## Decisions for you

1. Attribute names above (or a different scheme).
2. Whether "PDF with schedule attached" should wait for the diagram export slice, or if Print / PDF of the schedule alone is enough for now.
3. Real `.drawio` samples with link metadata, to replace the synthetic exit-criterion check.
