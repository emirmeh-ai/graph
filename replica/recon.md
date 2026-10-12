# GravelGraph recon (gap check against GRAPH)

Date 2026-10-12 (refresh of 2026-10-09). Sources: gravelgraph.com landing page, live editor driven in Chrome at human speed (File menu, Export dialog, Compare architecture, Architecture review panel, Help, Diagram settings), /privacy/. No account, no JS bundles, no network logs. Free, no login, no help centre, changelog or pricing page.
Opened this pass: File menu, Export dialog, Compare dialog, Review panel (Overview tab only), Help (top half), Properties panel (top half). Not opened: other Review tabs, Help below "Connect with a flow", Properties below Density, Present mode, Scenario authoring, template list, Repository kit, Replay a trace.

## Scope
Web editor for architects: draw, animate data flow, present, share, embed. Own product, compared to a free competitor.

## Screens
S01 Editor canvas (hand tool default, minimap, zoom/fit/lock buttons) | S02 Components panel (search, stencils, 9+ groups, AWS 805 / GCP 238 / Azure 638 / Cloudflare 9 packs) | S03 File menu (14 items) | S04 Export dialog (8 formats, background/area/margin/resolution) | S05 Present (fullscreen, laser pointer L, arrows step scenarios) | S06 Compare architecture dialog (baseline file, or "Review without a baseline") | S07 Architecture review panel (tabs Overview, Reliability, Security, Performance, +1 cut off; findings with confidence; Blast radius downstream/upstream/both; Export review) | S08 Properties panel (title, theme, background Dots/Lines/Cross/None, snap to grid, default flow: animate, direction, style Dots/Dash/Pulse, speed, density) | S09 Help (shortcut list, about, contact) | S10 Welcome/storage note | S11 Privacy page.

## File menu (S03)
New diagram, New from template, Open file, Save file | Import source (Mermaid / Terraform HCL), Import infrastructure, Replay a trace, Insert image, Tidy up (auto-arrange) | Copy share link, Copy embed code, Repository kit.

## Export (S04)
PNG, SVG, Portable HTML (offline interactive viewer), PDF, Animated GIF, Video (WebM/MP4), Record screen (live tab capture), Terraform/OpenTofu (beta, starter .tf scaffold). Options: background Theme/None/White, area Whole/Current view, margin, resolution. Copy button (clipboard).

## Flows
F01 Open -> drag components -> connect -> labels/speeds -> play. F02 Present -> step modes (Continuous, Causal, Scenario). F03 Copy link -> recipient opens #hash. F04 Save/Open .gravel. F05 Import Mermaid/Terraform/infrastructure. F06 Export (8 formats). F07 Copy embed code. F08 Save selection as stencil. F09 Compare against baseline file, or review alone, then blast-radius analysis, export review. F10 Replay a trace (unseen). F11 New from template (unseen).

## Data model (inferred, low-medium)
Diagram {nodes, edges (label, Mbps, direction, style dots/dash/pulse, speed, density), groups, flow mode, scenario steps, stencils, theme, background, snap}. .gravel = file; share link = diagram in URL fragment (privacy page).

## Shipped here since the 2026-10-09 recon
Present + scenes, causal mode, embed viewer (element + iframe), GIF + WebM, share link, stencils, minimap, hand/line/arrow/pen, hexagon/triangle/diamond/note, welcome note, 3 recovery copies, Terraform + Mermaid import, Ctrl+C/V, group/ungroup.

## Missing in GRAPH (ranked, checked against code 2026-10-12)
1. Architecture review: BUILT as "Design check" on feature/design-check (2026-10-12): findings by lens, blast radius, compare with a baseline file, Markdown/CSV export. Not yet merged.
2. One-click built-in cloud catalog (AWS/GCP/Azure/Cloudflare). We have user-imported packs plus small sets.
3. New from template.
4. Replay a trace (behaviour unseen).
5. Import infrastructure (unseen; we have CDP/LLDP import).
6. Insert image onto canvas.
7. Copy embed code in File menu (viewer exists, no menu entry or snippet UI).
8. Portable HTML export (offline interactive viewer).
9. Record screen export (live tab capture).
10. Terraform/OpenTofu export (beta scaffold).
11. MP4 output (we offer WebM only, by decision).
12. Canvas background styles Dots/Lines/Cross/None and snap-to-grid toggle.
13. Pulse edge style and per-edge density (we have particle + dash).
14. Laser pointer in Present (L), Ctrl+D duplicate, F fit, shortcuts Help dialog (none found here).
15. Repository kit (unseen).
16. Tidy up: engine/arrange.ts exists; confirm a menu entry.

## You lead
.drawio native, libavoid routing with hops, VSDX import/export, CDP/LLDP import, cable schedule, link-speed schedule column, desktop (Tauri) and Docker.

## Cannot clone
Their official icon artwork (vendor terms), .gravel format (undocumented), brand and copy.

## Size
Review/compare = L (rule engine, UI, evidence model). Templates, laser pointer, background styles, snap, Ctrl+D, Insert image, Help dialog = S each. Portable HTML = M (reuse embed viewer). Record screen = S. Terraform export = M. Trace replay = unknown until opened.
