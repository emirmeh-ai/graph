# Diagram App: Build Plan (Revision 3, open-source stack)

A free, offline-first tool for architecture and network diagrams. It combines Drawbridge's network features (auto-routed orthogonal connectors with line hops, typed links, cable schedules, device metadata, `.drawio` native) with GravelGraph's animated data flow (animated flows, presentation mode, animated embeds, GIF/video export).

We build it ourselves from open-source components. We do not fork either source tool.

## Why not fork Drawbridge

- Drawbridge v0.71.0 and later is under **PolyForm Shield 1.0.0**, which forbids using the code to provide a competing product. Our product competes with it. Only v0.70.0 and earlier were Apache-2.0. (Source: drawbridge.fortiknight.com/licenses, read via a web-fetch summary; re-read the page and the repo's LICENSE before relying on it.)
- GravelGraph appears to be closed source. We reimplement its features from public behaviour and never copy code or assets.
- Features and file formats are not protected; code and assets are. Rule for the team: do not copy or port code from Drawbridge v0.71+ or GravelGraph. Reading v0.70.0 (Apache-2.0) for reference is allowed only after a P0 check that the tag and grant are real.
- The author is worth contacting (see Open Decisions), but nothing in this plan depends on the answer.

## Open-Source Component Choices

Status: **verified** = licence read from the project's own page this session; **verify** = expected, but must be confirmed in Phase 0.

| Need | Component | Licence | Status | Notes |
|---|---|---|---|---|
| Diagram engine (SVG, draw.io XML compatible) | **maxGraph** (`@maxgraph/core`) | Apache-2.0 | verified | Pre-stable, "work in progress". Tree-shakable TypeScript, XML-compatible with mxGraph/draw.io. Phase 0 must prove it. |
| Fallback engine | **draw.io / jgraph/drawio** | Apache-2.0 | verified | Code is forkable. The name and logo are a registered trademark and must not be used. Its stencil and icon libraries may not be used in Atlassian products, so we do not bundle them. The team accepts no outside PRs, so a fork means we own every merge. |
| Orthogonal routing | **libavoid-js** (libavoid C++ compiled to WASM via WebIDL) | LGPL-2.1 | verified | Small repo (about 41 commits at check time), so check maintenance. Alternative: compile libavoid ourselves from adaptagrams with Emscripten. Ship as a separate, replaceable `.wasm`, and publish source and build scripts. |
| Initial auto-layout | **elkjs** | EPL-2.0 | verified (search result) | For "arrange" and for imported graphs with no coordinates. Confirm the EPL obligations in P0. |
| Mermaid import | **mermaid** parser | MIT | verify | Use its parser to get graph structure, then lay it out with elkjs. |
| Terraform import | Our own parser of `terraform show -json` | n/a | n/a | No library needed. Raw HCL is out of scope for v1. |
| CDP/LLDP paste | Our own text parser | n/a | n/a | Test on real Cisco, Juniper and Arista output. |
| `.vsdx` import/export | To be surveyed | unknown | verify | Nothing chosen. P0 must survey OSS options. draw.io's own importer is Apache-2.0 and worth reading first. Export is the hard part. |
| GIF/video encoding | WebCodecs + a WebM/MP4 muxer, plus a GIF encoder in a worker | unknown | verify | Pick libraries in P0 (candidates: gifenc, mp4-muxer, webm-muxer). Fall back to MediaRecorder. |
| Animation | Our own SVG overlay and timeline | ours | n/a | Samples the routed path. One clock drives everything. |
| UI shell | React + TypeScript + Vite (+ Zustand, Tailwind optional) | MIT-family | verify | We own the shell, so we choose. Keep the engine independent of React. |
| PWA / offline | Service worker (Workbox or vite-plugin-pwa), File System Access API, IndexedDB | MIT/Apache | verify | |
| Desktop | Tauri | MIT/Apache-2.0 | verify | |
| Cloud icons | Official AWS, GCP, Azure, Cloudflare kits | provider terms | verify | Brand guidelines and attribution rules per provider. |
| Ruled out | tldraw SDK | needs a licence for production use | verified | Not usable in a free product without a licence. |
| Ruled out | React Flow as the core | MIT | verified | Fine licence, but `.drawio` fidelity would be a permanent cost. Reconsider only if maxGraph fails and we drop draw.io compatibility. |

## Tech Stack Summary

| Layer | Choice |
|---|---|
| Engine | maxGraph (fallback: draw.io fork) |
| Routing | libavoid via libavoid-js, separate `.wasm` |
| Layout | elkjs |
| Animation | Own SVG overlay, one `requestAnimationFrame` clock, timeline model |
| File format | `.drawio` XML canonical. Animation data as `anim_*` attributes. Routes saved as explicit waypoints. |
| Shell | React + TypeScript + Vite |
| Offline | Service worker + File System Access API + IndexedDB autosave. No login, no telemetry. |
| Desktop / self-host | Tauri + Docker (`docker compose up -d`) |
| Collaboration | Deferred |

## Feature Coverage Matrix

| Feature | Source | Phase | Component |
|---|---|---|---|
| Orthogonal auto-routing, live re-route while dragging | Drawbridge | P1 | libavoid-js |
| Line hops at crossings | Drawbridge | P1 | Own rendering on routed paths |
| Manual waypoint override | Drawbridge | P1 | maxGraph |
| `.drawio` open/save | Drawbridge | P1 | maxGraph XML |
| Typed connectors (IPsec/LAG/wireless/HA) | Drawbridge | P1 | Style presets + metadata |
| Device role/VLAN/circuit metadata | Drawbridge | P1 | Cell attributes + panel |
| Groups/containers/layers/align | Drawbridge | P1 | maxGraph |
| Autosave, light/dark | Drawbridge | P1 | IndexedDB, CSS tokens |
| PNG/SVG/PDF export | Both | P1 | maxGraph + PDF lib |
| Cable schedule + PDF with schedules | Drawbridge | P1b | Own table view |
| Animated data flow, play/pause/scrub | GravelGraph | P2 | Own overlay |
| Link speed on connectors (presets or custom text, badge, schedule column) | Neither | P2b | Own attribute + render layer |
| Animation scaled to link speed (log-scale velocity and density) | Neither | P2b | Own overlay |
| Presentation mode | GravelGraph | P3 | Own |
| Embed with live animation | GravelGraph | P3 | Own viewer bundle |
| GIF/video export (WebM + GIF; no MP4) | GravelGraph | P3 | WebCodecs + own WebM muxer, own GIF encoder |
| AWS/GCP/Azure/Cloudflare official icons | GravelGraph | P4 (AWS starter set in P1) | Provider kits |
| Mermaid / Terraform import | GravelGraph | P4 | mermaid parser, own JSON parser |
| CDP/LLDP paste-to-topology | Drawbridge | P4 | Own parser + elkjs |
| `.vsdx` import/export | Drawbridge | P4 | To be surveyed |
| `.gravel` import | GravelGraph | Dropped (see `docs/decisions/p4-status.md`) | n/a |
| PWA install, desktop, Docker | Both | P5 | Workbox, Tauri, Docker |
| Encrypted CRDT collaboration, drift detection, cost overlay | Neither | Deferred | n/a |

## Durations

**All durations are estimates.** Team size is unconfirmed, so each phase gives a 1-dev and a 2-3-dev range. Building the editor ourselves is the biggest cost. Dropping the fork adds roughly 5-8 weeks over the earlier fork-based plan.

| Phase | 1 dev | 2-3 devs |
|---|---|---|
| P0 Foundation & Spikes | 2-3 wks | 2-3 wks |
| P1 Editor Core | 9-13 wks | 6-9 wks |
| P1b Cable schedules | 2-3 wks | 1-2 wks |
| P2 Animation | 4-6 wks | 3-4 wks |
| P2b Link speed (network mode) | 3-4 wks | 2-3 wks |
| P3 Presentation, Embed, GIF/Video | 5-8 wks | 3-5 wks |
| P4 Icons & Interop | 7-11 wks | 4-7 wks |
| P5 PWA, Packaging | 3-5 wks | 2-3 wks |
| **Total** | **~35-53 wks** | **~23-36 wks** |

## Phase 0: Foundation & Spikes (2-3 weeks)

- **maxGraph spike**: open 5+ real `.drawio` files (network and cloud), edit, save, re-open in draw.io desktop and web. Check for lost cells, styles and custom attributes. Check that maxGraph's remaining differences from mxGraph don't hurt us.
- **libavoid-js spike**: route a 200-node / 300-edge graph in the browser. Check hops, nudging and re-routing while a node is dragged. Check the maintenance status of libavoid-js and decide between using it and building libavoid ourselves.
- **Animation-metadata spike**: store `anim_*` attributes and libavoid routes as explicit waypoints. Save, open and edit in draw.io, re-open in our app. Also test draw.io's native `flowAnimation=1` style so draw.io users see some motion.
- **Licence and component audit**: confirm every **verify** row in the component table. Read Drawbridge's LICENSE and licenses page directly. Confirm libavoid LGPL-2.1 obligations for a separately shipped `.wasm`, elkjs EPL-2.0 obligations, and the icon-kit terms.
- **Survey `.vsdx` options** and the GIF/video encoder libraries.
- **`.gravel` feasibility**: is the schema public or documented? Are legitimate samples available? Go/no-go.
- **Define "semantically preserved"**: same cell ids, parents, labels and custom attributes; same style keys and values (order ignored); geometry and waypoints within 1px. Not byte-identical.
- **Decide the engine**: maxGraph, or fall back to the draw.io fork.

**Exit criteria:**
- Engine chosen (maxGraph or draw.io fork) with a written go/no-go and reasons.
- libavoid-WASM re-routes the 200/300 graph in under 100ms, and the route is stored as waypoints that draw.io keeps.
- `anim_*` data and waypoints are semantically preserved in 100% of the test files after a draw.io edit/save cycle. If not, we choose between a sidecar file and one embedded JSON attribute.
- Every component in the table is either confirmed with its licence or replaced.
- Libavoid distribution model fixed: separate `.wasm`, source and build scripts published, user-replaceable.
- Written go/no-go for `.gravel` import.

## Phase 1: Editor Core (1 dev 9-13 wks / 2-3 devs 6-9 wks)

- Canvas on the chosen engine: drag and drop, libavoid routing with live re-route, line hops, manual waypoint override. *Status: libavoid routing is implemented, with live re-route while dragging (cheap-tier preview routes, full tier on drop), line hops, and manual waypoint pinning (see `docs/plans/2026-09-28-libavoid-integration-design.md`, Implementation notes). Browser-verified 2026-09-29.*
- Typed connectors as style presets, device role/VLAN/circuit metadata with an editing panel. *Status: done (fibre/copper/wan presets, properties panel; see `docs/decisions/p1-status.md`).*
- Groups, containers, layers, align and arrange (elkjs for arrange). *Status: done.*
- `.drawio` open/save, PNG/SVG/PDF export, File System Access API save, IndexedDB autosave, light/dark theme. *Status: done; round trip through the draw.io app itself not yet checked.*
- Starter icon set: basic network devices plus AWS, lazy-loaded. *Status: 22 original vendor-neutral icons done. AWS dropped from Phase 1 (decision 2026-09-29): the AWS terms allow drawing diagrams with the icons but do not clearly allow bundling them in an app, so we ship generic icons only (`docs/decisions/p1-aws-icons.md`).*
- Invariant: no login, no network calls. The editor works fully offline.

**Exit criteria:**
- Create, save, reload and edit a diagram entirely offline with zero data loss.
- A diagram round-trips through draw.io semantically preserved.
- PNG/SVG/PDF export visually matches the on-screen render.
- Dogfood: build one real network diagram and one real cloud diagram end to end with no editor blockers.

## Phase 1b: Cable Schedules (1 dev 2-3 wks / 2-3 devs 1-2 wks)

- Schedule table generated from connector and device metadata, editable in place.
- PDF export with the schedule attached.

**Exit criteria:** the schedule matches the metadata in the diagram for 3+ real sample networks.

*Status (2026-09-30): scope built and verified; the exit criterion passes on 6 network files, but none was authored by a real user outside this project. The table is editable in place with one undo step per edit and has From/To role and Label columns, whole-diagram/layer/selection scope, and spreadsheet keys. The PDF has the diagram page plus schedule pages, checked in Chrome with 150 cables. It stays responsive at 500 rows. Waiting on real `.drawio` networks. See `docs/decisions/p1b-status.md`.*

## Phase 2: Animation (1 dev 4-6 wks / 2-3 devs 3-4 wks)

- Flow model: each edge carries one or more flows (id, colour, speed, direction, particle or dash style, start offset), stored as `anim_*` attributes.
- Renderer: SVG overlay sampling the routed path with `getPointAtLength`, re-sampled when routes change.
- One timeline clock; play, pause and scrub controls.
- Animation colours must meet contrast in both themes.

**Exit criteria:**
- 10+ concurrent flows hold 60fps on the target hardware (defined in P0).
- Play/pause/scrub stay correct when edges are added, removed or re-routed during playback.
- Animated files round-trip through draw.io semantically preserved.

## Phase 2b: Link Speed, Network Mode (1 dev 3-4 wks / 2-3 devs 2-3 wks)

Added 2026-10-02 at the user's request: animation shows only dots, which suits workflows with shapes but not networks. Full plan: `docs/plans/2026-10-02-link-speed-animation.md`. Runs before P3 because the embed and GIF/video work must render the badge.

- Connector attributes `link_speed` (free text, normalised when it parses) and `link_speed_bps` (derived, numeric, for sorting), stored as `<object>` attributes.
- One combobox (presets 10 Mbps, 100 Mbps, 1 Gbps, 10 Gbps, 100 Gbps plus free text) in the properties panel and the cable schedule column. Bulk apply to a selection in one undo step.
- Speed badge on the edge, drawn as a derived layer (not a saved cell), placed to avoid labels, line hops and other badges. Included in SVG, PNG and PDF export and in the schedule PDF and CSV.
- Flows can match link speed: dot velocity and density on a log scale. Dots and dashes stay the only styles. Speed is nominal capacity, not load.
- CDP/LLDP and Terraform importers prefill speed conservatively; a "Detect speeds from labels" action for existing diagrams.

**Exit criteria:**
- Preset or custom speed can be set from the panel and the schedule by keyboard alone; bulk apply is one undo step.
- `link_speed` survives save, reopen and a draw.io edit/save cycle, semantically preserved.
- Badge meets 4.5:1 text contrast in both themes and avoids the edge's label, hops and other badges in tests; exports match the screen.
- 10 flows matching link speed hold 60fps; 100 flows at 100 Gbps stay within the Phase 2 measured limit.
- `ecc:a11y-architect` review has no blocking findings.

*Status (2026-10-02): plan only, not started. 13 open decisions with defaults are listed in the plan file.*

## Phase 3: Presentation, Embed, GIF/Video (1 dev 5-8 wks / 2-3 devs 3-5 wks)

- Presentation mode: fullscreen, editor UI hidden, keyboard stepping through scenes (named flow sets or layers).
- Embed: a standalone read-only viewer bundle used through an iframe or web component; loads a `.drawio` file from a URL or inline and plays the animation.
- GIF/video export: step the timeline with a fixed clock, render frames offscreen, encode WebM/MP4 via WebCodecs and GIF in a worker; MediaRecorder as fallback. The range is wide on purpose; this work is usually underestimated.

**Exit criteria:**
- Exported clips match live playback frame for frame at the chosen fps.
- A 10s 1080p clip exports within a time target set in P0 (starting target: under 60s).
- The embed works offline once loaded and meets a size budget set in P0.
- Presentation mode steps through 5+ scenes with no animation drift.

*Status (2026-10-09): code complete, reviewed and checked in a real Chrome; on `feature/p3-presentation`, not yet merged to `main`. Scenes (flow sets and layers, stored as the `anim_scenes` document attribute) and fullscreen presentation mode, the `<graph-viewer>` web component and iframe page (size budget 188,000 B gzip, measured 164,119 B; offline after first load), and WebM and GIF export with a dialog are built. A 10 s 1080p 30 fps WebM exported in 6.0 to 6.6 s on this machine (target 60 s; target hardware is still undefined). No MP4 (the published muxers are deprecated); GIF and WebM only. Open: MP4, the nginx `/viewer/` block (unrun), who may embed the iframe page, and the earlier owed items (draw.io GUI round trip, hardware definition, Visio check). The review also fixed an `exportSvg` shift under zoom that affected PNG, SVG and PDF export. See `docs/decisions/p3-status.md`.*

## Phase 4: Icons & Interop (1 dev 7-11 wks / 2-3 devs 4-7 wks)

- Official AWS, GCP, Azure and Cloudflare icon packs, lazy-loaded per provider, with attribution and brand rules recorded per pack.
- Mermaid import (flowchart subset first) through the mermaid parser and elkjs.
- Terraform import from `terraform show -json`.
- CDP/LLDP paste-to-topology.
- `.vsdx` import and export using the library chosen in P0. Export is expected to be the largest item.
- `.gravel` import: dropped (see `docs/decisions/p4-status.md`).

**Exit criteria:**
- Each importer is tested against 3+ real samples and yields an editable, routed, usable topology.
- Icon licence compliance is written down for each pack.
- `.vsdx` opens correctly in Visio or a compatible viewer for 3+ samples.
- `.gravel` import is formally dropped, with the reason recorded in `docs/decisions/p4-status.md`.

*Status (2026-09-30): code complete, reviewed and merged to `main`. Icon packs are user-imported (no vendor artwork ships), imports open as a new document, and mermaid, Terraform, CDP/LLDP and `.vsdx` import and export are built and tested on public samples. Open: the `.vsdx` check in real Visio (3 golden files owed), user-authored sample files, and real-kit verification of the AWS icon layout. See `docs/decisions/p4-status.md`.*

## Phase 5: PWA, Packaging (1 dev 3-5 wks / 2-3 devs 2-3 wks)

- PWA install with an update prompt.
- Tauri desktop build for Windows, macOS and Linux with no telemetry.
- Docker image: a static file server.


**Exit criteria:**
- PWA installs and works fully offline on Chrome and Edge.
- Desktop builds run on all three OSes with no telemetry calls.
- `docker compose up -d` serves a working editor with no manual configuration.
- The libavoid `.wasm` is replaceable in every distribution.

## Deferred (not scheduled)

- E2E-encrypted CRDT collaboration (Yjs + relay, review mode). Neither source tool has it; gate on demand.
- Live infrastructure drift detection (read-only cloud API connector). A mini-project of its own.
- Cost overlay per component or flow.

## Open Decisions

None of these has been answered by the user. Until one is, we work from the default.

| # | Decision | Default until answered | Blocks |
|---|---|---|---|
| 1 | Team size and launch date | 1 full-time dev, no fixed date | Schedule |
| 2 | Our own licence | Apache-2.0 or MIT for our code. LGPL parts stay separate. | P0 |
| 3 | Strict draw.io fidelity | Semantic preservation, not byte-identical | P0 spike criteria |
| 4 | Contact the Drawbridge author (waiver, partnership or a friendly heads-up) | Optional. The plan does not depend on it. | Nothing |
| 5 | Collaboration needed | No, stays Deferred | Deferred only |
| 6 | `.gravel` import required | Answered: dropped (no public schema or legitimate samples), see `docs/decisions/p4-status.md` | Nothing |
| 7 | Monetisation | None. Free and open source. | P0 (licence) |
| 8 | Primary audience | Network and cloud architects who need both routed topology and animated flows | P1 dogfood, P4 icon order |
| 9 | Product name | Not "Drawbridge", "GravelGraph" or "draw.io" | Before any public release |

## Standing Risks

- **maxGraph is pre-stable.** Mitigation: the P0 spike decides, with the draw.io fork as fallback. Keep our code behind a thin engine interface so a swap is possible.
- **libavoid-js maintenance is unproven.** Mitigation: check in P0; keep the option to compile libavoid ourselves.
- **LGPL-2.1 (libavoid).** Mitigation: separate replaceable `.wasm`, published source and build scripts, verified in every distribution.
- **Accidental copying of Shield-licensed or closed code.** Mitigation: the team rule above, clean-room notes on where each feature's behaviour was learned, and a review of any code that resembles either tool.
- **draw.io strips or rewrites custom data.** Mitigation: P0 spike; fallback is a sidecar file or one JSON attribute; also emit `flowAnimation=1`.
- **Icon licensing and trademarks.** Mitigation: official kits only, compliance recorded per pack, no third-party trademark in our name.
- **`.vsdx` and GIF/video underestimated.** Mitigation: wide ranges, reuse OSS libraries, keep both out of earlier critical paths.
- **Animation performance on large diagrams.** Mitigation: one shared clock, cached path samples, pause off-screen flows; benchmark in P2.
- **Building the editor ourselves is the largest cost.** Mitigation: lean on maxGraph for editing behaviour, keep P1 scope strict, dogfood early.
- **Scope creep.** Collaboration, drift detection and cost overlay stay Deferred.
- **Bus factor** with the 1-dev default. Mitigation: record decisions after each phase and keep a green CI regression suite.
