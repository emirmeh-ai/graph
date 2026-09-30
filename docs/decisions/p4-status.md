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

## Work package 4a (icon packs)

Built (2026-09-30): `app/src/icons/packs/` (sanitiser, import pipeline with fflate zip and folder picker, adapters aws/gcp/azure/cloudflare/generic, size caps, idb-keyval store: manifest plus one blob per pack) and the palette in `ui/IconPalette.tsx`: one collapsible section per stored pack, artwork loaded from the store only on first expand, Import pack (.zip / folder) and Remove buttons, and a per-pack note (source, kit date, vendor terms from `p4-icons.md`). No vendor artwork is shipped; fixtures under `fixtures/interop/icon-packs/` are synthetic.

- Artwork is rendered as-is (no recolour, rotate, flip or crop). A pack icon is inserted with `imageAspect=1` and its service name as the label (Azure rule: name near the icon). This needed a 3-line edit to `MaxGraphEngine.addIcon` (a lead-owned file); built-in icons are unchanged.
- Pack icons are click-to-add only. Drag-and-drop from the palette resolves built-in ids only (`dropIcon`, lead-owned `state/editor.ts`).
- Tests: lazy loading (store read count 0 until expand, 1 after, cached on re-expand), hostile SVGs skipped with a warning, zip-bomb and entry caps, folder input fallback, and a pack icon surviving `.drawio` save/load with the artwork byte-identical.
- Browser (frozen `vite build` + preview on 5192, playwright-core with system Chrome): imported a synthetic Azure-like zip, expanded the pack, inserted an icon (image cell and label on canvas, no console errors), pack still listed after reload. Not checked: `showDirectoryPicker` path (native dialog), real vendor kits, Firefox/Safari.
- Adapters are verified against the kit layouts recorded in `p4-icons.md`, not against current real downloads (AWS layout is from memory; re-check on a real kit).

## Work package 4d (CDP/LLDP paste to topology)

Built (2026-09-30), `app/src/interop/neighbors/`: `normalize.ts` (names, interfaces, capabilities to role), `parse.ts` (format detection and parsers), `toIr.ts` (blocks, merge, IR), `index.ts` (importer, lazy icons). The `neighbors` `load` in `registry.ts` is now a dynamic import.

- Formats: IOS and NX-OS `show cdp neighbors detail`; IOS and NX-OS `show lldp neighbors detail`; Arista `show lldp neighbors detail`; Junos `show lldp neighbors interface` (detail); short tables for IOS/NX-OS CDP, IOS/NX-OS LLDP, Arista and Junos. Format is detected from the content; `options.vendor` (`cisco-ios`, `cisco-nxos`, `arista-eos`, `junos`) restricts detection. The import dialog does not offer a vendor field yet; only `hostname` is passed.
- Blocks: a paste splits at prompt lines (`sw1#show ...`, `sw1>sh ...`, `user@mx1> show ...`); each block's device is its prompt name, else `options.hostname`, else "This device" plus a warning. Output of other `show` commands is ignored with a warning.
- Names: `Gi1/0/1`, `Gig 1/0/1` and `GigabitEthernet1/0/1` are one name; `Et1` is `Ethernet1`. Devices merge on the lower-cased first DNS label, with the CDP `(serial)` suffix removed. Two devices that differ only by domain therefore merge (documented limit). `Tw` is left as is (2.5G vs 25G differs by platform).
- Merge: a link seen from both ends is one edge (ports fill in from the other end). Parallel links stay separate with a warning naming the ports ("possibly a LAG"); Junos `Parent Interface` is read but only feeds that warning. Neighbours without output become leaves and are counted in a warning. Self-links are skipped with a warning. LLDP detail without any local interface (one upstream NX-OS sample) keeps the links with a blank local port and a warning.
- Attributes: edges `port_a` (local side of the first sighting) and `port_b`; vertices `role` (router, switch, firewall, server, workstation, other), `mgmt_ip`, `platform`, `os_version`. Role comes from capabilities with the platform to settle Router+Switch and to spot firewalls. Nodes with a role get the built-in generic icon (router, switch, firewall, server, workstation); phones and access points get `ip-phone` and `access-point` with role `other`. CDP and LLDP letter codes are read separately (`S` is Switch in CDP, Station in LLDP).
- Security and limits: labels are plain text (`html=0`, escaped by `toModel`); control characters and ANSI escapes are stripped and values capped (names 100, attributes 120); input over 1,000,000 characters, 50,000 lines or 2,000 neighbours is refused; maps are `Map`, so `__proto__` is just a name; regexes have no nested quantifiers and a pathological-line test asserts speed.
- Fixtures: `fixtures/interop/neighbors/` (see `SOURCES.md`): 21 real ntc-templates files (Apache-2.0, licence checked on fetch) plus two SYNTHETIC files (`synthetic-campus.txt`, a coherent 4-device set for merge tests; `junos-lldp-detail-synthetic.txt`). Shortfalls: no real coherent multi-device capture; Junos has two real short tables and no real detail sample; Arista has one real detail sample and two short tables.
- Tests: `app/test/interop-neighbors.test.ts` (unit, per vendor, merge, hostile) and `interop-neighbors-fixtures.test.ts` (every fixture through `assertUsableTopology`, then `buildSchedule` shows the imported ports; synthetic campus edges checked exactly).

Not verified: a real-browser run of the neighbours dialog (headless only: importer, layout, libavoid routes, schedule rows); real captures beyond ntc-templates; Junos detail against a real device; the dialog has no vendor selector. `test/import-controller.test.ts` still expects the `neighbors` (and `terraform`) registry entries to be stubs that throw "not implemented"; it now fails for both and belongs to the lead (filter the stub loop to `vsdx`, and point the failing-importer test at `vsdx`).
