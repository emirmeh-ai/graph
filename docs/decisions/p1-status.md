# Phase 1 status: editor core

Date: 2026-09-29. Branch `feature/editor-core`.

## Done

- **Typed connectors**: fibre (orange, dashed), copper (green, width 2), wan (blue, dotted). Written into each edge's style plus a `connector_type` attribute. Independent of the routing preset (orthogonal/straight/curved/avoid).
- **Properties panel**: selection-driven. Vertex: label, role, VLAN, circuit. Edge: label, connector type, circuit, VLAN. Commit on Enter/blur, Escape reverts, one undo step per edit. The cable schedule has a Connector column.
- **Groups**: Ctrl+G / Ctrl+Shift+G and toolbar buttons. draw.io `group` style, child geometry relative to the group.
- **Layers**: add, rename, remove (refused when last or non-empty), hide, lock, active layer, move to layer. Stored as draw.io does (`visible="0"`, `locked=1` on the layer style). The active layer is never locked or hidden. Hidden layers are left out of exports, the schedule and routing.
- **Align / distribute / arrange**: align needs 2+ top-level vertices, distribute 3+. Arrange uses elkjs (layered), lazy-loaded as its own chunk. It is one undo step, and the result is dropped if the diagram changes while ELK runs. Edges whose ends moved by different amounts lose their waypoints and pin so they re-route.
- **Icons**: 22 original vendor-neutral icons, lazy-loaded (see `p1-icons.md`).
- **Routing**: live re-route, hops and pins are now browser-verified. Escape cancels a drag, and edges that only pass the dragged shape preview live.

## Verified

- 281 unit tests pass and `tsc` is clean.
- The browser checklist A-K passed in real Chrome, driven by Playwright with real mouse events. It covers routing, the panel, groups, layers, align, arrange, icons, exports, autosave reload and theme. Only localhost requests were made.

## Security (2026-09-30)

- **HTML labels could run script** (fixed on `feature/schedule-extras`). maxGraph renders HTML labels with innerHTML and did no sanitising, so a label such as `<img src=x onerror=...>` in an imported `.drawio` file, or typed into a label field, ran in the page. Verified in Chrome before the fix: the handler ran. Now:
  - Every `html=1` label is sanitised with DOMPurify at render time (`getLabel`), so imported files are covered too. draw.io's formatting stays: b/i/u, br, div/span/font/p, sup/sub, lists, links (http, https, mailto) and inline styles. Removed: scripts, event handlers, iframe/object/embed/img/svg, `javascript:` and `data:` links, and `url()` in styles (which would also break the no-network rule). The stored label is not changed.
  - Labels without `html=1` are plain text, as in draw.io. Before, every label was rendered as HTML.
  - Typed labels (properties panel, schedule Label cell) go through `setLabelText`: `&`, `<` and `>` are escaped for HTML labels, so typed markup shows literally.
  - The SVG, PNG and PDF exports already turn HTML labels into text through an inert parser (tested).
  - Tooltips are off (maxGraph's TooltipHandler also uses innerHTML; keep it off or sanitise it if tooltips are enabled). The in-place label editor escapes its initial value (maxGraph's `htmlEntities`).

## Not verified / open

- Round trip through the draw.io app by a human. The draw.io desktop CLI re-save (a proxy) passed 5/5 files; see `p0-status.md`.
- Dark-theme exports: the SVG export uses the light palette whatever the theme (`export-svg.test.ts`, 4c9d085); PNG/PDF exported from a dark-theme session were not viewed in a browser. (Hops inside the PDF export are verified: the arc is a curve in the PDF exported from Chrome, and `pdf.test.ts` checks it.)
- Performance on diagrams much larger than 300 shapes. The obstacle preview rebuilds the snapshot on every mouse move.
- AWS icons, pending the terms review.
- ~~Clicking a group member selects the child~~ Fixed, like draw.io: the first click selects the outermost group, each next click goes one level deeper, and dragging via a member moves the whole group. Browser-verified.
- ~~Icons by click only~~ Fixed: icons can also be dragged from the palette onto the canvas and land centred on the drop point (browser-verified, also zoomed and scrolled).

## Dogfood (2026-09-29)

Built entirely through the UI in Chrome (Playwright, real mouse and keyboard): `spikes/fixtures/real/network-dogfood.drawio` (20 devices, 24 edges) and `cloud-dogfood.drawio` (11 nodes, 14 edges). Used icons, roles/VLAN/circuit, fibre/copper/wan, avoid routing with a hop and a pinned edge, a group, layers, align, ELK arrange and Save. Both were completed, so there is **no editor blocker**. `anim_*` cannot be set from the panel (skipped). Nested groups (VPC containing subnets) were not attempted in the UI.

Bugs and friction found, by priority:

1. ~~Base64 padding dropped from icon `image=` styles on open~~ Fixed (`=` masked around maxGraph's style parser). Follow-up 2026-09-30 (Phase 1b): icons with a single `=` still drew broken on the canvas after open, because the view rendered before the mask was undone. Fixed; see `p1b-status.md`.
2. ~~Groups invisible~~ Fixed: new groups get a dashed frame, faint fill and a top-left label. Groups loaded from draw.io files keep their own style.
3. ~~Toolbar connector type retyped the selected edge~~ Fixed: the toolbar sets the default for new edges only; the Properties panel edits the selection.
4. ~~Shift-click does not extend the selection~~ Fixed: Shift-click adds or removes like Ctrl-click. On a selected avoid edge Shift-click still adds or removes a waypoint and the edge stays selected. Browser-verified.
5. ~~Avoid edges marked a freshly opened file modified~~ Fixed: router writes are announced as derived changes and do not set dirty.
6. ~~Arrange did not fit the view~~ Fixed: the view fits after an arrange that moved something. Open: edges can still overlap after an arrange until re-routed.
7. Open (deferred): edges route through labels (labels are not obstacles). Palette labels are truncated ("Access ...").
8. Open (deferred): rendering of imported draw.io files: `mxgraph.cisco.*` stencils show as plain squares, and swimlane headers/labels are misplaced (data is preserved).
