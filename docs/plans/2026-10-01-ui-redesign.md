# UI redesign plan — 2026-10-01

Status: PLAN, not started. Direction chosen 2026-10-01: mockup **B (teal, floating panels, canvas-first)**. Source: `ui-ux-pro-max` skill (design-system, product, style, color, typography searches) plus a read of the current UI code.

Chosen mockup (private artifact, light and dark boards): https://claude.ai/artifact/TnS9zp2pN1wxxwiMq5TYrm. The rejected option A (blue, docked panels) is https://claude.ai/artifact/YbvLU3KAk2CkDth1zWS6iL. Where this plan and the mockup disagree, the mockup wins.

Goal: the app works; make it look and feel like a professional diagram editor. Keep all behavior. Visual and interaction layer only.

## 1. Current state (from code, not run in a browser)

- React 19 + Tailwind v4, 2170 lines in `app/src/ui/*.tsx`, theme in `app/src/index.css` and `app/src/theme.ts`.
- All colors are raw Tailwind classes (`slate-*`, `blue-600`) repeated in every component. No semantic tokens. Dark mode is a `.dark` class with `dark:` variants everywhere.
- System font. No type scale. Default controls are `text-sm` text buttons (`controls.tsx`), with `Ungroup`, `Group` and similar as text labels.
- Toolbar is about 35 controls in one row (`Toolbar.tsx`), grouped with `role="group"` and `MenuButton` menus.
- Fixed side panels: palette `w-44`, properties `w-56`, drawers below `md`.
- A11y/layout review already done and fixed (`docs/reviews/2026-10-01-ui-review.md`, commits 270e926 and 05ed9e9). Do not redo it; keep it green.

## 2. Skill findings, and what was rejected

Searches run: `--design-system` ("diagram editor canvas productivity tool professional"), `--domain product|style|color|typography`.

| Area | Skill result | Decision |
|---|---|---|
| Product match | Developer Tool / IDE, and Productivity Tool: Flat Design + Micro-interactions, Minimalism and Swiss as secondary | Adopt. Flat, quiet chrome so the canvas is the focus. |
| Style | Flat Design, Data-Dense Dashboard (minimal padding 8-12px, 12-14px type, sticky headers, 36px rows) | Adopt Flat plus dense-panel rules for toolbar, properties, layers, schedule. |
| Landing pattern | "Product Demo + Features" | **Reject.** This is a landing-page pattern; the app has no landing page. |
| Palette | First result was teal `#0D9488` primary and orange `#EA580C` accent on a mint background | **Teal accent adopted, mint background rejected.** A tinted background fights diagram content colors; surfaces stay near-neutral (a faint green-grey tint, no mint). Accent is darkened to `#0F766E` because `#0D9488` is 3.74:1 on white and fails text contrast. No orange accent. |
| Typography | Inter (Modern Dark Cinema) or IBM Plex Sans + JetBrains Mono (Developer Mono) | **IBM Plex Sans for UI, IBM Plex Mono for numeric fields and shortcut hints** (as in mockup B). **Self-host** the fonts (PWA and offline desktop build; no Google Fonts CDN). The mockup loads them from Google Fonts only because the design tool requires it. |
| Motion | Dial 3/10, 150-200ms ease, reduced-motion respected | Adopt. Existing reduced-motion rule stays. GSAP scroll-reveal snippet is **rejected** (not a scrolling page). |
| UX / React stack queries | 0 results for "inspector panel toolbar tooltip shortcut" and "panel drawer layout" | No database match. The panel, tooltip and shortcut rules in section 4 are general defaults, not skill output. |

Dials used: `--density 7 --motion 3`. `--variance` not set.

## 3. Design direction

Quiet, dense, tool-like. Canvas is the hero, chrome recedes. **The canvas fills the whole window; all chrome floats over it** as separate rounded cards (mockup B).

- Surfaces: three levels. `canvas` (near-white `#FAFBFA` / near-black `#0C1413`), `panel` (inset fields, tab track), `raised` (every floating card, menu, toast, tooltip). Floating cards carry a soft shadow plus a 1px border. This replaces the earlier "borders over shadows" rule, because cards sit over a grid and need separation.
- Canvas background is a line grid (24px, very low contrast), not dots, following the theme.
- One accent, teal `#0F766E` (fills, white text on it passes 5.4:1; in dark mode accent text is `#5EEAD4` on `#12423D` soft fill). Used for selection, focus, primary action (Export), active tool. Status colors (danger, warning, success) stay separate from the accent.
- Radius: 6px small controls, 8px inputs and rail buttons, 12px floating cards, full pill for the tool bar and status pill and active tool. Dialogs 12px.
- Spacing scale on 4px, card padding 8-12px, control height 28-32px (24px minimum target stays per WCAG 2.5.8; 44px on touch viewports).
- Type scale: 11 / 12 / 13 / 14. Section headings are 11px uppercase with 0.04em tracking.
- Diagram colors (imported or drawn) are content, never themed. Mockup B shows the same colors in light and dark.

### Layout (from mockup B, 1440x900)

| Zone | Content |
|---|---|
| Top-left card | App mark, file name with extension, File menu, undo, redo |
| Top-center pill | Tool radio (select, connect; active is a solid accent pill), divider, insert (rectangle, ellipse, text, image) |
| Top-right card | Arrange menu, Animate, theme toggle, inspector toggle, Export (primary, solid accent) |
| Left rail | Floating 44px vertical bar: Shapes, Icons, Layers, Schedule. The active item opens a flyout next to it. |
| Left flyout | 232px card: title, search with icon, collapsible sections (Basic, Flowchart, Network, Cloud), 3-column tiles with icon and caption, selected tile uses accent soft fill |
| Right inspector | 264px card: segmented tabs (Design / Layers / Schedule), shape title and type, collapsible Geometry / Style / Text sections |
| Bottom-center | Status pill (Saved dot and text, selection count, zoom out, mono zoom value, zoom in, Fit). Toast sits above it. |

Menus and tooltips as in the mockup: 28px items, mono shortcut column, 9px separator rows, highlighted item uses accent soft, no submenus. Tooltip is a dark chip with label and mono shortcut hint.

## 4. Work packages

Order matters: A before everything, then B to E can run in parallel on disjoint files.

**A. Tokens and theme foundation** (`index.css`, `theme.ts`, `index.html`)
- Define semantic tokens as CSS variables under `@theme` (Tailwind v4): canvas, panel, raised, border, text, text-muted, accent, accent-text, accent-soft, grid, shadow, danger, ring. Light and dark values taken from mockup B (light: canvas `#FAFBFA`, panel `#F1F5F4`, raised `#FFFFFF`, border `#DCE5E3`, text `#10201D`, muted `#4B5E5A`, accent `#0F766E`, accent-soft `#CCFBF1`, grid `#EBF0EF`; dark: canvas `#0C1413`, panel `#121C1B`, raised `#18241F`, border `#2A3A37`, text `#E6EFEC`, muted `#9DB0AB`, accent `#0F766E`, accent-text `#5EEAD4`, accent-soft `#12423D`, grid `#17221F`). AA contrast checked for every text pair.
- Self-hosted IBM Plex Sans (400/500/600) and IBM Plex Mono (400/500) (woff2 in `app/public/fonts`, `font-display: swap`, preload the regular weight). Update `THEME_COLOR` and the PWA manifest colors to match.
- Done when: no new raw hex in components; both themes render; contrast table committed to `docs/decisions/`.

**B. Primitives** (`controls.tsx`, `MenuButton.tsx`, `Drawer.tsx`)
- Move every color to tokens. Variants: ghost, outline, primary, danger. States: hover, active, pressed, focus-visible, disabled, loading.
- Real tooltip component (label + shortcut hint, 400ms delay, keyboard-focus trigger, `aria-describedby`), replacing native `title`.
- Menus: consistent item height, shortcut column, separators, checked items, submenu-free.
- Done when: existing component tests pass and a visual sheet of all states exists.

**C. Toolbar and app shell** (`Toolbar.tsx`, `App.tsx`)
- Canvas becomes full-window; toolbar, rail, flyout, inspector and status are absolutely positioned floating cards over it (see Layout in section 3). The old fixed-width side columns go away.
- Icon buttons (SVG, one icon set, no emoji) for common actions; text only for menus. Group dividers. Rare actions stay in menus.
- Top-left card: file + undo/redo. Top-center pill: tool radio (select / connect) and insert. Top-right card: arrange, animate, theme, inspector toggle, Export primary.
- Bottom status pill: saved state, selection count, zoom, Fit, as visible text.
- Toasts replace the in-flow notice banner so the canvas never shifts.
- Floating cards must never cover the whole diagram: keep pan/zoom and "Fit" computing their viewport from the free area between cards, and let cards collapse (rail toggle, inspector toggle) to free the canvas.
- Done when: toolbar height is constant at every width at or above `md`; below `md` the existing drawer behavior is kept (cards become the drawers, no floating overlap on phones).

**D. Panels** (`IconPalette.tsx`, `PropertiesPanel.tsx`, `LayersPanel.tsx`)
- Palette moves to a left icon rail plus flyout card (Shapes, Icons, Layers, Schedule). Collapsible sections with persistent state, 3-column icon+caption tiles, search field with clear button, selected state uses accent soft.
- Layers and Schedule become inspector tabs / rail panels instead of separate fixed columns; keep their current behavior.
- Properties (inspector card): segmented tabs, grouped collapsible fields (Geometry / Style / Text), color field with inline swatch plus hex input, swatch row, mono for numeric fields.
- Empty states with one-line guidance.

**E. Canvas surface** (`App.tsx` EmptyHint, `engine/` theme hooks)
- Subtle 24px line grid that follows theme (mockup B). Selection outline from the accent with round handles; connection-point colors from the accent. Rubber band, and hover highlight as a 2px accent-soft ring (mockup B).
- Real empty state: the three starting actions as buttons, not only a sentence.
- Check that diagram colors from imported draw.io files are never altered by the theme.

**F. Dialogs, schedule, animation bar** (`ImportTextDialog.tsx`, `SchedulePanel.tsx`, `AnimationBar.tsx`, `UpdatePrompt.tsx`)
- Same tokens, radius, and `raised` surface. Keep the focus trap and Escape behavior from the previous review.

**G. Verification** (last)
- Browser check at 375 / 768 / 1024 / 1440 px, light and dark, with `prefers-reduced-motion`. Screenshots saved under `docs/reviews/`.
- Axe/Lighthouse accessibility score does not drop. Contrast 4.5:1 text, 3:1 UI.
- Full `npm test` and `npm run typecheck` green. Bundle size delta recorded (fonts add weight).

## 5. Agents (voltagent)

The existing review already used `voltagent-core-dev:ui-designer`. Picks for this plan:

| Package | Agent | Why |
|---|---|---|
| Direction check, A, B | `voltagent-core-dev:ui-designer` | Design systems, tokens, component specs, accessibility. Best fit for the foundation. |
| C, D, E, F implementation | `voltagent-lang:react-specialist` | The work is inside an existing React 19 codebase: state, render performance, panel behavior. Preferred over `frontend-developer`, which targets building whole apps across frameworks. |
| Review after each package | `ecc:react-reviewer` and `ecc:a11y-architect` | Per the saved workflow preference: review after coding. |
| G | `voltagent-qa-sec:ui-ux-tester` | Drives the app in a browser against documented flows and reports defects. Needs `chrome-mcp`; fall back to `voltagent-qa-sec:accessibility-tester` if unavailable. |

Not chosen: `voltagent-core-dev:design-bridge` (only for copying a named brand's DESIGN.md), `electron-pro` (shell is Tauri), `nextjs-developer`, `typescript-pro` (types are not the problem).

Parallel rule (from saved preferences): A first, alone. After that B, then C/D/E/F in parallel only if each agent owns separate files and its own dev-server port. Merge to main only after the user approves.

## 6. Open decisions for the user

Decided 2026-10-01:

1. Accent and layout: **teal `#0F766E`, floating canvas-first layout (mockup B).** Blue and docked panels (mockup A) rejected.
2. Font: **IBM Plex Sans + IBM Plex Mono**, self-hosted (as in mockup B).
3. Icon set: **deferred.** The user will create a separate task. Mockup B uses Lucide-style stroke paths as placeholders; do not treat them as a decision. Task C and D must take icons through one small icon component so the set can be swapped later without touching call sites.
4. Scope: **all packages A-G, delivered in phases.** The user starts execution after this plan update; order stays A, B, then C/D/E/F, then G. Phase boundaries and review checkpoints are still to be set at start.

## 7. Risks

- Fonts and any new icon set raise bundle size; the PWA precache list and the Docker/Tauri builds must be re-checked (these are still uncompiled per the Phase 5 status).
- Token migration touches nearly every UI file; the existing a11y fixes (focus ring, reduced motion, 24px targets) must not regress.
- Floating layout risks: cards covering diagram content at narrow widths, hit-testing between cards and the canvas (pointer events must pass through the empty space around cards), and pan/zoom/Fit assuming the full window is free. Check at 1024 px and 768 px first.
- Mockup B was never rendered or tested in a browser; pixel positions (tooltip, menu anchors) are approximate and must be rebuilt from real component geometry.
- Skill output was checked only for relevance to a landing-page style product; items marked rejected above should not be applied from the raw design-system output.
