# GravelGraph recon (gap check against GRAPH)

Date 2026-10-09. Sources: gravelgraph.com landing page and accessibility tree of the live editor, /privacy/, sitemap (only those 2 URLs). No account, no JS bundles, no network logs. No help centre, changelog or pricing page exists (free, no login). Screens seen only at default state; menus (File, Export, Help, Compare, Diagram settings) not opened. Existing reference shots: repo root slikakako.png, LABEL.png.

## Scope
Web editor for architects: draw, animate data flow, present, share, embed. Own product, compared to a free competitor.

## Screens
S01 Editor canvas (hand tool default, minimap, zoom buttons, edge speed labels) | S02 Components panel (search, stencils, shapes, 9 groups, AWS/GCP/Azure/Cloudflare packs, databases, data, devops, SaaS) | S03 File menu | S04 Export menu | S05 Present (fullscreen) | S06 Compare architecture | S07 Diagram settings | S08 Help (shortcuts, about, cookies) | S09 Welcome/storage note | S10 Privacy page. S03-S08 contents unseen.

## Flows
F01 Open -> drag components -> connect -> set labels/speeds -> play. F02 Present -> step modes. F03 Copy link -> recipient opens #hash. F04 Save/Open .gravel. F05 Import Mermaid/Terraform. F06 Export PNG/SVG/PDF/GIF/video. F07 Embed. F08 Save selection as stencil -> reuse.

## Data model (inferred, low-medium confidence)
Diagram {nodes, edges (label, Mbps), groups, flow mode, stencils}, .gravel = file format, share link = whole diagram in URL fragment (stated in privacy page: high).

## Missing in GRAPH (ranked)
1. Present mode (Phase 3a, planned, unstarted).
2. Flow modes Causal and Scenario (narrated steps). Their headline differentiator beyond plain looping dots.
3. Share link in URL fragment. Small, no server needed.
4. GIF and video export (Phase 3c). Embed (3b).
5. Hand/pan, freehand pen, line, arrow tools; minimap; on-canvas zoom buttons.
6. Stencils (save selection, import/export JSON).
7. Compare architecture and Insights panel. Need to open in browser to learn what they do.
8. Icon breadth: they list AWS 805, GCP 238, Azure 638, Cloudflare 9 built in. You ship user-imported packs by decision, so one-click catalog is weaker.
9. Shapes: hexagon, triangle, diamond, note (verify).
10. Welcome/first-run prompt, 3 recovery copies for corrupt diagrams.

## You lead
.drawio native, libavoid routing with hops, VSDX import/export, CDP/LLDP import, cable schedule, link-speed schedule column, desktop and Docker.

## Cannot clone
Their official icon artwork (vendor terms), their .gravel format (undocumented), brand and copy.

## Size
Phase 3 (present, embed, GIF/video) = M-L. Share link, tools, minimap, stencils = S each. Hardest: GIF/video frame parity, scenario authoring UX, embed bundle size.
