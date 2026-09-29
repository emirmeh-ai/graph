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

## Not verified / open

- Round trip through the draw.io app, and real `.drawio` files (Phase 0 blocker).
- Hops inside the PDF export, and dark-theme exports.
- Performance on diagrams much larger than 300 shapes. The obstacle preview rebuilds the snapshot on every mouse move.
- AWS icons, pending the terms review.
- Dogfood: one real network diagram and one real cloud diagram.
- Selecting a group by clicking selects the child, not the group, unlike draw.io. Rubber-band selection selects the group.
- Icons can be added by click only. Drag onto the canvas is not implemented.
