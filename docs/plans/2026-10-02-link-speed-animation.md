# Link speed on connectors and in animation (Phase 2b)

Date: 2026-10-02. Status: plan, not started. Written by a Plan agent from a read of the code; nothing was run. Builds on Phase 1 (typed connectors, properties panel), Phase 1b (cable schedule) and Phase 2 (flows). Feeds Phase 3, because the embed viewer and GIF/video frames must draw the speed badge.

Unverified by the planning agent (check at start):
- Whether `feature/p2-animation` is merged (`p2-status.md` said not merged on 2026-09-30; the project status notes say animation is merged to main).
- Whether the schedule table already has fill-down or paste, and whether `updateAttributes` batches into one undo step.
- What the vsdx importer does with Visio shape data.

## 1. Problem and recommendation

Animation today is dots only, with a per-flow speed in px/s that has nothing to do with the network. For network diagrams the link's rate (10 Mbps to 100 Gbps) must be visible and must drive the look of the animation. The user must be able to type a value or pick a predefined one.

Recommendation:
1. Store the speed as connector metadata (`link_speed` text plus a derived `link_speed_bps`). It is not an `anim_*` attribute, because it is a fact about the cable.
2. Show it as a derived badge on the edge, in a render layer, not as a saved cell.
3. Let flows opt in to "match link speed". The match scales dot velocity and dot density on a log scale. Dots and dashes stay the only particle styles.
4. Edit it with one reusable combobox (presets plus free text) in the properties panel and the schedule table.
5. Include it in the schedule, CSV, SVG, PNG and PDF.
6. Let importers prefill it conservatively.

## 2. Data model

### 2.1 Attributes (edge `<object>` attributes, same family as `port_a`, `cable_id`, `length`)

| Attribute | Value | Notes |
|---|---|---|
| `link_speed` | Free text, at most 32 characters, control characters stripped. Normalised to the canonical form (`10 Gbps`) when it parses. Kept exactly as typed when it does not. | The text is authoritative. |
| `link_speed_bps` | Integer string (`10000000000`), or absent when the text does not parse. | Derived on every write. Lets the schedule sort numerically and lets draw.io-side tools or scripts use it. If the file's two values disagree, the reader recomputes from the text. |

Why not `speed`: a flow already has `speed=<px/s>` inside `anim_flow_*`, so the name would confuse. `link_speed` reads as network metadata and sits beside `link_type` and `connector_type`.

Both attributes are written in one `updateAttributes` change, so one undo step per edit. A blank value removes both.

### 2.2 Round trip

Custom `<object>` attributes already survive the draw.io round trip, as the schedule attributes do.
- Add `fixtures/network-linkspeed.drawio` to the existing `roundtrip.test.ts` with `semanticDiff`.
- The human check in the draw.io app is still the open item from P1. Do it in the same session.
- The badge is not drawn by draw.io. Known limit (open decision 4).

### 2.3 New pure module `app/src/engine/linkSpeed.ts` (no maxGraph, no React)

- `LINK_SPEED_ATTR`, `LINK_SPEED_BPS_ATTR`, and `SPEED_PRESETS`.
  - `SPEED_PRESETS` is `{label, bps}[]`: 10 Mbps, 100 Mbps, 1 Gbps, 10 Gbps, 100 Gbps, and by default also 2.5 Gbps, 25 Gbps, 40 Gbps, 400 Gbps.
- `parseSpeed(text): {bps:number; canonical:string} | null`. Decimal SI, so 1 Gbps = 1000 Mbps.
  - Accepts: `10G`, `10 gbps`, `10Gb/s`, `1.5 Gbps`, `1,5 Gbps` (decimal comma), `100M`, `10 Mbit/s`.
  - Accepts named media: `1000BASE-T` is 1 Gbps, `10GBASE-SR` is 10 Gbps, `100BASE-TX` is 100 Mbps.
  - Accepts interface-style names: `GigabitEthernet`, `TenGigabitEthernet`, `HundredGigE`, `FastEthernet`.
  - Rejects: zero, negative, NaN, Infinity, anything above 1e15 bps, and a bare number with no unit. A bare number is ambiguous, so the UI keeps it as text and shows a hint.
  - Linear time, with an input cap, in the style of `interop-neighbors-redos.test.ts`.
- `formatSpeed(bps)` returns `10 Gbps` and similar.
- `speedChange(edgeId, text): AttributeChange` writes both attributes.
- `speedOf(attrs): {text; bps|null}`.
- `inferSpeedFromInterface(name)`, used by importers (section 6).

### 2.4 Flow link (animation model change)

`flows.ts` gets one new optional key in `anim_flow_*`: `follow=link`.
- The existing parser skips unknown keys, so an older build degrades to the stored `speed`.
- `Flow` gets `followLink: boolean`.
- When the flag is on and the edge has a parseable `link_speed_bps`, effective speed and spacing come from `rate.ts` (section 5). Otherwise the stored `speed` is used.
- The serialisation order stays stable.

## 3. UI

### 3.1 One `Combobox` control

Put it in `ui/controls.tsx` as `Combobox`, with the speed field in `ui/SpeedField.tsx` using it. The project has only `Select` and `Input` today, and the same widget is needed in two places.

Build a custom ARIA 1.2 editable combobox rather than a native `<input list>`. The datalist filters the options by the current value, so a field showing "10 Gbps" would list only that one option, and it cannot be themed in the dark theme.

- Input has `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, and `aria-autocomplete="list"`.
- The popup is a `role="listbox"` with `role="option"` rows. The current value is `aria-selected`.
- Keys:
  - ArrowDown opens the list and moves the active option; ArrowUp does the reverse.
  - Home and End jump to the first and last option.
  - Enter picks the active option, or commits the typed text when none is active.
  - First Escape closes the popup. Second Escape cancels the draft (same rule as the schedule cells and the properties panel).
  - Tab commits and moves on.
  - Typing filters by prefix on the label and on the parsed bps.
  - Use the existing `composing()` guard so an IME composition is never hijacked.
- Commit on blur through the existing `shouldCommit(draft, stored, cancelled)`, and write on option pick.
- Free text always allowed. When the text does not parse, show visible text under the field ("Kept as text. Not recognised as a speed, so animation will not scale to it.") tied by `aria-describedby`. Do not rely on colour.
- Targets: at least 24 px, 44 px with `pointer-coarse`. Focus ring uses the `ring-ring` token. Option rows get a visible hover/active state with 3:1 contrast.
- Popup placement: inline in the panel. In the schedule table it must escape the scroll container, so render it in a fixed-position portal anchored to the input, flipped when near the bottom. Close it on scroll and resize.
- Fallback if the a11y review rejects it: `Select` with a "Custom..." option that reveals an `Input`.

### 3.2 Properties panel (`PropertiesPanel.tsx`, `properties.ts`)

- Edge section "Details": add "Link speed" under "Connector type".
- Bulk apply. Today a multi-selection shows only a count. Change `panelModel` so that when the selection has two or more cells and at least one edge, it returns `kind: 'edges'` with the edge ids.
  - The panel shows "Link speed (n connectors)" and the same field. The value shows "Mixed" as a placeholder when the edges differ.
  - Apply writes to the edges only, as one `updateAttributes` batch and one undo step. Non-edge selected cells are ignored, with a one-line note.
  - A second button, "Animate by link speed", adds a default `follow=link` flow to each selected edge that has none.
- Keep the "applies when you press Enter or leave the field" hint.

### 3.3 Cable schedule (`schedule.ts`, `SchedulePanel.tsx`)

- New `EditableField` `linkSpeed`, mapped to `link_speed`.
- New column "Speed", placed after "Connector".
- The cell is the same combobox with `data-cell` and `aria-label` like the other cells.
  - The Enter, ArrowUp and ArrowDown row-move keys remain, as in `RoleCell`.
  - While the popup is open, ArrowUp, ArrowDown and Enter belong to the list. Closed, they move rows.
- `editCell` special-cases `linkSpeed` to return both attributes in one change; `fieldChange` writes only one. Pasted text goes through the same normaliser.
- Sorting: add `speedBps` to the row. Sort numerically with blanks last, then unparseable text.
- CSV: columns "Link speed" and "Speed (bps)" (CSV only). The existing formula guard still applies.
- Bulk in the table: if fill-down or paste already exists (`scheduleKeys.ts`), route it through the normaliser. Otherwise add Ctrl+D fill-down on the focused column as a small item.
- PDF: the table goes from 15 to 16 columns. Check `table-layout.ts` widths on A4 landscape. If too tight, shorten the Notes and Label widths rather than dropping Speed.

### 3.4 Animation bar (`AnimationBar.tsx`)

In `FlowRow`, add a "Match link speed" checkbox.
- On, the Speed field is disabled and shows the effective value.
- When the edge has no link speed, the checkbox is disabled with an `aria-describedby` hint.
- New flows on an edge that has a link speed default to on. Existing flows are never changed silently.

## 4. On-canvas display

### 4.1 Rendering approach

The badge is derived and not saved as a cell. A saved edge-label child cell would add vertices to the document, add rows to the schedule, and change the draw.io file. A derived layer follows the same pattern as the animation overlay.
- New `app/src/engine/speedBadges.ts` (pure placement) and a small renderer in the overlay host group, below the animation overlay so dots pass over badges.
- It listens to the engine `geometry` and `change` events and re-reads `link_speed` only on non-derived changes, as `overlay.ts` does.
- It is independent of React, so the Phase 3 viewer and the GIF frame renderer can reuse it.

### 4.2 Look

- A pill: the text sits on a rounded rect filled with the canvas background colour with a 1 px stroke. The fill gap breaks the line under it.
- Text is 11 px, tabular-nums, `10 Gbps` form. Colour comes from the engine's canvas palette (`PALETTE[theme]`: text, stroke, canvas fill), not from UI tokens. Reason: it is diagram content, so it must export in the light palette like cells do.
- Text carries the information. Colour is not used to encode speed.
- Contrast test: at least 4.5:1 for the text on the pill, and 3:1 for the pill border against the canvas, in both themes (same style as `anim-contrast.test.ts`).
- Zoom: font size scales with zoom, clamped to 0.75 to 1.5 times. Badges hide below zoom 0.4 as illegible.
- A "Show link speed" toggle goes in the View menu, default on. It is a per-user preference, not saved in the file (open decision 3).
- The badge has `pointer-events: none` and is `aria-hidden`. The canvas is not a screen reader surface. The value is available in the properties panel and the schedule.

### 4.3 Placement and collisions

For each edge with a link speed, take its sampled path (reuse the `PathTable` sampler) and pick the first candidate position that is valid.

- Candidates, as fractions of the arc length: 0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75.
- A candidate is valid when all of these hold:
  - It lies on a straight stretch at least badge-width plus 8 px long (not on a bend).
  - It is clear of every line-hop arc by at least hop radius plus 4 px. Take the crossing points from the same data `jumps.ts` uses.
  - It does not overlap the edge's own label box. The label sits at the path midpoint, so with a label present the badge starts at 0.3 and 0.7.
  - It does not overlap an already placed badge. Edges are processed in id order, so placement is deterministic.
  - It does not overlap other edges' paths. This is a soft penalty used as the tie-breaker, not a hard rule.
- If nothing is valid, take the least-bad candidate. Never hide a badge for collision.
- Cache the chosen fraction per edge, keyed by the path `d` signature. Search again only when the signature changes.
- During a drag, the badge keeps its cached fraction and follows the path. The search runs on drop and when the router finishes.

### 4.4 Interaction with libavoid routing

Badges are not obstacles. Feeding them to the router would cause re-routes and layout instability, and the line already passes behind the pill. Routing, waypoints, pinning and hop rendering are unchanged. Only badge placement reads their results. A manual waypoint edit or re-route changes `d`, so the badge is re-placed.

## 5. Animation mapping

### 5.1 Recommendation

Keep dots as the main particle style, and keep dashes. Do not add a new style in this phase.

When a flow has `followLink`, map `link_speed_bps` on a log scale to two things, and leave line thickness alone:

- Velocity and gap are piecewise linear in log10(bps) through fixed knots, clamped outside the first and last.
- Velocity (px/s): 10 Mbps 10, 100 Mbps 13, 200 Mbps 20, 400 Mbps 41, 1 Gbps 45, 100 Gbps 50.
- Dot gap (px): 10 Mbps 60, 100 Mbps 52, 200 Mbps 34, 400 Mbps 32, 1 Gbps 32, 100 Gbps 30. The reference reads 34 at 1 Gbps; it is held at 32 so the gap never widens as speed rises.
- Dot radius is 3.2 px.
- Calibrated against measurements of the reference app (GravelGraph), whose animation is calmer and slower than the first linear mapping (40 to 120 px/s, gap 64 to 24).
- `rate.ts` is a pure module, tested for monotonic and bounded output.

### 5.2 Reasons

- Speed alone is a weak encoding. A linear mapping would make 10 Mbps look frozen next to 100 Gbps. The log scale keeps all five decades distinguishable.
- Density plus velocity reads at a glance ("fat pipe") without reading the label, which is how people intuit capacity.
- Line thickness is already owned by the connector type (fibre 2, copper 2, WAN 3). Changing it would clash with the type.
- A new particle shape such as packets or chevrons is not needed to separate the five requested speeds. The badge carries the exact number. Chevrons can come later for direction.

### 5.3 What this does not show

Link speed is nominal capacity, not traffic or utilisation. The docs and the "Match link speed" tooltip must say so. A load overlay stays Deferred.

### 5.4 Performance and accessibility

- Denser dots roughly double the particle count on fast links. The global cap of 3000 dots and the per-flow cap of 200 stay, and the overlay degrades by drawing fewer.
- Re-run the P2 benchmark with 100 flows at 100 Gbps. Expect the 60 fps target to hold up to about 1000 particles, as measured in P2.
- Reduced motion: follow the existing behaviour (paused). The badge keeps the information.

## 6. Importers

All use the existing `IrEdge.attrs`, so no IR change is needed. A shared helper builds both attributes from a text.

- **CDP/LLDP** (`interop/neighbors/toIr.ts`).
  - Infer the speed from the interface-name prefix on each end.
    - Cisco: Fa is 100M, Gi 1G, Te 10G, Twe 25G, Fo 40G, Hu 100G.
    - Junos: `ge-` 1G, `xe-` 10G, `fe-` 100M.
  - Take the minimum of the two ends. When one end is unknown, use the other.
  - Leave it blank for ambiguous names: Arista `Ethernet1`, NX-OS `Eth`, Junos `et-`.
  - Add one import warning: "Link speed was inferred from interface names; check it." (open decision 6).
- **Terraform** (`interop/terraform/*`). Today's edges are dependencies, not links, so value is modest. Prefill only from explicit bandwidth fields on a resource, applied to the edges incident to that resource.
  - Fields: AWS Direct Connect `bandwidth`, Azure ExpressRoute `bandwidth_in_mbps`, GCP interconnect attachment `bandwidth` (`BPS_10G`).
  - Never guess from a resource type.
- **vsdx** (`interop/vsdx`). Only if the importer already keeps Visio shape data. Map a property named speed or bandwidth, and only when it parses. Otherwise skip. Check this first and drop the item if there is no property path. No change to vsdx export, since speed is an attribute.
- **Existing diagrams.** Add an action "Detect speeds from labels". It parses edge labels such as "10G fibre" (present in `hand-cisco-network.drawio`) and sets `link_speed` only on a clean single match. It shows a count and is one undo step.

## 7. Export

- **SVG and PNG.** `exportSvg` draws from the graph state, so badges are not in it automatically. After `ImageExport.drawState`, append a `<g>` of `<rect>` and plain `<text>` (the export has `foEnabled = false`), in the same translated coordinate space. Use the light palette. Set text with `textContent` so a hostile value is escaped by the serialiser. PNG goes through the SVG, so it inherits this. The export respects the "Show link speed" toggle.
- **Diagram PDF.** `svg2pdf` already handles rect and text, so the badges come along. Check the font is the same as for other labels.
- **Cable-schedule PDF.** Speed column as in 3.3.
- **Animation export.** Badges are part of the Phase 3 frame renderer, via the shared module.

## 8. Tests and verification

Unit tests (vitest, in `app/test/`):
- `link-speed.test.ts`: at least 60 parse cases. Valid units and spellings, decimal comma, named media, interface names, rejects (0, negative, NaN, Infinity, 1e400, unit-less), over-length input, ReDoS timing, format and parse round trip.
- `anim-flows.test.ts`: `follow=link` serialise and parse, an old build ignoring it, and no change to existing fixtures.
- `anim-rate.test.ts`: monotonic, bounded, clamps.
- `speed-badges.test.ts`: placement with a label, with a hop, on a short edge, on a self-loop, on a hidden layer, a zero-length edge, determinism, and cache reuse.
- `anim-overlay.test.ts`: effective speed and density with the fake engine.
- `schedule.test.ts`: column, numeric sort, CSV guard, `editCell` writes both attributes.
- `schedule-networks.test.ts`: include the new column in the comparison with the independent parser.
- `properties.test.ts`: the edge-selection model, mixed value, and one undo step for bulk.
- `ui-a11y.test.ts`: roles, states and keys of the combobox.
- `ui-schedule-a11y.test.ts`: combobox keys inside a cell, and Enter on the closed list moves rows.
- `export-svg.test.ts` and `pdf.test.ts`: badge text is present, and the toggle off removes it.
- Importer tests: CDP, LLDP, Terraform fixtures, and the "skip when ambiguous" cases.
- Round trip: `roundtrip.test.ts` with the new fixture.
- Contrast test for the badge in both themes.
- Security: file-supplied text is only ever set through `textContent` or XML-escaped serialisation, never `innerHTML`. Add a hostile-value case with `<img onerror>` text.

Browser verification:
- Real Chrome, light and dark, at zoom 0.25, 1 and 2.
- 200 edges, all with badges: check frame time and placement time.
- The 100-flow benchmark at 100 Gbps.
- Keyboard-only run through the combobox in both places.
- Touch targets with pointer-coarse emulation.
- The draw.io app round trip (human check).

## 9. Agents and file ownership

Run A first, because it freezes the API. After that B, C, D and E run in parallel, each on its own dev-server port.

| Agent | Role | Owns (only this agent edits) |
|---|---|---|
| A | `voltagent-lang:react-specialist` | `app/src/engine/linkSpeed.ts`, `app/src/engine/presets.ts` (constants only), `app/src/anim/flows.ts`, new `app/src/anim/rate.ts`, tests for these |
| B | `voltagent-lang:react-specialist` | `app/src/ui/controls.tsx`, new `ui/SpeedField.tsx`, `ui/PropertiesPanel.tsx`, `ui/properties.ts`, `ui/AnimationBar.tsx`, the View toggle in `App.tsx` and `Toolbar.tsx` |
| C | `voltagent-lang:react-specialist` | `app/src/schedule/schedule.ts`, `ui/SchedulePanel.tsx`, `ui/scheduleKeys.ts`, `export/pdf.ts`, `export/table-layout.ts` |
| D | `voltagent-lang:react-specialist` | new `engine/speedBadges.ts`, `engine/DiagramEngine.ts`, `engine/MaxGraphEngine.ts` (exportSvg injection, hooks), `anim/overlay.ts` |
| E | `voltagent-lang:react-specialist` | `app/src/interop/neighbors/*`, `interop/terraform/*`, `interop/vsdx/*`, the "Detect speeds from labels" action |

- Reviews: `ecc:react-reviewer` on A to E. `ecc:a11y-architect` on B and C (combobox, panel, schedule cell) before merge.
- Final: `voltagent-qa-sec:ui-ux-tester` drives the browser checks above. If the browser tool is not available, fall back to `voltagent-qa-sec:accessibility-tester` (the G runs used puppeteer-core).
- Shared-file rule: B must not touch `schedule.ts` and C must not touch `controls.tsx`. If C needs a Combobox change, ask B.
- Merge to main only after the user approves.

## 10. Phase placement, effort, exit criteria

**Phase 2b: Link Speed (network mode).** After P2 and before P3, because the embed and GIF/video work must render badges.

Effort for 1 dev:

| Item | Days |
|---|---|
| Model and parser | 2 |
| Combobox | 3 |
| Panel and bulk | 2 |
| Schedule | 2 |
| Badges and placement | 4 |
| Animation mapping | 2 |
| Export | 2 |
| Importers | 2 |
| Tests, reviews, browser checks | 4 |
| Total | about 23 working days |

That is 3-4 weeks for 1 dev and 2-3 weeks for 2-3 devs.

**Exit criteria:**
- A user can pick any preset or type a custom value on a connector, from the properties panel and from the schedule column, using only the keyboard.
- Bulk apply to 20 selected connectors is one undo step.
- `link_speed` survives save, reopen and a draw.io edit/save cycle, semantically preserved (the human check in the draw.io app is done).
- The badge is drawn in light and dark, with 4.5:1 text contrast, and avoids the edge's label, line hops and other badges in the test cases.
- 10 flows matching link speed hold 60 fps. 100 flows at 100 Gbps stay within the P2 measured limit.
- SVG, PNG and PDF exports match the on-screen render, and the cable-schedule PDF shows the Speed column.
- The CDP/LLDP importer fills speeds from three real samples without guessing for ambiguous names.
- `ecc:a11y-architect` reports no blocking findings.

## 11. Risks

- A custom combobox is the largest accessibility risk. A fallback to Select plus Custom exists (3.1).
- Inferring a speed from interface names can be wrong (a Gi port can run at 100M). It is flagged with a warning and is easy to clear in bulk.
- Badges are not visible in draw.io (open decision 4).
- Denser dots cost performance (5.4). The existing caps contain it.

## 12. Open decisions for the user

| # | Decision | Default |
|---|---|---|
| 1 | Unit base | Decimal SI (1 Gbps = 1000 Mbps) |
| 2 | Preset list | Your five plus 2.5 Gbps, 25 Gbps, 40 Gbps, 400 Gbps |
| 3 | Badge toggle | On by default, per user, not saved in the file |
| 4 | Visible in draw.io | No (badge is derived). Optional later: a "bake into label" action that writes the label with `%link_speed%` and `placeholders=1`, so draw.io shows it too |
| 5 | Animation mapping | Both velocity and density, log scale. New flows on an edge with a speed default to "Match link speed"; existing flows unchanged |
| 6 | Importer prefill | CDP/LLDP: on, minimum of both ends, with a warning. Terraform: only explicit bandwidth fields. vsdx: only if shape data exists |
| 7 | Attribute names | `link_speed` and `link_speed_bps` |
| 8 | Unparseable text | Allowed and kept, no animation scaling, with a visible hint |
| 9 | Badge text | Full form (`10 Gbps`). A short form (`10G`) at low zoom is not built |
| 10 | Phase order | 2b before P3 |
| 11 | Utilisation or load | Out of scope. The badge shows capacity only |
| 12 | Combobox | Custom component. Fallback Select plus Custom |
| 13 | Speed column in the PDF | Yes (16 columns) |
