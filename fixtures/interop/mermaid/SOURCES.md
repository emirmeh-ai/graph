# Mermaid fixtures: origin and licence

Mermaid itself is MIT (Copyright (c) 2014-2022 Knut Sveidqvist, https://github.com/mermaid-js/mermaid/blob/develop/LICENSE).
Samples taken from its documentation were fetched 2026-09-30 from
`packages/mermaid/src/docs/syntax/flowchart.md` on the `develop` branch and are used unmodified as test input.

| File | Origin | Licence | Covers |
|---|---|---|---|
| `readme-basic.mmd` | mermaid README example (`graph TD; A-->B; ...`) | MIT | smallest case, diamond join, `;` separators |
| `client-services-lr.mmd` | mermaid docs, flowchart page, subgraph example | MIT | LR, three subgraphs, cylinder shapes, dotted labelled edge |
| `nested-subgraphs-direction.mmd` | mermaid docs, "direction in subgraphs" example | MIT | nested subgraphs, per-subgraph `direction`, edges chained through a subgraph (`A --> TOP --> B`), edge between sibling subgraphs |
| `subgraph-links.mmd` | mermaid docs, "links to and from subgraphs" example | MIT | TB, edges to and from subgraph ids |
| `chained.mmd` | mermaid docs, chaining with `&` example | MIT | `a --> b & c--> d` |
| `ampersand-matrix.mmd` | mermaid docs, multiple nodes example | MIT | `A & B--> C & D` (4 edges) |
| `click-actions.mmd` | mermaid docs, interaction example | MIT | `click` lines: must be ignored with a warning, never evaluated |
| `mesh-50plus.mmd` | written for this repo (no third-party text) | same licence as this repository | 50+ nodes, three levels of nesting, mixed shapes, thick/dotted/labelled/bidirectional edges, edges into subgraphs. Synthetic: no large real-world Mermaid file with a clear licence was found; real user files still needed |
| `multiline-labels.mmd` | written for this repo (no third-party text) | same licence as this repository | `<br/>`, `<br>` and `<br />` in node and edge labels: must become real newlines and survive the engine round trip |
