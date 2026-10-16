# Plan: close the gaps against gravelgraph.com (2026-10-16)

## Source of the gap list

REA compared the shipped GravelGraph bundle (`index-*.js`, `zap-*.js`, `components-*.js`, `cloudCatalogFull-*.js`, captured over CDP) with this app's source and `dist`. It is a string-level comparison plus the accessibility tree. Their UI behind the template picker was not clicked through, so every item needs a short behavioural check against the live site before it is built. It also cross-checks `replica/features.csv`.

False positives removed after checking `app/src`: align and distribute (`engine/align.ts`), dashed edges, arrowheads (`engine/presets.ts`), PDF export (`export/pdf.ts`), the embed viewer (`viewer/`) and stencils (`io/stencils.ts`) already exist.

Where we lead and stay out of scope: VSDX, .drawio, CDP/LLDP, cable schedule, orthogonal routing, Tauri and Docker. Also out of scope: ads, cookie banner, live collaboration.

## Phases

Ordered by user value over cost. Each phase is one branch with tests and a review before merge, per `feedback_workflow`.

### P1: Onboarding (small, high value)
1. **New from template** (File menu and `EmptyState`). Seven templates: System architecture, Cloud architecture, API request flow, Order flowchart, Real-time telemetry (UDP), ETL/CSV pipeline, Event streaming, plus Blank canvas. Ship them as `.drawio`-model fixtures under `app/src/io/templates/`, with speeds set so Present shows animation immediately. Confirm before replacing unsaved work.
2. **Help and keyboard shortcuts dialog**. Keys are `?` and a Help menu entry. List the real shortcuts from `ui/App.tsx` (about 15). Add About, Privacy and a feedback link.
3. **Missing shortcuts**: Ctrl+D duplicate, `F` fit, Ctrl+A select all, Esc to exit a tool. Check `App.tsx:525-571` for conflicts.
- Done when: a fresh profile shows the template picker, `?` opens the dialog, and each shortcut has a unit test.

### P2: Share and embed
4. **Copy embed code** (File menu). Emits an `<iframe>` or custom-element snippet that uses `viewer/element.ts`.
5. **Copy link**. Share URL to the clipboard with a toast. `io/share.ts` already has the fragment.
6. **Portable HTML export**. A single self-contained file with the viewer inlined. Reuse the viewer build and add a size guard.
- Done when: the exported HTML opens offline and animates, and the embed snippet loads in a blank page.

### P3: Export polish
7. **Export area**: current view or whole diagram.
8. **Copy PNG / Copy SVG to clipboard**. `clipboard.write` already exists in `Toolbar.tsx`, so extend it.
9. ~~MP4 export~~ **Dropped (decided 2026-10-16).** WebM stays as the only video format. GIF presets ("Looping", "Smaller") are still optional.
10. **Record screen** (`getDisplayMedia`), as a later add-on.
- Done when: each format round-trips in Chrome. Record the Safari and Firefox support matrix in the status file.

### P4: Editing depth
11. **Insert image** (PNG/JPG/SVG, 8 MB cap, sanitized, embedded as a data URI). Engine API in `DiagramEngine.ts`, plus a LeftRail entry and a drop target.
12. **Edge options in the Inspector**: arrowhead start and end toggles, both ways, and "Default flow for new edges".
13. **Canvas background** (dots, lines, cross, none) and **snap to grid**. Persist as a view preference like `minimapPref.ts`.
14. **Font picker** with a hex field and custom colour. Check `ColorField.tsx` first, it may already cover the colour part.
- Done when: the diagram round-trips through `.drawio` without losing the new attributes.

### P5: Animation and presentation
15. **Scenario narration UI**: step caption, next and previous, token label. `ScenesPanel.tsx` exists, so compare it with their Scenario mode first.
16. **Flow mode switch** (Continuous, Causal, Scenario). The CSV marks this partial.
17. **Density control** (more or fewer in flight) and **Pulse** edge style.
18. **Laser pointer** in Present (L).
19. **Keep animations on**: a reduced-motion override.
- Done when: Present shows a mode switch, and the density and laser work in fullscreen.

### P6: Import and advanced
20. **Lucidchart CSV import** and a **page picker** for multi-page imports.
21. **Export .tf** (Terraform/OpenTofu scaffold, beta, from the existing `interop/terraform` model).
22. **Replay a trace** (HAR and OpenTelemetry, with an "evidence stays local" note).
23. ~~Repository viewer and kit~~ **Dropped (decided 2026-10-16).**

### P7: Icons and catalog (ongoing)
24. Compare `cloudCatalogFull` against our packs: category taxonomy, search, counts. This is the largest content gap and needs a licensing check (official AWS/Azure/GCP sets) before any import.

### P8: Robustness messages (fold into each phase)
25. Autosave paused because another tab changed the diagram, storage-full warning, replace-confirm on import, a crash boundary with "Something went wrong", and a 25 MiB file cap with clear errors.

## Order and effort

| Phase | Effort | Risk |
|---|---|---|
| P1 | 2-3 days | low |
| P2 | 2 days | low |
| P3 | 3 days | medium (browser codec support) |
| P4 | 4 days | medium (.drawio round-trip) |
| P5 | 3 days | low |
| P6 | 5 days | high (repository viewer fetches remote content) |
| P7 | open | licensing |
| P8 | spread across phases | low |

## Verification
- Before building each item, open the live GravelGraph page and confirm the behaviour (REA `observe_web_session` or a manual check).
- Per phase: unit tests, `npm run typecheck`, full `npm test`, a Chrome check, an ECC code review, then merge on user OK.
- Update `replica/features.csv` as each row flips to `yes`.

## Decisions (2026-10-16)
- Templates: our own content, written by Claude. Same topics as the list above, but our own wording, layout and node names.
- MP4 export: not doing it. WebM only.
- Repository viewer and kit (item 23): dropped. No remote-content fetching.
