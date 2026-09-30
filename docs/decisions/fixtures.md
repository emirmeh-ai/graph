# P0 fixtures

Status: synthetic only. Real draw.io files are still needed.

`spikes/scripts/gen-fixtures.ts` writes five `.drawio` files to `fixtures/` (repo root, shared by the tests) and `perf-200-300.json` to `spikes/fixtures/` (seeded, deterministic).
The `.drawio` files cover: typed links with device metadata, nested containers, dense spine-leaf crossings,
a multi-page file with one compressed page, and `anim_*` attributes with waypoints and `flowAnimation=1`.

Limits: hand-written to look like draw.io output. They are not produced by draw.io, so they cannot prove
round-trip fidelity. Exit criteria for the maxGraph spike need 5+ real files opened and re-saved in draw.io.

"Semantically preserved" is implemented in `packages/drawio/src/diff.ts` (tests in `packages/drawio/test`).

## Real-file set: `spikes/fixtures/real/` (2026-09-29)

No real draw.io-authored files were available, so the set is built as follows. **None of these was authored in the draw.io app.**

| File | Origin |
|---|---|
| `network-dogfood.drawio` | **Built in our app's UI** (Playwright-driven Chrome, real mouse and keyboard): 20 devices, roles/VLAN/circuit, fibre/copper/wan connectors, avoid-routing with hops, one pinned edge, DMZ group, 2 layers, align, ELK arrange. Saved with the app's Save (download path). |
| `cloud-dogfood.drawio` | **Built in our app's UI**: 11 nodes, 14 edges, 2 subnet groups, 2 layers, ELK arrange. No nested VPC group (not attempted). |
| `network-dogfood-scheduled.drawio` | (2026-09-30, Phase 1b) `network-dogfood.drawio` opened in the app and filled in **through the cable schedule table only** (Playwright-driven Chrome, keyboard): Assign IDs, then `port_a`/`port_b`/`link_type`/`cable`/`length` typed per row, one VLAN and one note. The values are invented by us to look plausible for each device role; nobody cabled this network. `semanticDiff` against the original shows only those edge attributes. |
| `hand-cisco-network.drawio` | **Hand-written** (generator in the session scratchpad) in draw.io's style: `UserObject` and `object` wrappers, `mxgraph.cisco.*` stencil shapes, `orthogonalEdgeStyle` with waypoints, `jumpStyle`, edge labels, exit/entry ports, `anim_speed`, `anim_flow`, `anim_dir`, `connector_type`. |
| `hand-swimlane-cloud.drawio` | **Hand-written**: nested `swimlane` containers (VPC > subnets), `shape=cylinder3`, HTML labels, edge label offset, dangling edge with source/target points, **compressed page**. |
| `hand-multipage-mixed.drawio` | **Hand-written**: two pages (one compressed), hidden layer, link and tooltip on a `UserObject`, curved edge, edge-label child cell, rotation, `elbowEdgeStyle`. |

`drawio-resaved/` holds the same files (six since 2026-09-30) after `draw.io.exe --export --format xml --uncompressed` (draw.io desktop, Electron). This runs draw.io's own model code on load and save, so it is a proxy for open and save, not a human GUI edit. The dogfood files also carry app-written `libavoid=1` and `connector_type` keys; `anim_*` cannot be set from the app's UI, so it is covered only by the hand-written file.
