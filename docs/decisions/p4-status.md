# Phase 4 status: icons and interop

Date: 2026-09-30. Branch `feature/p4-icons-interop` (not merged). Plan: `docs/plans/2026-09-30-phase4-icons-interop.md`.

## Decisions

- **`.gravel` import: dropped.** The plan made it conditional on a P0 go ("only if feasible": public schema, legitimate samples). No public schema or legitimate sample was found in P0 or since, and GravelGraph is a competitor whose format is not documented for third parties. Building a reader would mean reverse-engineering with no way to check the result, and the exit criterion asks for 3+ samples that we cannot obtain. Reopen only if a documented schema and samples appear. Open Decision 6 in `diagram-app-plan.md` is answered accordingly.
- **Where an import lands:** a new untitled document (user decision, 2026-09-30). An import never replaces or merges into the open diagram.
- **Icon packs:** user-imported. The app ships no vendor artwork (user decision, 2026-09-30). Terms per provider go in `docs/decisions/p4-icons.md` (work package 4a).
- **Fixtures:** public permissive samples; private files in gitignored `fixtures/private/` (user decision, 2026-09-30).

## Dependencies added

| Package | Version | Licence | Used for | Where |
|---|---|---|---|---|
| fflate | ^0.8.3 | MIT | zip read/write (icon packs, `.vsdx`) | `app` (already in the tree transitively) |
| mermaid | not added | MIT | Mermaid import | pending the 4b spike (Open Decision 3) |

## Work package 4-0 (core plumbing)

See the commit log on the branch. Results and unchecked items are recorded below as the work lands.
