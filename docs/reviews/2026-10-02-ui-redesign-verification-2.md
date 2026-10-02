# UI redesign: verification pass 2 (package G re-run)

Date: 2026-10-02. Branch `ui-redesign-a-tokens` at `bdb181e`. Findings under test: `docs/reviews/2026-10-01-ui-redesign-review-findings.md` (D1 to D11). Screenshots: `docs/reviews/ui-g2/`. No source files were edited.

## Method

- `npm run build` (tsc + vite), then `npx vite preview --port 5240`. Production build, so there is no `window.__graph`; everything went through the real UI and DOM.
- Headless Chrome 154 driven by puppeteer-core (chrome-mcp was not used). File > Open used the file-chooser fallback (`showOpenFilePicker` removed). Widths 375, 768, 1024, 1440; light and dark; empty canvas and with a diagram (`network-branch`, `cloud-aws`, `animated-flow`). 375 px runs used touch emulation.
- axe-core 4.x (default rule set including best-practice rules such as `region`) on 26 combinations. Lighthouse via the Node API on the same Chrome with `disableStorageReset`; the dark run was confirmed to render dark from its screenshot.
- Scripts live in the session scratchpad and are not committed.

## Gates

| Check | Result |
|---|---|
| `tsc -p .` (part of build) | pass |
| `NODE_ENV=test npx vitest run` | 76 files, 879 tests pass |
| `npm run build` | pass (same chunk-size and maxGraph direct-eval warnings as before) |
| Lighthouse accessibility | **100** on desktop and mobile, light and dark (was 94; failing audits `aria-valid-attr-value` etc. are gone). Best practices 100. Only unscored `valid-source-maps` is reported. |
| PWA precache | 136 entries, **8852.95 KiB** vs branch baseline 8843.95 KiB: **+9.00 KiB (+0.10%)**. Against the pre-redesign baseline 8682.40 KiB: +170.55 KiB (+1.96%). Not broken down per file. |
| Console | 0 errors and 0 warnings in every run (all widths, themes, flows, drag operations, exports) |

## Result per defect

| Id | Result | Evidence |
|---|---|---|
| D1 dark alters diagram colours | **PASS** | See below. |
| D2 canvas clipped, dead bands | **PASS** | See below. |
| D3 dangling aria-controls | **PASS** | axe: 0 violations in all 26 combinations, including `aria-valid-attr-value`, with Animate closed and open. |
| D4 rail tooltips | **PASS** | Tooltips sit to the right of the rail (x=60, button right edge ~52 to 56) and never over a neighbour. Hover order Shapes, Icons, Layers, Schedule, Layers, Icons each showed its own label with exactly one `role=tooltip` in the DOM. Sweeping Icons to Layers: nothing stale at 120 ms, "Layers" at 720 ms. `d4-rail-tooltip-*`. |
| D5 phone toolbar scroll cue | **PASS** | 375 px: scroll width 936 in 375. Initial: end fade only; scrolled mid: both; scrolled to end: start only; back to 0: end only. `d5-toolbar-375-light-*`. |
| D6 bottom card widths | **PASS** | Schedule and animation cards have identical x range at every case: 1440 = 356..1380 (1024 wide), 1024 = 68..1012 (944), 768 = 68..756 (688, with and without the inspector open). With the short inspector (bottom y=218) the cards are not narrowed; the previous 288 px reservation is gone. `d6-*`. |
| D7 axe landmarks and scroll region | **PASS** | `region`, `landmark-no-duplicate-banner`, `scrollable-region-focusable` all absent in 26 runs. Only `color-contrast` "incomplete" remains, on 2 to 6 diagram labels inside `foreignObject` (content, not chrome; contrast was computed manually, see D1). |
| D8 status pill shifts | **PASS** | Zoom out 890, Zoom 924, Zoom in 974, Fit 1019 (x) in empty, after adding a rectangle (Saved to Unsaved changes plus "1 selected"), after a second shape and after deselect. Identical. `d8-after-add-1440-light.png`. |
| D9 control heights and toggle tooltips | **PASS** (one nit, N3) | Minimum height in the 1440 toolbar, rail and status pill is 28 px (Undo, Redo, Delete, theme, panel toggles now 32x28). Under coarse pointer at 375 all are 44 px. Tooltips now show for Properties panel, Tools panel and the active rail item, by hover and by keyboard focus. `d9-toggle-tooltip-1440-light.png`. |
| D10 slider in dark | **PASS** | `accent-color` is the accent (`rgb(15,118,110)`); the track is muted and the knob teal, no white bar. `d10-slider-dark-1440.png`. |
| D11 phone drawer | **PASS** | Adding a shape closes the Shapes drawer and focus returns to the opener (real taps). Drawer height 272 px (was 651), content ends at 317 of 812. Properties and Schedule buttons both get the active state while their drawer is open (light `rgb(204,251,241)` on `rgb(15,118,110)`, dark `rgb(18,66,61)` on `rgb(94,234,212)`); Escape and scrim also return focus. `d11-*`. |

### D1 detail

`cloud-aws.drawio` and `network-branch.drawio`, File > Open, light vs dark (`d1-*`):

- Labels on explicit light fills are black in both themes: public-a/b 18.43:1 (`#e9f3e6`), private-a/b 18.21:1 (`#e6f0fa`), ap-lobby 16.93:1 (`#dae8fc`). Previously 1.0 to 1.06:1.
- Lowest label contrast anywhere: RDS Postgres, black on `#c925d1`, 4.67:1 (same in light, passes 4.5).
- Explicit `fillColor` and `strokeColor` are identical across themes (`#248814`, `#e9f3e6`, `#e6f0fa`, `#8c4fff`, `#ed7100`, `#c925d1`, `#ffffff` icon strokes, `#036897`, `#dae8fc`, `#6c8ebf`). The only differences are cells with no explicit value: the VPC default fill (`#ffffff` to `#1f2937`), the default black strokes and arrowheads (`#000000` to `#9ca3af`), and their labels (VPC, AZ a/b, "backup path", themed to `#e5e7eb` on `#1f2937`, 11.86:1). `network-datacenter`: 0 fill or stroke changes, all 16 label colours identical.
- Light theme: labels unchanged and readable (worst 4.67:1).
- Export SVG of `cloud-aws` from a dark session: byte-length and colour set are identical to the light-session export (no theme colours leak; default strokes `#000000`, VPC fill `#ffffff`). `export-svg-aws-dark-session.png` renders it on white and on a dark background.

### D2 detail

Executed at 1440 light and dark, and 1024 light, with `cloud-aws.drawio` opened at 100% (not fitted), flyout and inspector at their defaults:

- The canvas element is full-bleed (`main` = 0,0,viewport size). VPC spans x 40..940 uncut at 1440 and 1024; nothing is sliced at the card edges (`d2-aws-*`).
- Click empty space (1300,500) at 1440, (990,500) at 1024 and (150,700) / (30,700) on the left: selection clears each time. (My first left probe at (150,500) hit the VPC container itself; that was a test-point error, not a defect.) `elementFromPoint` returns the svg, not a wrapper.
- Rubberband started in the right band and in the left band selects RDS Postgres ("1 selected"), box drawn across the bands (`d2-rubberband-*`).
- Icon drag-drop (synthetic DragEvent with a real `DataTransfer` through the palette tile's `dragstart`) at x=+10, x=+40 from the left edge and y=+10, y=+40 from the top edge: `dragover` default prevented, shape added each time, in both bands. `d2-icondrop-*`.
- Connect tool with preview: preview path appears while dragging (path count 12 to 13), edge created on release (17). `d2-connect-preview-*`.
- Edge-end re-targeting: dragging the teal end handle of the ALB-b to app-b edge onto RDS Postgres shows the green valid-target outline and reconnects the edge (`d2-edge2-drag-rds.png`, `d2-edge2-after.png`); same re-target on the app-a to RDS edge changed the route at 1440 light, dark and 1024.
- Resize: bottom-right handle drag of RDS +40/+30 gives 120x60 to 160x90 at all three configurations (`d2-resize-*`).
- Wheel: Ctrl+wheel does not zoom anywhere (inside the canvas or in the bands). The app has no wheel handler, so this is a missing feature, not a regression (N4).

### Also checked

- Fit centring (two small shapes, `animated-flow`, and `animated-flow` with the schedule card open; 1440, 1024, 768; light and dark): diagram centre is within 0 to 5 px of the centre of the free area between cards, in every case (`fit-*`). The tiny-diagram case at 1024 overshoots the free area by 2 px (selection handles), negligible.
- Focus ring on canvas: keyboard focus (skip link, Enter) gives a 2 px inset ring, `#0f766e` light and `#5eead4` dark; click focus gives none (`:focus-visible` false). `focus-canvas-*`.
- `prefers-reduced-motion: reduce`: 0 of 294 elements have a transition or animation longer than 0.01 ms (37 elements do without it). Animation starts paused (Play shown).
- No horizontal page scroll at any width; no card outside the viewport at 768, 1024, 1440. `matrix-*`.
- Lighthouse: see Gates.

## New defects

None above Low. All are minor.

- **N1 (Low): empty-state card is edge to edge at 375 px.** The "Start your diagram" card is 375 px wide at x=0..375, so its rounded corners, border and shadow touch the screen edges while everything else has 12 px margins. Class `max-w-sm ... rounded-card border ... p-5`, no horizontal margin below `sm`. Fix: `mx-3` (or `w-[calc(100%-1.5rem)]`) on the container. `matrix-empty-375-light.png`.
- **N2 (Low): Fit zooms a tiny diagram to 524%.** One or two small shapes are scaled up to 524% by Fit at 1440 (415% at 1024). Probably intended ("fit to window"), but draw.io caps Fit at 100%. Suggest a max scale of 100% to 200% for Fit so it centres rather than magnifies. `fit-two-shapes-*`.
- **N3 (Low): control heights are still two sizes in one row.** Select, Connect and the two Add shape buttons are 32 px, the rest 28 px (within the plan's 28 to 32 range; D9 is closed). Align to one height if a uniform row is wanted.
- **N4 (Low, feature gap): no Ctrl+wheel or pinch zoom.** Zoom is by buttons only. Not in scope of D2; noted because the earlier review listed it as unconfirmed.
- **N5 (Info): exported SVG has a transparent background**, so default black text and strokes are unreadable if embedded on a dark page. Pre-existing and not theme related.

The earlier plan deviations (no Geometry/Style sections, Basic-only flyout, opening a diagram does not Fit, placeholder icons, hidden animation bar until Animate) are unchanged. Opening a diagram still leaves part of it under the toolbar pill at 768 (`matrix-diagram-768-dark.png`), by design (no auto-Fit).

## Not checked

- Safari, Firefox, Edge, real touch devices, real screen reader, forced-colors mode, 200% browser zoom.
- Hover and pressed state fidelity for every control; touch long-press tooltips.
- Layers tab row actions (rename, lock, visibility, delete), icon-pack import, PWA update prompt, PNG/PDF/VSDX export contents, vsdx, terraform and CDP imports.
- Schedule card narrowing when a tall inspector (selection, Layers tab) does reach the stack's y-range (`useStackReservesRight` true branch); only the short-inspector case was measured.
- Focus auto-scroll of the 375 px toolbar pushing Shapes and Properties out of view (fades are present, but the focus case was not driven).
- Lighthouse performance and PWA categories; per-file bundle breakdown.
- Edge-end re-targeting in the 1024 dark and 768 combinations (done at 1440 light/dark, 1024 light); dev server build.
- Draw.io GUI round trip and Visio check (owed from earlier phases).

## Verdict

D1 to D11 all pass. Merge blockers D1 and D2 are resolved. Remaining items N1 to N5 are Low and do not block.
