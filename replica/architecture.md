# Architecture: closing the non-Phase-3 gaps

Date 2026-10-09. Input: `recon.md`, `features.csv`. Out of scope until later: present mode, embed, GIF/video, Scenario flow mode (Phase 3, `docs/plans/2026-09-30-phase3-presentation-embed-export.md`). Unknown until someone opens them: Compare architecture, Insights panel.

This is a client-only app (no server, no DB, no login). The skill's SQL schema and HTTP API do not apply. Equivalents below: the storage/file schema replaces `schema.sql`, the engine/controller surface replaces the route table. No `schema.sql` written, on purpose.

## 1. Stack (kept, nothing new)

| layer | choice | why |
|---|---|---|
| engine | maxGraph behind `DiagramEngine` | rule: nothing outside `src/engine` imports it |
| UI | React + Tailwind tokens, store in `state/editor.ts` | existing |
| storage | idb-keyval (IndexedDB) for autosave, icon packs, new stencils and recovery | existing pattern |
| compression | fflate (already a dep) | share links |
| prefs | localStorage in try/catch | one-time flags only |
| new deps | none | |

## 2. Storage schema (replaces SQL)

IndexedDB db `graph-autosave`, store `documents` (today: key `current` -> `{name,text,savedAt}`):

| key | value | change |
|---|---|---|
| `current` | AutosaveRecord | written only after the text re-parses (4.6) |
| `recovery:0..2` | `{name,text,savedAt,reason}` ring of 3 | new |

New db `graph-stencils`, store `stencils`, key = id:

```
Stencil { id: uuid, name: string (<=60), createdAt: number,
          fragment: string   // <mxGraphModel>, cells re-based to (0,0), no layer cell
          w: number, h: number,
          thumb: string }    // sanitised SVG, <=20 KB
```

Stencil file: `{ "format":"graph-stencils", "version":1, "stencils":[...] }`. Caps: 200 stencils, 1 MB each, 20 MB total. Access rule: same-origin IndexedDB only. Every imported fragment goes through `io/validateModel` and `engine/sanitize` before storing and again on insert.

localStorage (optional, try/catch): `graph.welcome.dismissed`, `graph.minimap.open`.

`.drawio` additions (draw.io ignores unknown attributes):
- `anim_mode` = `continuous` | `causal`, in the model attrs (confirm home in `@graph/drawio` modelAttrs).
- free lines: edges with no `source`/`target`, `sourcePoint`/`targetPoint` plus waypoints. `endArrow=none` (line), `endArrow=classic` (arrow), `curved=1` with many waypoints (pen). Marker style key `free=1`.
- `.gravel` import stays dropped.

## 3. Surface (replaces routes)

Engine (`DiagramEngine.ts`, lead-owned):

| member | does | milestone |
|---|---|---|
| `ShapeKind` += triangle, hexagon, cylinder, note, text | new shapes via `SHAPE_STYLES`/`SHAPE_SIZES` | M1 |
| `Tool` += hand, line, arrow, pen | tool modes | M3 |
| `viewport()` in model coords | minimap rectangle | M3 |
| `panTo(centre)` | minimap click/drag | M3 |
| `exportSelectionFragment()` | save as stencil | M4 |
| `insertFragment(xml, at?)` | place stencil, returns new ids, selects them | M4 |
| existing `zoomIn/Out/Reset/Fit`, `modelGeometry()` | only UI missing | M1, M3 |

Controller (`state/editor.ts`, lead-owned): `copyShareLink()`, `openFromHash()`, `saveStencil/insertStencil/deleteStencil/importStencils/exportStencils`, `setFlowMode(mode)`, `recoverFrom(slot)`, `dismissWelcome()`.

Importers: Terraform menu entry. `registry.ts` already has `terraform`; `importText('terraform', ...)` exists. Needs a paste dialog variant (`terraform show -json`); the file path already sniffs.

Jobs: none new. Autosave debounce stays 1000 ms.

## 4. Per-feature design and the parts that bite

**4.1 Shapes (S).** Draw.io styles: `triangle`; `shape=hexagon;perimeter=hexagonPerimeter2;size=25;fixedSize=1`; `shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=15`; `shape=note;size=14`; `text;html=1;strokeColor=none;fillColor=none`. Diamond already exists. Risk: maxGraph core may lack `cylinder3` and `note` (draw.io stencils). Spike first. Fallback: built-in `shape=cylinder` and a plain rectangle, keeping the draw.io style string so draw.io still renders the real one. Check SVG export, vsdx export and arrange treat them as boxes.

**4.2 Zoom buttons, hand tool, minimap (S/M).** Zoom: small floating card, + / - / Fit calling existing engine methods, 44 px targets, aria-labels. Hand: `Tool 'hand'` plus hold-Space and middle-drag; must not fight rubber-band select. Minimap: own canvas component drawing `modelGeometry()` boxes, edge polylines and the `viewport()` rectangle; click/drag calls `panTo`; redraw on `geometry` event, throttled to rAF. Own code, not maxGraph Outline, to keep the engine-swap rule. Hidden under 768 px; open state remembered.

**4.3 Free line / arrow / pen (M, riskiest).** `graph.setAllowDanglingEdges(false)` is set at `MaxGraphEngine.ts:300`. These tools create terminal-less edges explicitly, and drags of connected ends must keep the guard. Everything downstream assumes terminals, so each must skip `free=1` edges: libavoid (`AvoidEdgeHandler`), cable schedule, speed badges, `detectSpeeds`, vsdx export (plain line or warn), flow animation, `assertUsableTopology`. Pen: sample at >= 3 px, Ramer-Douglas-Peucker (epsilon ~1.5 px), cap 200 points, one edge, one undo step; pointer capture, touch, Esc cancels. Decision: no flows on free edges (hide the Flow section). Recommended.

**4.4 Stencils (M).** Save: selection plus inner edges -> fragment re-based to origin, ids regenerated on insert, thumbnail via SVG export sanitised through `sanitizeSvg`. Palette section "Stencils" above built-ins; click and drag to insert (drag must work, unlike icon packs). Import/export JSON with caps; rename, delete. Fragments may carry `data:` images, counted in the size cap. Hostile JSON: validate every field, never inject unsanitised thumbs.

**4.5 Share link (S/M).** `#d=v1.<base64url(deflate(.drawio text))>`. Fragment never reaches a server. Warn over 8 KB encoded ("some chat apps cut long links"); hard stop over 1.5 MB (suggest Save). Decode: inflate with an output cap (~20 MB, abort early like the zip-bomb guard in `icons/packs`), then the normal `openDocument` and sanitise path. Landing opens as a new untitled dirty document; ask first if the open one is dirty (`ui/confirm.ts`); then `history.replaceState` to drop the hash so reload does not re-import over later edits. The link is the diagram: say so in the notice.

**4.6 Recovery copies (S).** Today a corrupt autosave gives an error and the data is lost. Change: (a) re-parse before writing `current`; on failure keep the previous record. (b) on restore failure, rotate the bad record into `recovery:0..2` and show a notice with a Recover action. (c) Help/File "Recover earlier copy" list with time and size, opening as a new untitled document. Test with a poisoned IndexedDB fake.

**4.7 Welcome note + Terraform entry (S).** One-time dismissible strip: "Saved in this browser only. Save keeps a `.drawio` file, Copy link shares it." Not shown with a share link or autosave restore. Correct when storage throws. Terraform: File menu item reusing `ImportTextDialog`.

**4.8 Causal flow mode (M, last).** Flows already have a per-flow `offset` (seconds, `anim/flows.ts`), so the clock does not change. Causal = BFS depth from source nodes (no incoming edges; cycles cut at first visit), `offset = depth * step` (~0.6 s), loop period grows with max depth. UI: Continuous / Causal segmented control in `AnimationBar`; Scenario shown disabled until Phase 3. Offsets written by the mode carry a `mode=auto` tag so switching back restores only user-set offsets. Needs a round-trip fixture.

**Other bites.** Undo: each creation is one step. Autosave churn: pen strokes commit once. Accessibility: keyboard equivalents (H hand, L line, A arrow, P pen when canvas focused), live-region announcements, minimap `aria-hidden` with Fit/zoom as the accessible route. Time zones, payments, GDPR, multi-tenancy: not applicable. Offline: everything is local; share-link opening works offline once the PWA is cached.

## 5. Build order

Branches off main, one milestone at a time. Lead owns `DiagramEngine.ts`, `MaxGraphEngine.ts`, `state/editor.ts`, `Toolbar.tsx`.

| M | scope | engine/controller | est | exit check |
|---|---|---|---|---|
| M1 `feature/gap-quickwins` | shapes spike + palette, zoom buttons, Terraform entry, welcome note | ShapeKind | S | shapes round-trip `.drawio` and open in draw.io |
| M2 `feature/gap-share-recovery` | share link, recovery copies | `copyShareLink`, `openFromHash`, autosave ring | S/M | 3 real diagrams round-trip via link; poisoned autosave recoverable; oversized payload rejected |
| M3 `feature/gap-tools-minimap` | hand, minimap, line/arrow/pen | `Tool`, `viewport`, `panTo`, free-edge skips | M | free edges ignored by router/schedule/badges/vsdx; minimap smooth on a 500-cell diagram |
| M4 `feature/gap-stencils` | stencils | fragment APIs | M | save, reload, insert, export, import; hostile JSON rejected |
| M5 `feature/gap-causal` | causal mode | `setFlowMode` | M | ripple visible on a 3-tier diagram; mode round-trips |
| later | Phase 3, Compare, Insights | | | |

M1 and M2 are parallel-safe (lead edits `editor.ts`). M3 and M4 both touch the engine interface: fix the signatures first, then split by folder. Existing rules apply: ECC subagents, review after coding, merge only on the user's OK, vitest from `app/` with `NODE_ENV=test`, check `git branch --show-current` before agents commit.

## 6. Riskiest three
1. Free lines/pen: terminal-less edges break router, schedule, badges and exports.
2. maxGraph missing draw.io stencils (`cylinder3`, `note`): fidelity or blank shapes.
3. Share-link payload: untrusted input into the open-document path (caps, sanitising) and silently losing the open diagram if the dirty check is skipped.

## 7. Not planned
Built-in vendor icon catalog (2026-09-30 decision stands), `.gravel` import, collaboration, Compare/Insights until inspected.
