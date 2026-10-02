# UI redesign: review findings (package G)

Date: 2026-10-01. Branch: `ui-redesign-a-tokens`, verified at `d569cf5`. Plan: `docs/plans/2026-10-01-ui-redesign.md`. Screenshots: `docs/reviews/ui-g/` (commit `3888af2`). Earlier fix-pass screenshots: `docs/reviews/ui-fix/`, shell screenshots: `docs/reviews/ui-c/`.

Status: not merged to `main`. D1 and D2 should be fixed before merging. Everything below comes from the G verification agent's report; nothing here has been fixed yet.

## Method

Production build served with `vite preview` on port 5220, driven in headless Chrome 154 through puppeteer-core. Widths 375, 768, 1024 and 1440 px, light and dark, empty canvas and with a diagram. Since it was a production build, `window.__graph` was not available and everything went through the real UI. Files were opened through the file-chooser fallback. The scripts were kept in the scratchpad and are not in the repo.

## Gates

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `NODE_ENV=test npx vitest run` | 75 files, 856 tests pass |
| `npm run build` | pass (chunk-size and maxGraph direct-eval warnings, both pre-existing) |
| Lighthouse accessibility, branch | 94 (failing: `aria-valid-attr-value`, `valid-source-maps`) |
| Lighthouse accessibility, baseline `0f0d34c` | 94 (failing: `label-content-name-mismatch`, `landmark-one-main`, `target-size`, `valid-source-maps`) |
| Lighthouse best practices | 100 on both |
| PWA precache, baseline | 131 entries, 8682.40 KiB |
| PWA precache, branch | 136 entries, 8843.95 KiB (+5 entries, +161.55 KiB, +1.9%) |

The Lighthouse dark runs were not independently confirmed to have rendered dark. The precache delta was not broken down per file.

## Verified working

- Floating cards match mockup B at 768, 1024 and 1440. No card overlaps and no card outside the viewport.
- Toolbar height is a constant 44 px from 768 up (checked at 12 widths, also with a selection and a long file name). No horizontal page scroll at any width.
- 375 px: nothing floats. Shapes and Properties drawers are `role=dialog` with `aria-modal`. Scrim click, Close button and Escape close them, and Escape returns focus to the opener. Touch targets are at least 44 px under coarse-pointer emulation.
- Header and bottom-stack wrappers are `pointer-events-none`. Fit with Schedule and Animate open places the diagram inside the free area.
- Toast floats above the status pill, takes no layout space, can be dismissed, and auto-dismisses.
- File and Arrange menus: 28 px items, mono shortcut column, separators, ArrowDown/Home/End, Tab closes, Escape returns focus. Arrange disabled states are correct with no selection and with one shape selected.
- Select/Connect radio, V/C only on canvas or body focus (ignored on a focused button and inside a menu), connect-drag creates a connector, undo/redo by buttons and keys.
- Theme toggle recolours the selection outline (`#0f766e` to `#5eead4`).
- Inspector Design/Layers tabs work with arrow, Home and End.
- Import dialog: focus lands in the textarea, Tab stays inside, Escape closes and returns focus to File. Mermaid import creates a new untitled document with a toast.
- Empty-state buttons: Add a shape, Open icons and Import a diagram all work.
- Keyboard-only pass at 1440: skip link, toolbar, empty-state buttons, rail, flyout tiles, inspector, status pill. Every stop has a visible 2 px focus ring and there are no traps.
- Explicit `fillColor` and `strokeColor` of imported draw.io fixtures are byte-identical in light and dark (see D1 for what is not unchanged).
- `prefers-reduced-motion`: 0 of 310 elements have a transition or animation over 0.01 ms.
- Console: 0 errors and 0 warnings in every run.
- Contrast from rendered styles: 60 distinct text styles per theme at 1440, none below 4.5:1. Values match `docs/decisions/2026-10-01-ui-tokens-contrast.md`. Disabled controls were excluded.

## Defects

Severity as given by the verification agent.

### D1 (High): dark theme alters diagram content colours

Imported draw.io labels on explicit light fills are unreadable in dark, and default strokes and fills change, which breaks the plan rule that diagram colours are content and never themed.

- Repro: dark theme, File > Open `fixtures/cloud-aws.drawio` (or `network-branch.drawio`). Labels public-a/b, private-a/b and ap-lobby are nearly invisible.
- Measured: fills are unchanged but the label colour flips from black to `#e5e7eb` or `#e6efec`. `#e6efec` on `#dae8fc` is 1.06:1, `#e5e7eb` on `#dae8fc` is 1.00:1 (light is 13.6:1).
  - `cloud-aws`: 10 of 12 label colours differ between themes; 13 of 22 shapes have a changed fill or stroke (white default fills become `#1f2937`, black strokes become `#9ca3af`, even on shapes with an explicit light fill).
  - `network-datacenter`: 0 fill or stroke changes, but all 16 label colours change.
- Screenshots: `defect-dark-label-contrast-aws-1440-dark.png`, `diagram-1440-dark.png`, `cards-768-dark.png`.
- Suspected file: `app/src/engine/MaxGraphEngine.ts` around line 124 (`dark: { fill: '#1f2937', stroke: '#9ca3af', text: '#e5e7eb' }`).
- Suggested fix: theme only cells with no explicit fill, stroke or font colour. For an explicit `fillColor` with no `fontColor`, keep `#000` or choose black or white by fill luminance, as draw.io "automatic" does. Same for the default stroke.
- Note: the earlier E-package test only checked authored colours in the XML and rendered styles. It did not cover default label colour on authored fills. Add that case.

### D2 (High): canvas sized to the free area clips diagrams and leaves dead pointer bands

`useFreeArea` now sizes the canvas element to the area between the floating cards (this was the fix for the earlier padding offset, which broke rubberband, connect and edge drops).

- Repro 1: 1440 px, open `cloud-aws.drawio` with flyout and inspector open (default). The VPC box is sliced at x=1152 although the grid continues to 1440. At 1024 px "Service" is cut at x=736. Opening a diagram does not Fit, so this is the normal state after opening a large diagram.
- Repro 2: select a shape, then click empty space at (1300, 500) or (150, 500) where no card sits. The selection is not cleared. Clicking inside the canvas at (700, 650) clears it. `elementFromPoint` in the bands returns `.graph-surface`, not `main`. So click-to-deselect, rubberband start and icon drag-drop (`onDrop` is on `main`) fail in the 288 px right and 308 px left bands.
- Not confirmed: Ctrl+wheel zoom (could not confirm it works even inside the canvas).
- Contradicts plan section 3 ("canvas fills the whole window", pointer passes through gaps).
- Screenshots: `defect-dead-band-1440-light.png`, `cards-1024-light.png`, `defect-dark-label-contrast-aws-1440-dark.png`.
- Suspected files: `app/src/ui/useFreeArea.ts`, and the `graph-surface` wrapper in `app/src/ui/App.tsx` around line 188.
- Suggested fix options:
  - Keep `main` full-bleed and use the free area only as Fit and centring insets, with the engine subtracting container padding in its client-to-graph conversions (the route the fix agent rejected as riskier, so re-test rubberband, connect preview, edge-handle drag and edge drops if you take it).
  - Or forward pointer, wheel and drop events from the wrapper bands to the canvas.
- Whichever route: re-run the pointer checks the fix agent used (rubberband on the visible shape, connect with preview, edge-end re-targeting, resize, icon drop at +10 px and +40 px from the left and top edges).

### D3 (Medium): `aria-controls` points at a missing id

`aria-controls="animation-card"` is set while the card is closed and does not exist in the DOM. axe and Lighthouse report `aria-valid-attr-value` (critical) at every width and theme until Animate is opened.

- Suspected file: `app/src/ui/Toolbar.tsx` around line 289.
- Suggested fix: `aria-controls={open ? 'animation-card' : undefined}`, or always render the container.

### D4 (Medium): rail tooltips cover the next button

- Repro: 1440 px, hover the Icons rail button for 500 ms. The chip renders below it at x 11..57, y 155..179, directly over the Layers button. Moving to Layers keeps the "Icons" chip alive because of the hoverable-chip grace rule, so "Layers" never shows.
- Screenshots: `defect-rail-tooltip-hidden-1440-light.png`, `rail-tooltip-schedule-1440-light.png`.
- Suspected files: `app/src/ui/Tooltip.tsx` (always places below), `app/src/ui/LeftRail.tsx`.
- Suggested fix: add a `side` prop and place rail tooltips to the right of the button. Also make a new tooltip replace a stale one instead of waiting for the grace timer.

### D5 (Medium): phone toolbar hides most controls with no scroll cue

At 375 px the toolbar group is 936 px wide in a 375 px viewport. Redo, Select/Connect, Add shape, Edges, Arrange, Animate, theme toggle and Export are off-screen with no fade or chevron. Focus auto-scroll can push Shapes and Properties out of view.

- Screenshots: `empty-375-light.png`, `phone-after-add-375-dark.png`.
- Suspected file: `app/src/ui/Toolbar.tsx` header group (`overflow-x-auto`).
- Suggested fix: an edge fade or scroll hint, or move Export, Animate and the theme toggle into an overflow menu.

### D6 (Medium): bottom cards are narrowed by the inspector column

At 1024 px (and 768 px with the inspector open) the Schedule card spans x 70..735 because `--stack-r` reserves the full 288 px inspector column even where the inspector is short (it ends at y=218). The table is cut mid-column ("Gatewa", no port columns) and needs inner scroll. At 1440 px the table is cut at "TO PORT". The schedule card (844 px) and animation card (768 px) have different widths.

- Screenshots: `cards-1024-light.png`, `flow-schedule-1440-light.png`.
- Suspected file: `app/src/ui/App.tsx` (`stackStyle` and the `max-w-5xl` / `max-w-3xl` classes).
- Suggested fix: reserve the right column only when the inspector reaches the stack's y-range, and use one shared max width.

### D7 (Low-Medium): axe landmark and scroll-region findings

- `scrollable-region-focusable` (serious) on `#diagram-canvas`: it is `overflow-auto` with `tabindex=-1`. Already present at baseline.
- `region` (moderate): the h1, `#tool-rail` (not at 375) and the toast and empty-state wrappers sit outside landmarks.
- Suspected files: `app/src/ui/App.tsx` `<main>` around line 189, `app/src/ui/LeftRail.tsx`.
- Suggested fix: `tabIndex={0}` on the canvas, wrap the h1 in a header, give the rail a labelled `nav` or `aside`. Check the full-canvas focus outline that `tabIndex={0}` and keyboard focus will show (the fix agent already saw it once and left it).
- axe `color-contrast` came back "incomplete" on 2 to 4 nodes at each run; manual computation found none below 4.5:1.

### D8 (Low): status pill resizes on state change

Repro: 1440 px, add a shape. "Saved" becomes "Unsaved changes", then "1 selected" appears. Zoom out moves from x=674 to 759 and Fit from 803 to 899, so rapid clicks after an edit hit the wrong button.

- Screenshots: `flow-add-shape-1440-light.png` vs `flow-open-icons-1440-light.png`.
- Suspected file: `app/src/ui/StatusPill.tsx`.
- Suggested fix: `min-width` on the status and selection segments.

### D9 (Low): inconsistent control heights and missing tooltips on toggles

- Heights in one row: 32x24 (Undo, Redo, Delete, theme toggle, panel toggles), 32x32 (Select, Connect, Add shape), 28 high (File, Edges, Arrange, Animate). The plan says 28 to 32 px, so the 24 px buttons are below spec.
- Buttons with `aria-expanded` (Tools panel, Properties panel, the active rail item) never show a tooltip. `disabled={... expanded ...}` at `app/src/ui/controls.tsx` line 117 is meant for menus but also hits panel toggles.
- Suggested fix: `min-h-7` everywhere, and exempt non-menu toggles from the tooltip suppression.

### D10 (Low): animation slider is bright white in dark

The native range slider track is louder than anything else on the card.

- Screenshot: `cards-768-dark.png`.
- Suspected file: `app/src/ui/AnimationBar.tsx`.
- Suggested fix: `accent-color` plus a token-based track.

### D11 (Low): phone drawer behaviour

- Adding a shape from the Shapes drawer leaves the drawer open, so the new shape is hidden behind the scrim.
- The 651 px drawer is mostly empty below the 4 tiles (`phone-drawer-shapes-375-light.png`).
- The toolbar's Properties button shows no active state while its drawer is open, but Schedule does.
- Suspected files: `app/src/ui/App.tsx` (Drawer usage), `app/src/ui/Toolbar.tsx` (phone buttons).

## Plan deviations (recorded, not regressions)

- The inspector has no Geometry or Style sections. `PropertiesPanel.tsx` documents why: the engine has no setters, so `ColorField` and `NumberField` exist and are tested but are not visible anywhere.
- Inspector tabs are Design and Layers only. Schedule is a rail item and a bottom card.
- The Shapes flyout has only a Basic section (plan listed Basic, Flowchart, Network, Cloud).
- The rail has no arrow-key roving.
- Insert pill has rectangle and ellipse only (the engine has no text or image shapes).
- Opening a diagram does not Fit it. At 375 px the imported branch diagram runs off the right edge (`diagram-375-light.png`). Not checked whether the baseline did the same.
- Icon set is still the Lucide-style placeholder set in `app/src/ui/Icon.tsx`. The icon decision is deferred to a separate task (plan section 6, item 3).
- The animation bar is hidden until Animate is clicked (it used to be always visible).
- Overlapping "backup path" and "fw-01" labels in `network-branch.drawio` are fixture content, not a defect.

## Skipped or deferred from earlier review passes

- Selecting the schedule row when a cell receives focus (WCAG 3.2.1 concern raised in the C-F a11y review): left as is, because keyboard users navigate the schedule with Up and Down. This is a UX decision for the owner.
- Single-character shortcuts: the fix used focus scoping (V, C, Delete and Backspace fire only when the canvas or body has focus). An Alt+key variant and a settings toggle were not added.
- Selection Escape and tooltip edge case: after a menu pick, hovering the trigger shows no tooltip until it loses focus or a key is pressed.
- Tooltip hides on any scroll while visible. A keyboard-focus tooltip could hide immediately if focus scrolls the page. Not checked in a browser.
- `public/favicon.svg` and the icon PNGs still use the old slate and sky colours.
- `docs/reviews/ui-c`, `ui-fix` and `ui-g` hold screenshots only; the fix agent's CDP scripts were not committed.

## Not checked

- Hover and pressed state fidelity for every control (only focus, disabled and active were inspected). Tooltip hoverability onto the chip and touch long-press were not checked.
- Layers tab row actions (rename, lock, visibility, delete): screenshotted (`flow-inspector-layers-1440-light.png`) but not exercised. The row looked tight.
- Ctrl+wheel and pinch zoom, palette-icon drag-drop onto the canvas, icon-pack import, the PWA update prompt, export file contents (the SVG export click showed no separate toast in the probe), vsdx, terraform and CDP imports, shape resize drag.
- Real touch devices, Safari, Firefox, forced-colors mode, 200% zoom, a real screen reader.
- The dev server (everything ran against the production preview), Lighthouse performance and PWA categories, a full axe baseline (only 375 light empty was compared), and Edge (it would not launch headless here).
- Draw.io GUI round trip and Visio check, owed from earlier phases.

## Suggested order

1. D1, D2 (merge blockers). Fix D2 first, since it changes the layout other fixes depend on, then re-run the pointer checks.
2. D3 (one line), D7, D4.
3. D5, D6, D8, D9.
4. D10, D11.
5. Re-run G on the fixed branch (same widths, light and dark, with `cloud-aws.drawio` in dark).
