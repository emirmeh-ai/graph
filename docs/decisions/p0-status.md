
# Phase 0 status

Date: 2026-09-28. Evidence is in `spikes/` (scripts, tests, fixtures). "Verified" means observed this session. Nothing here has been checked against real draw.io files or the draw.io app.

## Exit criteria

| Criterion | Status |
|---|---|
| Engine chosen with written go/no-go | **GO: maxGraph, with one known loss to fix (see "Real-file check") and a human GUI round trip still owed.** |
| libavoid re-routes 200/300 in under 100 ms, stored as waypoints draw.io keeps | **Revised gate accepted (2026-09-28).** Gate as written fails: self-compiled -O3 build is no faster than npm, only crossing-penalty-off + nudging-off meets 100 ms (tidy graph), dense meshes miss it regardless. Adopting the 4-part revised gate in `p0-libavoid-spike.md` (two quality tiers, Web Worker + cancellation, neighbourhood routing while dragging, dense meshes auto-degrade to cheap mode). Not yet built. Waypoint storage in draw.io still untested. |
| `anim_*` + waypoints preserved 100% through a draw.io edit/save | **Passes on the proxy (2026-09-29): 5/5 files, including `anim_*` and waypoints (hand-written file), through draw.io desktop's CLI export.** Not a human GUI edit; see "Real-file check". |
| Every component confirmed with licence or replaced | **Done, with two flagged items** (below). |
| libavoid distribution model fixed | **Decided and confirmed by the user 2026-09-30:** separate replaceable `.wasm` (engineering position, not legal advice). See below. |
| `.gravel` go/no-go | **NO-GO** (below). |

## Real-file check (2026-09-29)

Set: 5 files in `spikes/fixtures/real/` (2 built in our own app, 3 hand-written; **none authored in draw.io**, see `fixtures.md`). Each was re-exported by draw.io desktop (`draw.io.exe --export --format xml --uncompressed`, which runs draw.io's own model load/save code) into `drawio-resaved/`. Then each original and each draw.io copy was passed through our real app code (open, engine, save) and compared with `semanticDiff`. Tests: `app/test/real-fixtures.test.ts`; scripts: `spikes/scripts/spike-drawio-resave.mjs`, `spike-maxgraph.mjs` (`FIXTURE_DIR=../fixtures/real/`).

| File | original vs draw.io re-save | our round trip, original | our round trip, draw.io copy |
|---|---|---|---|
| network-dogfood | PASS | PASS (after fix) | PASS (after fix) |
| cloud-dogfood | PASS | PASS (after fix) | PASS (after fix) |
| hand-cisco-network | PASS | PASS | PASS |
| hand-swimlane-cloud | PASS | PASS | PASS |
| hand-multipage-mixed | PASS | PASS | PASS |

**The only loss:** the trailing `=`/`==` base64 padding of `image=data:image/svg+xml,...` styles is dropped when we open a file (maxGraph splits `key=value` at every `=`). Nothing else differs: ids, parents, labels, custom attributes (`anim_*`, `connector_type`), style keys/values, geometry and waypoints, multi-page, compressed pages, hidden layers. The images still decode (padding is optional in browsers), and the browser opens all five draw.io copies without a notice, but this is a real byte-level loss on every icon shape. It is fixable in our layer (protect `=` in style values before import, or restore the padding) and was pinned by an `it.fails` test, now a normal passing test. **Fixed afterwards (2026-09-29):** `=` is masked around maxGraph's style parser on load; all five files now round-trip with zero differences.

Limits, stated plainly: draw.io's CLI export is a proxy, not a person opening, editing and saving in the GUI or in web draw.io. Stencil shapes (`mxgraph.cisco.*`) render as plain squares in our app and swimlane headers render badly, so the visual side is not preserved even though the data is. The hand-written files are not evidence about what draw.io writes.

## Engine: maxGraph (GO, conditions above)

Verified with `spikes/scripts/spike-maxgraph.mjs` under jsdom, six synthetic `.drawio` files (network, nested containers, dense edges, multi-page + compressed page, `anim_*`, and a stress file with bare style tokens, HTML entities, `UserObject`, hidden layer, edge label offset, source/target points, unicode):
- Import of draw.io XML works, including compressed pages and `<object>`/`<UserObject>` custom attributes.
- **`ModelXmlSerializer.export()` does not write draw.io format.** It writes maxGraph's own `<GraphDataModel><Cell ... _x=...>`. We must write our own exporter. `spikes/src/drawio-export.ts` is a working ~100-line spike; all six files round-trip semantically.
- Import changes types: style values become numbers (`"0.50"` becomes `0.5`, `"12.0"` becomes `12`), and `visible="0"` becomes `0` not `false`. Handled by comparing numeric values numerically, and by testing falsiness in the exporter. Textual style output can differ from the input.
- Package: `@maxgraph/core` 0.24.0, Apache-2.0, last published 2026-07-08 (active), still pre-1.0.

Not verified: real draw.io-authored files, editing (only load and save), browser rendering, opening our output in draw.io. Fallback stays the draw.io fork (Apache-2.0; name and logo not usable).

Decision after the real-file check: keep maxGraph. The one loss is small and fixable in our code, so the fork is not needed. Still owed before calling it final: one human GUI open/edit/save in draw.io desktop and web.

## libavoid (open)

See `p0-libavoid-spike.md`. Built from source with Emscripten at -O3 (with and without asserts): same speed as the npm build, so the build is not the cause. A tidy 200/300 graph re-routes in ~175-250 ms at full quality and ~80 ms with crossing penalty and nudging off. Dense random meshes never finish at full quality.

Distribution model (decision): ship `libavoid.wasm` as a separate file loaded at runtime, publish its source and build scripts, keep it replaceable by the user. Risk: whether a wasm module counts as a replaceable dynamic library under LGPL-2.1 is not settled; search results show it is treated as unclear and lawyer-review territory. Adaptagrams also states it dual-licenses commercially ("for a fee we can provide them under a less-restrictive commercial license", contact the authors). That is the fallback if we want no LGPL obligations. Confirmed by the user on 2026-09-30: we ship the separate `.wasm`; a legal check before a public release is still advisable.

## Licence audit

Sources: npm registry metadata (fetched this session) and primary pages via web fetch (a summariser, so quotes are as reported).

| Component | Licence | Notes |
|---|---|---|
| maxGraph | Apache-2.0 | npm |
| draw.io (jgraph/drawio) | Apache-2.0 | LICENSE file. Trademark and its stencil libraries: not to be used. |
| libavoid / adaptagrams | LGPL-2.1-or-later | Repo statement. Commercial dual licence offered. |
| libavoid-js | LGPL-2.1-or-later | npm. 0.5.0-beta.5, published 2026-02-23. Single-maintainer wrapper (small project). |
| elkjs | **EPL-2.0 OR GPL-3.0-or-later** | npm. We take EPL-2.0. LICENSE.md in the package is EPL-2.0. Obligations (source availability for modified EPL files, licence notice) not reviewed. P1 Task 3: used unmodified as an npm dependency (`elkjs/lib/elk.bundled.js`, lazy-loaded for Arrange); the licence notice ships with the package. |
| mermaid | MIT | npm and repo LICENSE. Current 12.0.0. |
| gifenc | MIT | Last published 2022-05. Works, unmaintained. |
| mp4-muxer, webm-muxer | MIT | **Deprecated** by their author: "superseded by Mediabunny". |
| mediabunny | **MPL-2.0** | Active (1.60.0, 2026-09-25). MPL is file-level copyleft: modified MPL files must stay MPL. Fine for use as a dependency. |
| gif.js | MIT | 2022, unmaintained. |
| jszip | MIT OR GPL-3.0-or-later | Take MIT. |
| fast-xml-parser | (installed as dev dep) | Not audited beyond npm. |
| DOMPurify | **MPL-2.0 OR Apache-2.0** | npm 3.4.16 (added 2026-09-30); LICENSE and LICENSE-MPL ship in the package. We take Apache-2.0. Used unmodified to sanitise HTML labels before rendering (`app/src/engine/sanitize.ts`). It was already in the lockfile as an optional dependency of jsPDF. |
| Drawbridge v0.71.0+ | **PolyForm Shield 1.0.0** | Verified on its licences page: "The one thing you may not do is use it to provide a product that competes with Drawbridge." v0.70.0 and earlier: Apache-2.0. Do not use v0.71+ code. Reading v0.70.0 for reference would still need the tag and grant confirmed in the repo; not done. |
| AWS Architecture Icons | No redistribution licence found | Read 2026-09-29, see `p1-aws-icons.md`. Use is permitted "to create architecture diagrams". The package has no licence file. Site Terms and Trademark Guidelines (§4, §10, §15) grant no right to bundle the icons in a distributed app. **Not bundled**; needs written AWS permission (trademarks@amazon.com). Download is now a direct link with no click-through. GCP, Azure and Cloudflare kits not checked. |

Flagged: (1) LGPL and wasm above; (2) icon-kit terms not read.

## `.vsdx` options (survey only)

npm, all MIT: `vsdx-js` (parse, 2025-10), `ts-visio` (create, 2026-03), `cytoscape-vsdx` (export), `@mdgate/visio` (convert, active). Commercial and not usable: `@yfiles/vsdx-export`, `aspose.diagram`. draw.io's own importer (Apache-2.0) is the unexplored, likely best reference for import. Export fidelity is the hard part and is untested. Nothing chosen.

## GIF/video encoders (survey only)

Mediabunny (MPL-2.0, active, replaces mp4-muxer/webm-muxer) plus WebCodecs for video. `gifenc` (MIT, stale) for GIF. `MediaRecorder` as fallback. Nothing benchmarked.

## `.gravel`: NO-GO

gravelgraph.com states diagrams are "self-contained `.gravel` files" and lists no schema, API, repository, or licence. No public spec turned up in search. Reverse-engineering the format from user files would be a clean-room risk against a closed tool. Revisit only if the author publishes a spec or grants permission.

## What is still needed

1. ~~Real `.drawio` files~~ **Done as a substitute 2026-09-29** (5 files, none draw.io-authored). Real files from the user's own work are still better.
2. **Manual draw.io check (still open):** open our exported file in draw.io, edit, save, and diff with `semanticDiff`. The CLI proxy passed 5/5, including `anim_*` and waypoints.
3. ~~Fix the base64 padding loss on open.~~ Done.
4. ~~libavoid gate decision~~ **Decided 2026-09-28: revised gate accepted.** Next: build the two-tier router (Web Worker + cancellation + neighbourhood routing while dragging).
