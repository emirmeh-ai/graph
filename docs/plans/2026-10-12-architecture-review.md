# Architecture review: plan

Date 2026-10-12. Status: scoped, not started. Source of the gap: `replica/recon.md` item 1 (GravelGraph "Compare architecture" plus "Architecture review" panel, observed in the live editor on 2026-10-12).

## Goal

Read the open diagram, point out structural weak spots, and let the user trace what a failure would reach. All in the browser, no server, no AI service. Same privacy promise as the rest of the app.

What GravelGraph shows, as observed (behaviour only, no copy of their wording or rules):
- A side panel with tabs (Overview, Reliability, Security, Performance, one more cut off).
- Findings with a severity/confidence tag, a short explanation, an "investigate" hint, a "Focus affected" button and an "Evidence limitations" fold-out.
- Blast radius: from selected components, trace downstream, upstream or both.
- Export review.
- Compare: pick an earlier or proposed diagram file as baseline, compared in memory without touching the current file or autosave. Or review the current diagram alone.

## Where we can beat them

Our diagrams carry facts theirs probably does not: link speeds, cable type, VLAN, circuit, port names, device role (cable schedule). Network-specific rules are cheap for us and valuable to the target user:
- oversubscription (sum of downlink speeds vs uplink speed)
- link speed mismatch across one cable
- missing or unparseable speed on a link
- single uplink on an access switch
- VLAN present on only one end of a link

Keep the cloud/app-architecture rules (single point of failure, unprotected path from the internet, cleartext protocol) as well, so cloud diagrams also get value.

## Design

A pure view over the diagram, like the cable schedule (`app/src/schedule/schedule.ts`). Nothing is stored in the file. Input is `engine.getCells()` (plain `CellInfo[]`, already excludes nothing, so the graph builder drops free strokes via `free`, and hidden cells via `hidden`). No new dependency on maxGraph outside `src/engine`.

```
app/src/review/
  graph.ts        CellInfo[] -> Graph {nodes, edges, adjacency}; skips free strokes, hidden cells, groups/containers as nodes
  roles.ts        node role: `role` attribute first, then icon/label heuristics; every inferred role carries lower confidence
  types.ts        Finding {id, ruleId, lens, severity, confidence, title, detail, investigate, cellIds, evidence[]}
  rules/          one file per rule, each (graph) => Finding[]; registry in rules/index.ts
  run.ts          runs all rules, sorts by severity then confidence, returns {findings, limitations[]}
  blast.ts        reachability from selected ids: downstream / upstream / both, depth and path per reached node
  diff.ts         baseline vs current: added, removed, changed (label, speed, endpoints), match by id then by label+kind
  export.ts       Markdown and CSV of the review
app/src/ui/ReviewPanel.tsx   right-hand drawer, lens tabs, finding cards, blast-radius controls
app/src/ui/CompareDialog.tsx baseline file picker + "Review without a baseline"
```

Edge direction: our edges are drawn source to target, but many diagrams use them as undirected cables. Reliability rules (cut points, redundancy) treat the graph as undirected. Blast radius uses direction as drawn and says so in the panel, with an "ignore direction" option for cable diagrams.

### Rules for v1 (small, each testable, each states its evidence)

| lens | rule | method |
| --- | --- | --- |
| Reliability | single point of failure | articulation points (Tarjan) on the undirected graph, ignoring leaf-only nodes |
| Reliability | disconnected parts | connected components > 1 |
| Reliability | single uplink | access-role node with exactly one link toward the core |
| Performance | oversubscription | uplink speed vs sum of downlink speeds, above a threshold |
| Performance | missing link speed | edge without parseable speed, only when most edges have one |
| Security | internet to data without a filter | path exists from an external node to a data/store node with no firewall/gateway-role node on it |
| Security | cleartext protocol label | edge label matches http, telnet, ftp, tftp, snmpv1/v2 |
| Network | VLAN on one end only | edge ends disagree on `vlan` |
| Overview | summary | counts by lens and severity, top three findings |

Open: the fifth lens name on their side is cut off in the screenshot. We use "Network" for the speed/VLAN/cable rules.

### Honesty rules

- Every finding lists its evidence (which cells, which attribute) and a confidence. A role inferred from an icon or label is `medium` or `low`, a role from the `role` attribute is `high`.
- The panel always shows "Evidence limitations": the topology alone cannot prove an outage, redundancy may exist outside the drawing, and unlabeled devices were skipped.
- No score out of 100 and no claim of compliance.

### UI

- Opens from a toolbar button and a File/Tools menu entry, as a right drawer like Schedule. Esc closes. Keyboard reachable tabs (`SegmentedTabs` exists).
- Finding card: severity chip, title, detail, "Focus affected" (select the cells and fit the view: engine already has selection and fit), "Show path" for blast radius.
- Blast radius: choose Downstream, Upstream or Both, press Analyse on the current selection. Reached nodes are highlighted. Needs one new engine call, `highlight(ids, kind)`, drawn as an overlay (not saved in the file, cleared on close).
- Compare: baseline loaded from a file with the existing open path, parsed into `CellInfo[]` without binding it to the editor or autosave. Result lists added, removed and changed items, each with Focus. Items removed exist only in the baseline, so Focus is disabled for them.
- Export review: Markdown and CSV through the existing export dialog pattern.

## Phases

Each phase is a branch, reviewed, merged to main only on the user's OK.

| phase | content | size |
| --- | --- | --- |
| R0 spike | parse a `.drawio`/`.gravel`-less file to `CellInfo[]` without an engine (check `interop` and `io/files` for a reusable parser); prove an engine `highlight` overlay | S |
| R1 core | `graph.ts`, `roles.ts`, `types.ts`, rules, `run.ts`, unit tests on `fixtures/` plus hand-built tiny graphs | M |
| R2 panel | `ReviewPanel`, tabs, finding cards, Focus affected, Evidence limitations, a11y | M |
| R3 blast radius | `blast.ts`, highlight overlay, panel controls | S |
| R4 compare | `diff.ts`, `CompareDialog`, baseline parse, diff view | M |
| R5 export + close-out | Markdown/CSV, docs, Chrome check on real files, code review, status note | S |

Overall size: L (about a quarter if done part-time, R1 to R3 deliver most of the value; R4 can slip).

## Risks

- Role inference is the main source of false positives. Mitigation: confidence labels, conservative thresholds, a per-rule toggle in the panel (R2 stretch).
- Large diagrams (thousands of cells): all rules are linear or near-linear; run in an idle callback or worker if a fixture shows more than 100 ms.
- Real user files are not available (same gap as phase 1b). Rules may not fit real topologies. Plan one review session with the user's own diagrams after R2.
- The unseen part of the competitor (other tabs, their rules) is not copied. Our rule list is our own.

## Out of scope

AI-written findings, cost estimation from price lists, compliance mapping, live collaboration, anything needing a server.

## Tests and verification

- Unit tests per rule: a positive graph, a negative graph, and an evidence assertion.
- Fixture test: run on each file in `fixtures/` and snapshot the finding ids (not the prose).
- Chrome check: open review on a real diagram, Focus affected, blast radius, compare against an edited copy, export.
- Full suite green before merge.

## Decisions (user, 2026-10-12)

1. Network rules first. Cloud rules (single point of failure, internet path, cleartext) were built in the same pass because they are small.
2. Compare is not in v1: R1 to R3 first, compare later (R4).
3. Name: "Design check", not "Architecture review".

## Status (2026-10-12)

Branch `feature/design-check`: R1 to R5 built (rules, panel, blast radius, compare with a baseline file, Markdown and CSV export), two code reviews applied, full suite 1592 passing, Chrome-checked on `network-campus`, `network-branch` and a compare of `network-branch` against `network-linkspeed`. Not merged. Deviations from this plan: R0 spike skipped (the scratch engine in `cellsOfModel` made it unnecessary); blast radius selects the reached devices instead of drawing a highlight overlay. Compare reads the first page of a baseline file only and says so when it has more. Owed: a session on the user's own diagrams to tune roles and thresholds, dark-mode and phone-width check, no component test for ReviewPanel.
