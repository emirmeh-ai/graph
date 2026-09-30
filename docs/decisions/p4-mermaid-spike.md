# P4 Mermaid spike (Open Decision 3, plan section 4b)

Date: 2026-09-30. Spike dir (not in repo): scratchpad `mermaid-spike`, isolated npm install. Repo package.json untouched.

## Verdict

Use the `mermaid` package for the flowchart importer, lazy-loaded, pinned exact (`mermaid@12.0.0`, `@mermaid-js/parser@2.0.0`). Guard it with our own thin adapter and a test corpus so that a version bump cannot silently change the IR. Keep the fallback (own subset parser) as a documented plan B, not built now.

Caveat: the extraction path is internal API (`mermaidAPI.getDiagramFromText(text).db`), not a documented contract. Pinning plus contract tests mitigate it.

## Findings

1. `@mermaid-js/parser` does NOT cover flowchart. Its Langium grammars are for newer diagrams (info, packet, pie, architecture, gitGraph, radar, treemap). Flowchart still uses mermaid's internal jison parser (`flowParser`). Consequence: cannot use the small parser package alone.
2. Extraction works without rendering: `await mermaid.mermaidAPI.getDiagramFromText(text)` returns `{type, db}`; `db.getVertices()` (Map), `db.getEdges()`, `db.getSubGraphs()`, `db.getDirection()`. No SVG, no layout. `mermaid.parse(text)` validates and throws on syntax errors (also usable to sniff diagram type; `type` is `flowchart-v2` for both `graph` and `flowchart`).
3. Node/jsdom: works under vitest `@vitest-environment jsdom` (vitest 5.0.2, jsdom, test passed, syntax-error input rejects). Under plain Node with no DOM it FAILS (`DOMPurify.addHook is not a function`). The app's vitest env already is jsdom, so fine; do not use in a worker or bare Node script without a DOM.
4. Bundle (vite 8/rolldown build, dynamic `import('mermaid')`): whole mermaid output is about 4.9 MB raw / 1.45 MB gzip across all chunks, but only the static closure of `mermaid.core` + `flowDiagram` chunk loads for a flowchart: 27 chunks, about 716 KB raw / about 185 KB gzip (upper bound: includes render helpers, rough, d3 bits). Not loaded for flowchart: elk (453 KB gz), cytoscape (138 KB gz), katex, other diagram types. Acceptable as a lazy chunk behind the Import menu; must never be in the main bundle. Vite warns on >500 kB chunks (elk, chunk-FOHPRMQF); harmless but raise `chunkSizeWarningLimit` or ignore.
5. Licences (production tree of mermaid, 118 packages): MIT 123 entries counted by checker incl. duplicates, ISC 35, Apache-2.0 9, BSD-3 8, BSD-2 2, MIT-0 2, MPL-2.0 2, CC0, Unlicense, BlueOak. Non-plain-permissive items to record in `p4-status.md`:
   - `dompurify` 3.4.16: (MPL-2.0 OR Apache-2.0): pick Apache-2.0, fine (the app already uses DOMPurify).
   - `elkjs` 0.9.3: EPL-2.0 (weak copyleft, file-level). Only in an unloaded chunk for flowchart parse, but it ships in the build output if mermaid is bundled. The app already depends on elkjs for layout, so no new licence class.
   - MPL-2.0 (2 entries, one is dompurify's dual): file-level copyleft; unmodified use is fine, keep notice.
   - `khroma` reported `MIT*` (MIT in its metadata). No GPL/AGPL/proprietary found.
6. Weight of the dependency: npm reported audit issues in the spike install (transitive); check `npm audit` when the lead adds it.

## Test on 5 flowcharts (mermaid 12.0.0, jsdom)

| Case | Result |
|---|---|
| simple `graph TD`, `A[Start] --> B{Ok?}`, `B -->\|yes\| C((Done))` | vertices with shapes square/diamond/circle, edge label "yes", direction reported TB (TD normalised) |
| `flowchart LR` A-->B, B-->C | dir LR, 2 edges |
| chained `A-->B-->C` | 2 edges A>B, B>C |
| `A & B --> C`, `C --> D & E` | expanded to 4 edges |
| nested subgraphs + shapes + dotted/thick labelled edges | shapes: stadium, cylinder, subroutine, hexagon, odd (flag); edges: stroke dotted / thick / normal, labels kept, types arrow_point, arrow_open, double_arrow_circle; subgraphs: `inner` nodes [Y,X], `outer` nodes [inner,Z] with `dir` LR (subgraph nesting via node ids in `nodes`); `click` becomes class `clickable` (link not evaluated at extraction); `classDef`/`class` appear as classes |

Data model notes for the adapter: vertex `{id, text, type (shape), classes, styles, link?}`; edge `{start, end, text, type, stroke (normal|dotted|thick|invisible), length}`; subgraph `{id, title, nodes[], dir?}` where a child subgraph appears as an id in the parent's `nodes`. Labels may contain HTML/markdown strings: run through our plain-text sanitiser, never pass through. Edge `text` and vertex `text` are raw; strip tags.

## Recommendation and trade-off

- Use mermaid (lazy, pinned, jsdom-only tested): gives full syntax coverage (chains, `&`, all shapes and edge types, nesting, comments, `%%{init}`, unicode) for free and stays correct with user input in the wild. Cost: about 185 KB gzip lazy chunk, internal API, EPL/MPL notices, no bare-Node use.
- Own subset parser: about 400-600 lines, no dependency, but risks divergence on real-world inputs (quoted labels, `A@{ shape: ... }` new syntax, markdown strings, `&` mixtures). If chunk size or API churn becomes a problem, build it with mermaid as the test oracle (compare IR from both on the corpus above plus real user files).
- Implementation guards for 4b: pin exact versions (no caret); a single `interop/mermaid/extract.ts` wrapping `getDiagramFromText`; input size cap before parsing; call `initialize({startOnLoad:false, securityLevel:'strict'})`; refuse when `d.type` is not `flowchart*`; contract test that fails if `db.getVertices/getEdges/getSubGraphs/getDirection` disappear; ignore `click` (never evaluate), `style`, `classDef`, `linkStyle` with warnings.
