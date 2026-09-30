# Phase 1b status: cable schedule

Date: 2026-09-30, branch `feature/phase-1b`. This replaces the 2026-09-28 note, which predated the properties panel, typed connectors, layers and the diagram PDF export.

Plan scope: "Schedule table generated from connector and device metadata, editable in place. PDF export with the schedule attached." Exit criterion: "the schedule matches the metadata in the diagram for 3+ real sample networks."

**Summary:** the scope is built and checked in tests and in Chrome. The exit criterion passes on 6 network files, but **none of them was authored by a real user outside this project** (see "Exit criterion"). The criterion's wording ("real sample networks") is therefore met only in the weak sense until real files arrive.

## Done

- **Schedule model** (`app/src/schedule/schedule.ts`): one row per visible edge on the first page, built from the edge's attributes and the two devices. Pure functions over `CellInfo[]`, no maxGraph.
- **Columns**: Cable ID, Link type, Connector, Cable, From device, From role, From port, To device, To role, To port, Length, VLAN, Circuit, Notes, Label.
  - New since 2026-09-28: **From role / To role** (the device `role` the properties panel edits) and **Label** (the edge label as text; real draw.io files often keep link facts there, e.g. "Gi0/1", "10G fibre" in `hand-cisco-network`).
  - Read-only in the table: device names (rename on the canvas) and Connector (it drives the edge's line style; set it in the properties panel).
  - **From role / To role are editable** (2026-09-30, branch `feature/schedule-extras`, user decision). The cell is a select with router, switch, firewall, server, workstation, cloud, other. An imported role we do not list (e.g. `spine`) stays shown, as in the properties panel. The edit writes `role` on that device, so every row showing the device changes; it is one undo step. A row with no device at that end shows the role as plain text.
  - **Label is editable**: plain text via `setLabelText`, like the properties panel. For an `html=1` label, `&`, `<` and `>` are escaped, so typed markup shows literally (security fix, see `p1-status.md`). The cell shows the label as text and writes only when the text changed, so an HTML label that is not edited is never rewritten.
  - **CSV only**: From VLAN, From circuit, To VLAN, To circuit (the devices' `vlan` and `circuit`), appended after Label. The table and PDF keep their 15 columns (user decision).
- **Scope** (select in the panel header): Whole diagram (default), one visible layer, or Selection. Selection is a snapshot taken when chosen ("Use current selection" re-takes it), so clicking a row later does not shrink the table. An edge is in a selection when it is selected, or either end is a selected shape or inside a selected group. Duplicate cable IDs are still found across the whole diagram. Export CSV and Export PDF use the same scope; the PDF heading names it ("Cable schedule: name (layer Core)"). Assign IDs always numbers the whole diagram so numbers never collide. The scope resets to Whole diagram on New, Open and autosave restore. A layer scope whose layer is later hidden, removed or undone away falls back to Whole diagram (panel, select, CSV, PDF).
- **Editing in place**: every edge column (Cable ID, Link type, Cable, From/To port, Length, VLAN, Circuit, Notes) writes one edge attribute, is one undo step, and survives save and reopen. An empty cell removes the attribute. Role and label edits: one undo step each, `semanticDiff` shows only that change, and they survive save and reopen (`schedule-fixtures.test.ts`). The pure `editCell` in `schedule.ts` decides what each edit writes.
- **Keyboard**: Enter commits and moves to the same column one row down (Shift+Enter up); ArrowUp/ArrowDown commit and move; Escape reverts; Tab/Shift+Tab move between editable cells (native). While an IME is composing, Enter/arrows/Escape are left to the IME (also in the properties and layer-name fields). Focusing a row's cell selects that edge on the canvas.
- **Bug fixed**: Escape in a schedule cell used to commit the typed text anyway (the blur ran before the reverted draft landed; same bug the properties panel had fixed). Now it writes nothing.
- **PDF export** (`app/src/export/pdf.ts`, Toolbar Export and the panel's Export PDF): page 1 is the vector diagram, then the schedule on as many A4 landscape pages as needed, header repeated, long cells wrapped (never cut), rows with issues shaded, "n / N" footer. Built in the Phase 1 export slice; checked here with many rows.
- **Performance**: rows are memoised, so a selection change re-renders two rows, not the table. No virtualisation (not needed, see below).
- **Engine**: `getCells()` now also gives each cell's `parent` and `layer` (needed for layer and group scopes).
- **Also fixed (Phase 1 regression found here)**: icons whose base64 ends in a single `=` (router, access point) drew as broken images after opening a file, with `ERR_INVALID_URL` in Chrome. The `=` mask was restored after the import had already rendered. Import and restore now run in one model update. Test: `icons.test.ts`.

## Attribute schema (our choice, not a standard)

Edge: `cable_id`, `link_type`, `connector_type`, `cable`, `port_a` (source end), `port_b` (target end), `length`, `vlan`, `circuit`, `notes`.
Device: `hostname` (else the label as text, else the cell id), `role` (table and panel), and `vlan` and `circuit` (panel; exported in the CSV only).

## Exit criterion: schedule vs the file's metadata

Test: `app/test/schedule-networks.test.ts`. For each file it opens the file in the engine, builds the schedule, and compares every row and every column (the new ones included) with values read straight from the file by a separate parser (fast-xml-parser via `normalize`, its own HTML-to-text, its own hidden-layer check). For files with a draw.io CLI re-save it also checks that draw.io's copy gives the same schedule. A mutation check (swapping To role for From role) made 5 of the 6 files fail, so the comparison is not vacuous.

| File | Origin | Cables | With cable ID | With both ports | With both roles | Result |
|---|---|---|---|---|---|---|
| `spikes/fixtures/real/network-dogfood.drawio` | Built in this app's UI (Phase 1 dogfood) | 24 | 0 | 0 | 24 | match; draw.io re-save match |
| `spikes/fixtures/real/network-dogfood-scheduled.drawio` | The dogfood file filled in through the schedule table in Chrome (values invented by us) | 24 | 24 | 24 | 24 | match; draw.io re-save match |
| `spikes/fixtures/real/hand-cisco-network.drawio` | Hand-written in draw.io's format, Cisco stencils | 6 | 0 | 0 | 6 | match; draw.io re-save match |
| `fixtures/network-campus.drawio` | Synthetic generator | 21 | 0 | 20 | 0 | match |
| `fixtures/network-datacenter.drawio` | Synthetic generator | 48 | 0 | 0 | 48 | match |
| `fixtures/network-branch.drawio` | Synthetic generator | 5 | 4 | 4 | 3 | match |

**Honesty note:** none of these files was authored by a user outside this project. Two were built in this app, one is hand-written by us, three are generated. The enriched dogfood file's ports, cable types and lengths were typed by a script and made up to look plausible. So the pass shows that the schedule reads exactly what is in the files, including a draw.io re-save. It does not show that real users' files carry these attribute names (`hand-cisco-network` shows the likely case: link facts only in edge labels).

## Verified in Chrome (Playwright, installed Chrome, headless, local dev server)

Scripts and screenshots: session scratchpad `e2e/s_enrich.mjs`, `s_pdf.mjs`, `s_perf.mjs`, `s_url.mjs`; images in `p1b/`.

- **Enrich by keyboard** (`network-dogfood`): Assign IDs gave 24 unique C-nnn. Then 5 columns x 24 rows were typed with Enter moving down (120 cells, every value landed in its cell). ArrowUp/Down commit and move. Tab from Notes goes to the next row's Cable ID. Escape restored the old value and wrote nothing. One edit, then Undo, changed exactly that one cell; Redo brought it back. Focusing a cell marks its row selected. Scope: Selection showed 1 row and stayed at 1 after clicking that row; Layer "Devices" 24, Layer "Security" 0, Whole diagram 24. Saved through the app (download path). `semanticDiff` against the original shows only the edited edge attributes (`cable_id` 24, `port_a` 24, `port_b` 24, `link_type` 24, `cable` 24, `length` 21, `vlan` 1, `notes` 1).
- **PDF with schedule**, exported from the panel and rasterised page by page with pdfjs-dist in Chrome (images inspected):
  - `network-dogfood-scheduled`: 2 pages. The diagram page has the icons (router icons included, after the fix above) and connector colours. The schedule page has all 24 rows and 15 columns readable.
  - A synthetic 150-cable network: 7 pages (diagram + 6 schedule pages of 20-27 rows). Header on every page, "n / 7" footers, long notes wrapped to 3 lines, and all 150 cable IDs present. Exported in about 0.1-0.5 s.
  - Layer scope: the heading reads "(layer Devices)".
- **Large table** (synthetic 500 cables, headless Chrome on this machine): opening the panel took about 190 ms. Edit + Enter to the next row focused took 25-35 ms, a row click 30-50 ms, and a switch from 1 row back to all 500 about 180 ms. Typing in a cell re-renders only that input. **Virtualisation is not needed at this size.**
- No requests other than localhost. After the icon fix, no console errors when opening `network-dogfood`.

**Schedule extras (2026-09-30, `feature/schedule-extras`, script `e2e/s_extras.mjs`, `s_unknown.mjs`):**
- `network-dogfood-scheduled`: setting fw-1's role to router from one row changed all 5 rows showing fw-1, and one Undo restored firewall on all 5.
- On a role select, ArrowDown and Enter move to the next row and leave the value unchanged.
- A label edit ("DMZ uplink" to "DMZ uplink (LAG)") shows on the canvas, and Enter moves to the next row's label. Escape in a label cell wrote nothing. One Undo restored the table exactly.
- Export CSV: the header ends with From VLAN, From circuit, To VLAN, To circuit. Spot-checked against the file: C-005 gives edge-rtr-1 `10`/`CKT-ISP-A-001` and fw-1 `1`/empty. The table has no such columns.
- `network-datacenter`: the unknown roles `spine`/`leaf` show in the select (added to the list).
- No console errors, no non-local requests.

**Label security (2026-09-30, `e2e/s_xss.mjs`):**
- A `.drawio` with `<img onerror>`, `<script>` and `javascript:` links in vertex and edge labels: nothing ran in Chrome (`window.__xss` stayed undefined), and the canvas had no `onerror`/`script`/`img`/`javascript:` link. `<b>` was still bold. A cell without `html=1` showed its markup literally.
- Typing `<img src=z onerror=...><b>typed</b> & co` into the schedule Label cell showed it literally on the canvas and in the table, and one Undo removed it. The same held for markup typed into the properties panel label.
- Normal formatting still renders: `network-branch` (`<b>fw-01</b><br>HA pair`) and `tricky` (`<b>Bold</b>`).
- The same script against the pre-fix engine: the handler ran (`window.__xss` = 4), with 2 `onerror` attributes, a script tag and a `javascript:` link in the DOM.
- CSV formula guard: a leading `-` is now guarded unless the whole value is a plain number (`-12`, `-1.5` stay as they are).

## Not verified

- Real users' networks (see the exit criterion).
- The Toolbar's "Export > PDF" menu path with a scope (it calls the same `exportDiagram('pdf')` as the panel button, which was exercised).
- Dark theme of the schedule panel; touch; screen reader use of the table (inputs have labels, rows `aria-selected`; not tried with a reader).
- Schedules above 500 rows. The whole table re-renders after each edit, because the rows are rebuilt; at 500 rows that takes about 30 ms.
- Printing through the browser's print dialog (the PDF export replaces it for the "attached schedule" requirement).

## Open

- Only the first page of a multi-page file is scheduled, as in the rest of the editor.
- After Enter on the last row, focus leaves the table (the value is committed).
- Group fold icon: maxGraph requests `./expanded.gif` for groups; the dev server answers with HTML (pre-existing, not a schedule issue; the icon is simply not drawn).
- The synthetic 150/500-cable files are scratch data, not fixtures.

## Decisions for you

1. **Real files.** The exit criterion wants real networks. Two or three real `.drawio` files with cabling (even partly anonymised) would replace our stand-ins. If they keep link facts in edge labels or other attribute names, we add a mapping.
2. ~~Device VLAN / circuit in the schedule~~ Decided 2026-09-30: CSV only. Done.
3. ~~Editable roles and labels in the table~~ Decided 2026-09-30: editable (role select, label as plain text). Done.
4. Attribute names above (unchanged) or a different scheme.
