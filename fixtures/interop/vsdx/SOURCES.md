# VSDX fixtures: origin and licence

The `.drawio` inputs come from this repository; the `.vsdx` files are its own export output (written by
`packages/vsdx`, deterministic clock) kept as goldens for opening in real Visio. No third-party content.

| File | Origin | Licence | Covers |
|---|---|---|---|
| `nested-groups.drawio` | written for this repo (no third-party text) | same licence as this repository | two pages, nested groups (`g1` > `g2` > `n1`), ellipse, rhombus with `<br>` label, icon-style text label below a shape, two named layers, edge with waypoints, dashed red open-arrow edge, `<UserObject>` custom attributes (`role`, `site`) |
| `nested-groups.vsdx` | generated from `nested-groups.drawio` (exported 2026-09-30) | same licence as this repository | golden: groups, layers, Shape Data, labelled connectors; exports with no warnings |
| `network-datacenter.vsdx` | generated from `fixtures/network-datacenter.drawio` (exported 2026-09-30) | same licence as `fixtures/network-datacenter.drawio` | golden: a real 16-shape 48-connector file; export warns "16 stencil shapes drawn as plain rectangles" |
| `multipage-compressed.vsdx` | generated from `fixtures/multipage-compressed.drawio` (exported 2026-09-30) | same licence as `fixtures/multipage-compressed.drawio` | golden: multi-page file whose pages are stored deflated+base64 in the source |
