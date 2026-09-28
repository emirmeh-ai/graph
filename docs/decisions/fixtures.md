# P0 fixtures

Status: synthetic only. Real draw.io files are still needed.

`spikes/scripts/gen-fixtures.ts` writes five `.drawio` files to `fixtures/` (repo root, shared by the tests) and `perf-200-300.json` to `spikes/fixtures/` (seeded, deterministic).
The `.drawio` files cover: typed links with device metadata, nested containers, dense spine-leaf crossings,
a multi-page file with one compressed page, and `anim_*` attributes with waypoints and `flowAnimation=1`.

Limits: hand-written to look like draw.io output. They are not produced by draw.io, so they cannot prove
round-trip fidelity. Exit criteria for the maxGraph spike need 5+ real files opened and re-saved in draw.io.

"Semantically preserved" is implemented in `packages/drawio/src/diff.ts` (tests in `packages/drawio/test`).
