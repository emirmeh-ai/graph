# Phase 4 status: icons and interop

Date: 2026-09-30. Branch `feature/p4-icons-interop` (not merged). Plan: `docs/plans/2026-09-30-phase4-icons-interop.md`.

## Decisions

- **`.gravel` import: dropped.** The plan made it conditional on a P0 go ("only if feasible": public schema, legitimate samples). No public schema or legitimate sample was found in P0 or since, and GravelGraph is a competitor whose format is not documented for third parties. Building a reader would mean reverse-engineering with no way to check the result, and the exit criterion asks for 3+ samples that we cannot obtain. Reopen only if a documented schema and samples appear. Open Decision 6 in `diagram-app-plan.md` is answered accordingly.
- **Where an import lands:** a new untitled document (user decision, 2026-09-30). An import never replaces or merges into the open diagram.
- **Icon packs:** user-imported. The app ships no vendor artwork (user decision, 2026-09-30). Terms per provider go in `docs/decisions/p4-icons.md` (work package 4a).
- **Fixtures:** public permissive samples; private files in gitignored `fixtures/private/` (user decision, 2026-09-30).

## Dependencies added

| Package | Version | Licence | Used for | Where |
|---|---|---|---|---|
| fflate | ^0.8.3 | MIT | zip read/write (icon packs, `.vsdx`) | `app` (already in the tree transitively) |
| mermaid | not added | MIT | Mermaid import | pending the 4b spike (Open Decision 3) |

## Work package 4-0 (core plumbing)

Built (2026-09-30):

- `app/src/interop/ir.ts`: neutral graph (nodes, edges, groups, direction, warnings) and `validateGraph`.
- `app/src/interop/toModel.ts`: IR plus layout to `<mxGraphModel>`. Groups are containers with relative geometry; edges carry `EDGE_PRESETS.avoid`; attributes go in `<object>`; labels are plain text (`html=0`); ids are the IR's own, in IR order. Attribute names and style values are sanitised.
- `elkLayoutCompound` in `engine/arrange.ts` (`elkLayout` untouched), `INCLUDE_CHILDREN`, positions relative to the parent group.
- `interop/registry.ts`: mermaid, terraform, neighbors, vsdx entries with lazy `load()`, `sniff` and extensions. All four are stubs that reject with "not implemented"; a work package replaces its `load`. `interop/build.ts` (`irToModel`) lays out and builds in one call. `interop/vsdxExport.ts` is the lazy export stub.
- `FileAccess.openBinary`, `openImported(engine, DrawioFile)`, `EditorController.importFile()` and `importText(kind, text, options)`. An import runs to completion first, then opens as a new untitled, dirty document with no file handle (Save asks where), then fits the view. Warnings appear as an info notice (first four, rest counted). A failure, an unrecognised or over-50-MB file, or an edit made while the import ran leaves the open diagram untouched.
- UI: Import select (File, Mermaid text, CDP/LLDP text) and `ImportTextDialog`. The Export menu has no VSDX entry yet; `exportDiagram('vsdx')` exists behind the stub. The neighbours dialog passes an optional `hostname` option.
- `DiagramEngine.modelGeometry()`: absolute vertex boxes, edge point lists (start, waypoints, end) and parent chains, computed from the model so it works headless. Edge ends are the rectangle boundary towards the next point (or a fixed `exitX/entryX` anchor), not the true ellipse or diamond perimeter.
- `app/test/interop-quality.ts` `assertUsableTopology`: loads in the engine, counts, edge ends exist, no sibling overlap, engine round trip is `semanticDiff`-clean, every unpinned visible avoid edge between two leaf shapes gets a route from the real libavoid wasm within a time cap, a routed save re-parses and re-saves identically, and moving a vertex triggers a new route from its new position. Edges with a container at one end are counted but not required to route (the router treats containers as dangling).

Notes for the importers:

- Under `vi.useFakeTimers()` ELK never resolves; tests that call the layout must use real timers.
- Verified in a real browser (2026-09-30, frozen `vite build` + preview on port 5193, Chrome via chrome-devtools MCP, during 4b): Import menu, Mermaid text dialog, import into a new untitled dirty document, warnings notice, CDP drag re-routing, Properties label edit, mermaid isolated in a lazy chunk. Browser save-and-reopen was not checked (native file picker); the round trip is covered headlessly by `assertUsableTopology`.
