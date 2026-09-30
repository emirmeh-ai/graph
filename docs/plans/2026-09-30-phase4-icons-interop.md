# Phase 4 plan: Icons and Interop

Date: 2026-09-30. Status: planned, not started. Source scope: `diagram-app-plan.md` (Phase 4). Inputs: `docs/decisions/p0-status.md`, `p1-icons.md`, `p1-aws-icons.md`, `p1-status.md`, `p2-status.md`. P3 stays scheduled after P5.

## Goal

1. Cloud icon packs (AWS, GCP, Azure, Cloudflare), lazy-loaded per provider, with attribution and brand rules recorded per pack. Only legally viable delivery routes are used.
2. Mermaid flowchart import using the mermaid parser and elkjs.
3. Terraform import from `terraform show -json` (plan and state JSON). Raw HCL is out of scope.
4. CDP/LLDP paste-to-topology for Cisco IOS/NX-OS, Arista EOS and Juniper Junos.
5. `.vsdx` import and export. Export is the largest item.
6. `.gravel`: formally dropped, reason recorded.

## Exit criteria

- Each importer is tested on 3+ real samples and produces an editable, routed, usable topology (defined under Verification).
- Icon licence compliance is written down for each of the four packs.
- `.vsdx` opens correctly in Visio or a compatible viewer for 3+ samples.
- `.gravel` is formally dropped with the reason recorded.

## What already helps

- `app/src/engine/arrange.ts`: `elkLayout` behind a `LayoutEngine` interface; elkjs is a lazy chunk; flat layout only.
- `MaxGraphEngine.load()` calls `scheduleRoute()`, so an importer only needs to emit edges with `libavoid=1` (`EDGE_PRESETS.avoid`). Dense graphs fall back to the cheap tier.
- `AvoidCore` runs the real wasm under vitest, so "routed" can be checked headless.
- `packages/drawio` (`DrawioFile`, `serializeDrawioFile`, `semanticDiff`) is multi-page aware.
- Cable schedule attributes (`port_a`, `port_b`, `role`, `connector_type`) receive CDP/LLDP output directly.
- `icons/index.ts`, `IconDef`, the `shape=image` data-URI convention; `engine.addIcon(icon)` takes artwork by value.
- `idb-keyval` for stored user packs; `engine/sanitize.ts` (DOMPurify); Phase 2 caps on untrusted input.
- `fflate` (MIT, transitive 0.8.3) can read and write zip, so no jszip.
- draw.io desktop is installed and can act as a second `.vsdx` reader. LibreOffice and Visio are not installed.

## Gaps

- No import pipeline, no Import menu, no paste handling.
- `FileAccess.open()` is text only and accepts only `.drawio`/`.xml`.
- No "open this `DrawioFile` as a new untitled document" path.
- ELK layout is flat; Mermaid subgraphs and Terraform nesting need compound layout.
- The engine exposes no absolute geometry, which `.vsdx` export needs.
- `IconCategory` is a closed union; the palette has no pack concept.
- GCP, Azure and Cloudflare icon terms have not been read. AWS decision stands: no bundling without written permission.
- No real samples for any new format.

## Open decisions

| # | Decision | Recommended default |
|---|---|---|
| 1 | Icon delivery: bundle or user-import | Users import the pack they downloaded themselves (zip or folder), all four providers. App ships no vendor artwork unless written terms explicitly allow redistribution inside a tool. |
| 2 | Where an import lands | New untitled document in v1. |
| 3 | Mermaid parser: full `mermaid` package or own subset parser | One-day spike; keep `mermaid` if flowchart graph is reachable through a stable path and the chunk is acceptable, else own parser with mermaid as test oracle. |
| 4 | Real samples from the user | Public permissive samples; private files in gitignored `fixtures/private/`. |
| 5 | Who checks `.vsdx` in real Visio | Automated LibreOffice/draw.io checks; user opens 3 exports in Visio, logged as owed. |
| 6 | Branch | `feature/p4-icons-interop`, in place. |

## Work packages

Sizes: S 1-3 days, M 1-2 weeks, L 3+ weeks (1 dev). One commit per task.

### 4-0. Core interop plumbing (lead, S-M, lands first)

1. `.gravel` close-out: create `docs/decisions/p4-status.md`; update `diagram-app-plan.md` P4 bullet and Open Decision 6. No code.
2. Dependencies (lead only): `fflate` direct dep of `app` and `packages/vsdx`; `mermaid` behind the 4b spike; licence rows in `p4-status.md`.
3. Shared model `app/src/interop/ir.ts`: nodes, edges, groups, direction hint, warnings list.
4. `app/src/interop/toModel.ts`: IR plus positions to `<mxGraphModel>`; groups as containers with relative geometry; edges with `EDGE_PRESETS.avoid`; attributes via `<object>`; labels plain text (`html=0`); deterministic ids.
5. `elkLayoutCompound` in `engine/arrange.ts` (new export, `elkLayout` untouched), `INCLUDE_CHILDREN`, per-node positions and group bounds; 2-level unit test.
6. `FileAccess.openBinary`, `openImported(engine, DrawioFile)`, `EditorController.importFile()` / `importText(kind, text)`; warnings shown as info notice; then `zoomFit`. Extend `test/helpers.ts` `fakeFiles`.
7. Importer registry `interop/registry.ts`: id, extensions, sniff, lazy loader; stubs for mermaid, terraform, neighbors, vsdx.
8. UI: Import select in `Toolbar.tsx` (File, Mermaid text, CDP/LLDP text); `ui/ImportTextDialog.tsx`; `'vsdx'` in `exportDiagram` via lazy stub.
9. `DiagramEngine.modelGeometry()`: absolute vertex bounds, full edge point lists in model coordinates, parent chain. Test on `network-datacenter.drawio` and a nested-group fixture.
10. `app/test/interop-quality.ts` `assertUsableTopology`: counts match; edges have source and target; no sibling overlap; engine loads under jsdom; every avoid edge routes within a time cap; save/parse/`semanticDiff` is zero; moving a vertex re-routes its edges.

### 4a. Icon packs and licence compliance (M, research first)

1. Read and record terms per provider in `docs/decisions/p4-icons.md` (URL and date, quoted terms, diagram use, redistribution in a tool, attribution wording, brand rules, decision). Not legal advice. Azure wording from memory only; verify.
2. `icons/packs/importPack.ts`: zip (fflate) or folder (`showDirectoryPicker`, fallback `webkitdirectory`). Local files only; no download.
3. Adapters `icons/packs/adapters/{aws,gcp,azure,cloudflare,generic}.ts`, verified against current kits.
4. `icons/packs/sanitizeSvg.ts`: DOMPurify SVG profile; strip scripts, handlers, `foreignObject`, external refs; size caps.
5. `icons/packs/store.ts`: idb-keyval, manifest plus separate blob per pack; remove/replace; store kit date and origin.
6. Palette: `IconDef.category` to `string`, `pack?: string`; collapsible section per pack, lazy on expand; Import/Remove pack; per-pack terms note; never recolour.
7. Tests on synthetic trees in `fixtures/interop/icon-packs/` (original placeholder SVGs, no vendor art); hostile SVGs; lazy loading; round trip.

### 4b. Mermaid flowchart import (M)

1. One-day spike deciding Open Decision 3 (chunk size, jsdom, whether `@mermaid-js/parser` covers flowchart).
2. `interop/mermaid/parse.ts`: `graph`/`flowchart` TD/TB/BT/LR/RL; node shapes; edge kinds incl. chained and `A & B --> C`; nested subgraphs. `classDef`/`style`/`click`/`linkStyle` ignored with warnings; other diagram types refused.
3. `interop/mermaid/toIr.ts`, then compound layout and `toModel`.
4. Security: plain-text labels, no HTML passthrough, never evaluate `click`, input size cap.
5. Parser unit tests plus `assertUsableTopology`.

### 4c. Terraform import (M)

1. `interop/terraform/parse.ts`: state (`values.root_module`, `child_modules`) and plan (`planned_values`, `configuration` references); check `format_version`.
2. Edges from `depends_on`, configuration references, and id/arn matching in state; dedupe, drop self-edges, skip data sources.
3. `containment.ts`: AWS VPC > subnet > instance/ENI; Azure RG > vnet > subnet; GCP network > subnetwork; modules as optional groups.
4. `typeMap.ts`: resource type to neutral icon id plus provider service key; use imported pack icon if present (after 4a).
5. Secrets: allow-list attributes only (`tf_address`, `tf_type`, name, region, CIDR, id); never copy `sensitive_values`; test with seeded secret.
6. Guard: warn above 500 resources, offer modules collapsed.
7. Parser tests plus `assertUsableTopology`.

### 4d. CDP/LLDP paste-to-topology (M)

1. Parsers in `interop/neighbors/`: IOS/NX-OS `show cdp neighbors detail`; Cisco/Arista `show lldp neighbors detail`; Junos LLDP; short-table fallbacks; vendor auto-detect with override.
2. Local device name: split by prompt lines, ask hostname when absent; normalise names and interface names.
3. Merge: link seen from both ends is one edge; parallel links stay separate with a LAG-hint warning; neighbours without output become leaves.
4. Attributes: edges `port_a`, `port_b`; vertices `role` from capabilities, `mgmt_ip`, `platform`, `os_version`.
5. UI via `ImportTextDialog`; no global Ctrl+V in v1.
6. Per-vendor tests, multi-device merge test, `assertUsableTopology`, cable schedule shows imported ports.

### 4e. `.vsdx` export (L, riskiest; new `packages/vsdx/`)

1. Skeleton with fflate (content types, rels, docProps, document, pages) holding a rectangle, ellipse and connector. Open in real Visio in week 1, plus LibreOffice Draw and draw.io desktop. Evaluate `ts-visio` for half a day.
2. Shapes: local geometry for rect, rounded, ellipse, diamond; PinX/PinY/Width/Height/LocPin; px to inches, Y-up; fill, line, dash, text (HTML flattened), rotation.
3. Connectors: 1-D shapes, polyline from `modelGeometry()`, `Connects` glue, arrowheads; no hops.
4. Groups with relative coordinates; layers to Visio layers if the skeleton check passes, else flattened with warning.
5. Images: PNG ForeignData under `visio/media`; injected rasteriser.
6. Custom attributes to Shape Data.
7. All pages exported.
8. Documented fallbacks for unsupported styles; count shown after export.

### 4e'. `.vsdx` import (M-L, same package, after skeleton)

1. Read zip with fflate; follow OPC rels.
2. Resolve Master and stylesheet inheritance using formula results only (never evaluate formulas).
3. Flip Y, convert units, apply group offsets.
4. Basic geometries to native styles; others to sanitised SVG path image; ForeignData to `shape=image`.
5. `Connects` to edges with `libavoid=1`, unpinned; text to plain labels.
6. Pages to `DrawioFile.pages`; Shape Data to attributes.
7. draw.io importer (Apache-2.0) as reading reference only; keep NOTICE if code is ported; do not use its stencils.
8. Guards: cap zip entries, uncompressed size, shape count; XML with no DOCTYPE/ENTITY.
9. Tests: samples via `assertUsableTopology`; export, import, `semanticDiff` on our fixtures.

## Order and parallelism

- Wave 0 (lead, about 1 week): 4-0, 4a terms reading, 4b spike.
- Wave 1 (3 agents): 4e export (`packages/vsdx/src/export*`), 4a packs (`app/src/icons/packs/**`, `IconPalette.tsx`, `icons/types.ts`), 4b Mermaid (`app/src/interop/mermaid/**`).
- Wave 2 (3 agents): 4c Terraform, 4d neighbors, 4e' vsdx import. 4c-4 waits for 4a.
- Shared-file rule: only the lead edits `state/editor.ts`, `Toolbar.tsx`, `App.tsx`, `MaxGraphEngine.ts`, `DiagramEngine.ts`, `engine/arrange.ts`, `interop/registry.ts`, `interop/ir.ts`, `package.json`, lockfile. No other agent runs `npm install`.
- Each agent owns `fixtures/interop/<format>/` with `SOURCES.md`, uses its own vite port (5191-5196), runs only its own tests, commits only its own paths, never stashes/checkouts/resets/kills node by name.
- Priority if short: 4-0, 4e export, 4d, 4c, 4b, 4a, 4e' last.

## Fixture sourcing

Every committed file gets origin and licence in `fixtures/interop/<format>/SOURCES.md`. No clear licence means gitignored `fixtures/private/`. All licences to verify before commit.

| Format | Sources | Notes |
|---|---|---|
| Mermaid | Mermaid docs examples (MIT); MIT/Apache repo READMEs | Aim for 5: small, nested, LR, chained, 50+ nodes |
| Terraform | plan then `show -json` on terraform-aws-modules, azurerm and Google examples; optional LocalStack state | Fake creds, scrub, record versions |
| CDP/LLDP | ntc-templates test data (Apache-2.0) | Single devices only; coherent multi-device needs lab captures or containerlab; else synthetic and say so |
| `.vsdx` import | Apache POI test-data; user Visio files; draw.io exports (labelled draw.io-written) | Need 3+ Visio-authored |
| `.vsdx` export | Our 5 real-set files, `network-dogfood-scheduled`, nested-group fixture | LibreOffice, draw.io desktop, user in Visio |
| Icon packs | Synthetic trees only | Real kits tested by hand then deleted |

## Verification

- "Editable, routed, usable" = `assertUsableTopology` passes on every sample plus a browser check (ecc:e2e-runner, Playwright, frozen `vite build` + `vite preview`): import, screenshot, drag a node and see re-route, edit a label, save and reopen, and for CDP/LLDP confirm ports in the cable schedule.
- Parser tests cover valid, malformed, oversized and hostile input (script labels, `click`, XML entities, zip bombs, Terraform secrets).
- `.vsdx` export: structural checks, own re-import counts equal, LibreOffice headless convert with labels in PDF, draw.io desktop opens it, then user Visio check on 3 samples.
- Review loop: implementer, `ecc:typescript-reviewer` and `ecc:security-reviewer`, fixes. Lead re-runs tests and `tsc` after every agent report.
- Close-out: `docs/decisions/p4-status.md` with verified results, failures, unchecked items; update `diagram-app-plan.md`; merge only on explicit user OK.

## Risks

| Risk | Level | Mitigation |
|---|---|---|
| Visio refuses files other readers accept | High | Minimal skeleton in real Visio week 1; grow one feature at a time; golden file in tests |
| `.vsdx` import complexity | High | Formula results only; unknown geometry as sanitised path image; report skipped items |
| Icon terms forbid bundling | High | User-imported packs by default; everything recorded in `p4-icons.md` |
| Mermaid heavy, internal flowchart API | Medium | Spike; lazy chunk; pinned version; own-parser fallback |
| No coherent real multi-device or Visio-authored samples | Medium | Ask user early; ntc-templates, Apache POI, containerlab; name shortfall |
| Terraform state leaks secrets | Medium | Allow-list, honour `sensitive_values`, seeded-secret test |
| Large imports overload ELK or router | Medium | Size warning; collapse modules; cheap tier |
| Kit layouts change between releases | Low-Medium | Adapter per provider plus generic fallback; store kit date |
| Ported draw.io code brings NOTICE obligations | Low | Reference only; keep NOTICE if ported |
| Parallel agents collide | Low | Lead owns shared files and installs; registry stubs in Wave 0 |

## Still owed from earlier phases

draw.io GUI round trip (P0/P1/P2), P0 target-hardware definition, real user `.drawio` networks (P1b). None blocks P4. `.vsdx` export checks benefit from the draw.io GUI check being done first.
