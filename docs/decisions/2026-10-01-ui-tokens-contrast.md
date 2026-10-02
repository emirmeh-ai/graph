# UI tokens: contrast table (work package A)

Date: 2026-10-01. Source of values: `app/src/index.css` (`@theme` for light, `.dark` for dark). Ratios are WCAG 2.x relative-luminance contrast, computed by script (formula: sRGB linearization, (L1+0.05)/(L2+0.05)), not estimated. Thresholds: 4.5 for text, 3.0 for UI components and focus indicators. Rows marked n/a are decorative or informational and carry no WCAG requirement.

## Findings and fixes

- **Fail found and fixed:** in dark, `accent` (#0F766E) as an outline or active indicator on `raised` is 2.93:1 (below 3). Rule adopted: in dark, `accent` is a fill only (white text on it is 5.47:1); outlines, active indicators and selection strokes use `accent-text` (#5EEAD4) or `ring`. The same rule is applied in light for consistency (both are #0F766E there).
- **Token added beyond the plan list:** `border-strong` (light #68807B, dark #6A8480). The plan's `border` (1.24:1 light, 1.56:1 dark) is a decorative card edge and fails 3:1 as a form-control boundary (WCAG 1.4.11). Inputs, selects and checkboxes must use `border-strong`.
- Additional tokens not in the plan list: `accent-fg` (text on accent fill), `warning`, `success`.
- Status colors were chosen by this table (not in the mockup): light danger #B91C1C, warning #B45309, success #15803D; dark danger #F87171, warning #FBBF24, success #4ADE80. All pass 4.5 on canvas, panel and raised.
- Diagram content colors are never themed and are not covered here.
- `accent-soft` as a fill against its surroundings is 1.13 (light) and 1.43 (dark): the selected state must also be marked by text color or an outline, not by the fill alone.
- **Warning text on tints (fail found, fixed with a token):** raw `warning` fails 4.5:1 over its own tint in light (`warning` on `warning/10`: 4.23 on canvas, 4.01 on panel, 4.39 on raised; `/15`: 3.96, 3.75, 4.08). New token `warning-text` (light #92400E, dark #FBBF24 = warning) is the only color for warning text on or near a warning tint: 5.30 to 6.20 on the tints in light. Raw `warning` stays for dots, borders and fills (`bg-warning`), never for text over `bg-warning/N`. `warning-text` and the danger tints are in the table.
- **Danger tints:** `text-danger` over `bg-danger/10`, `/15` and `/20` on canvas, panel and raised was added to the table. `/20` fails 4.5:1 (light on canvas 4.41 and panel 4.21; dark on raised 4.29), so the danger button's active state moved from `/20` to `/15` and `/20` must not be used under danger text. `/10` (hover) and `/15` (pressed, active) pass on all three surfaces in both themes. Tint rows are the alpha composite of danger over the surface.

## Results

### Light

| Pair | Foreground | Background | Ratio | Required | Result |
|---|---|---|---|---|---|
| text on canvas | #10201D | #FAFBFA | 16.24 | 4.5 | PASS |
| text-muted on canvas | #4B5E5A | #FAFBFA | 6.64 | 4.5 | PASS |
| accent-text on canvas | #0F766E | #FAFBFA | 5.28 | 4.5 | PASS |
| danger on canvas | #B91C1C | #FAFBFA | 6.24 | 4.5 | PASS |
| warning on canvas | #B45309 | #FAFBFA | 4.84 | 4.5 | PASS |
| success on canvas | #15803D | #FAFBFA | 4.84 | 4.5 | PASS |
| warning-text on canvas | #92400E | #FAFBFA | 6.83 | 4.5 | PASS |
| danger on danger/10 tint over canvas | #B91C1C | #F4E5E4 | 5.29 | 4.5 | PASS |
| danger on danger/15 tint over canvas | #B91C1C | #F0DAD9 | 4.85 | 4.5 | PASS |
| warning-text on warning/10 tint over canvas | #92400E | #F3EAE2 | 5.97 | 4.5 | PASS |
| warning-text on warning/15 tint over canvas | #92400E | #F0E2D6 | 5.59 | 4.5 | PASS |
| raw warning on warning/10 tint over canvas (informational) | #B45309 | #F3EAE2 | 4.23 | - | n/a |
| raw warning on warning/15 tint over canvas (informational) | #B45309 | #F0E2D6 | 3.96 | - | n/a |
| ring on canvas | #0F766E | #FAFBFA | 5.28 | 3 | PASS |
| accent-text as outline/active indicator on canvas | #0F766E | #FAFBFA | 5.28 | 3 | PASS |
| border-strong (input boundary) on canvas | #68807B | #FAFBFA | 4.08 | 3 | PASS |
| text on panel | #10201D | #F1F5F4 | 15.33 | 4.5 | PASS |
| text-muted on panel | #4B5E5A | #F1F5F4 | 6.27 | 4.5 | PASS |
| accent-text on panel | #0F766E | #F1F5F4 | 4.98 | 4.5 | PASS |
| danger on panel | #B91C1C | #F1F5F4 | 5.89 | 4.5 | PASS |
| warning on panel | #B45309 | #F1F5F4 | 4.57 | 4.5 | PASS |
| success on panel | #15803D | #F1F5F4 | 4.56 | 4.5 | PASS |
| warning-text on panel | #92400E | #F1F5F4 | 6.45 | 4.5 | PASS |
| danger on danger/10 tint over panel | #B91C1C | #EBDFDE | 4.97 | 4.5 | PASS |
| danger on danger/15 tint over panel | #B91C1C | #E9D4D4 | 4.57 | 4.5 | PASS |
| warning-text on warning/10 tint over panel | #92400E | #EBE5DD | 5.67 | 4.5 | PASS |
| warning-text on warning/15 tint over panel | #92400E | #E8DDD1 | 5.30 | 4.5 | PASS |
| raw warning on warning/10 tint over panel (informational) | #B45309 | #EBE5DD | 4.01 | - | n/a |
| raw warning on warning/15 tint over panel (informational) | #B45309 | #E8DDD1 | 3.75 | - | n/a |
| ring on panel | #0F766E | #F1F5F4 | 4.98 | 3 | PASS |
| accent-text as outline/active indicator on panel | #0F766E | #F1F5F4 | 4.98 | 3 | PASS |
| border-strong (input boundary) on panel | #68807B | #F1F5F4 | 3.85 | 3 | PASS |
| text on raised | #10201D | #FFFFFF | 16.85 | 4.5 | PASS |
| text-muted on raised | #4B5E5A | #FFFFFF | 6.89 | 4.5 | PASS |
| accent-text on raised | #0F766E | #FFFFFF | 5.47 | 4.5 | PASS |
| danger on raised | #B91C1C | #FFFFFF | 6.47 | 4.5 | PASS |
| warning on raised | #B45309 | #FFFFFF | 5.02 | 4.5 | PASS |
| success on raised | #15803D | #FFFFFF | 5.02 | 4.5 | PASS |
| warning-text on raised | #92400E | #FFFFFF | 7.09 | 4.5 | PASS |
| danger on danger/10 tint over raised | #B91C1C | #F8E8E8 | 5.45 | 4.5 | PASS |
| danger on danger/15 tint over raised | #B91C1C | #F5DDDD | 5.01 | 4.5 | PASS |
| warning-text on warning/10 tint over raised | #92400E | #F8EEE6 | 6.20 | 4.5 | PASS |
| warning-text on warning/15 tint over raised | #92400E | #F4E5DA | 5.76 | 4.5 | PASS |
| raw warning on warning/10 tint over raised (informational) | #B45309 | #F8EEE6 | 4.39 | - | n/a |
| raw warning on warning/15 tint over raised (informational) | #B45309 | #F4E5DA | 4.08 | - | n/a |
| ring on raised | #0F766E | #FFFFFF | 5.47 | 3 | PASS |
| accent-text as outline/active indicator on raised | #0F766E | #FFFFFF | 5.47 | 3 | PASS |
| border-strong (input boundary) on raised | #68807B | #FFFFFF | 4.23 | 3 | PASS |
| on-accent (white) on accent fill | #FFFFFF | #0F766E | 5.47 | 4.5 | PASS |
| accent-text on accent-soft | #0F766E | #CCFBF1 | 4.86 | 4.5 | PASS |
| text on accent-soft | #10201D | #CCFBF1 | 14.95 | 4.5 | PASS |
| accent-soft fill vs raised (informational) | #CCFBF1 | #FFFFFF | 1.13 | - | n/a |
| border on canvas (decorative; inputs use ring/accent) | #DCE5E3 | #FAFBFA | 1.24 | - | n/a |
| grid on canvas (decorative) | #EBF0EF | #FAFBFA | 1.11 | - | n/a |

### Dark

| Pair | Foreground | Background | Ratio | Required | Result |
|---|---|---|---|---|---|
| text on canvas | #E6EFEC | #0C1413 | 15.93 | 4.5 | PASS |
| text-muted on canvas | #9DB0AB | #0C1413 | 8.21 | 4.5 | PASS |
| accent-text on canvas | #5EEAD4 | #0C1413 | 12.62 | 4.5 | PASS |
| danger on canvas | #F87171 | #0C1413 | 6.75 | 4.5 | PASS |
| warning on canvas | #FBBF24 | #0C1413 | 11.18 | 4.5 | PASS |
| success on canvas | #4ADE80 | #0C1413 | 10.71 | 4.5 | PASS |
| warning-text on canvas | #FBBF24 | #0C1413 | 11.18 | 4.5 | PASS |
| danger on danger/10 tint over canvas | #F87171 | #241D1C | 5.99 | 4.5 | PASS |
| danger on danger/15 tint over canvas | #F87171 | #2F2221 | 5.53 | 4.5 | PASS |
| warning-text on warning/10 tint over canvas | #FBBF24 | #242515 | 9.32 | 4.5 | PASS |
| warning-text on warning/15 tint over canvas | #FBBF24 | #302E16 | 8.23 | 4.5 | PASS |
| raw warning on warning/10 tint over canvas (informational) | #FBBF24 | #242515 | 9.32 | - | n/a |
| raw warning on warning/15 tint over canvas (informational) | #FBBF24 | #302E16 | 8.23 | - | n/a |
| ring on canvas | #5EEAD4 | #0C1413 | 12.62 | 3 | PASS |
| accent-text as outline/active indicator on canvas | #5EEAD4 | #0C1413 | 12.62 | 3 | PASS |
| border-strong (input boundary) on canvas | #6A8480 | #0C1413 | 4.64 | 3 | PASS |
| text on panel | #E6EFEC | #121C1B | 14.84 | 4.5 | PASS |
| text-muted on panel | #9DB0AB | #121C1B | 7.64 | 4.5 | PASS |
| accent-text on panel | #5EEAD4 | #121C1B | 11.75 | 4.5 | PASS |
| danger on panel | #F87171 | #121C1B | 6.29 | 4.5 | PASS |
| warning on panel | #FBBF24 | #121C1B | 10.42 | 4.5 | PASS |
| success on panel | #4ADE80 | #121C1B | 9.98 | 4.5 | PASS |
| warning-text on panel | #FBBF24 | #121C1B | 10.42 | 4.5 | PASS |
| danger on danger/10 tint over panel | #F87171 | #292524 | 5.48 | 4.5 | PASS |
| danger on danger/15 tint over panel | #F87171 | #342928 | 5.08 | 4.5 | PASS |
| warning-text on warning/10 tint over panel | #FBBF24 | #292C1C | 8.55 | 4.5 | PASS |
| warning-text on warning/15 tint over panel | #FBBF24 | #35341C | 7.58 | 4.5 | PASS |
| raw warning on warning/10 tint over panel (informational) | #FBBF24 | #292C1C | 8.55 | - | n/a |
| raw warning on warning/15 tint over panel (informational) | #FBBF24 | #35341C | 7.58 | - | n/a |
| ring on panel | #5EEAD4 | #121C1B | 11.75 | 3 | PASS |
| accent-text as outline/active indicator on panel | #5EEAD4 | #121C1B | 11.75 | 3 | PASS |
| border-strong (input boundary) on panel | #6A8480 | #121C1B | 4.33 | 3 | PASS |
| text on raised | #E6EFEC | #18241F | 13.67 | 4.5 | PASS |
| text-muted on raised | #9DB0AB | #18241F | 7.04 | 4.5 | PASS |
| accent-text on raised | #5EEAD4 | #18241F | 10.83 | 4.5 | PASS |
| danger on raised | #F87171 | #18241F | 5.79 | 4.5 | PASS |
| warning on raised | #FBBF24 | #18241F | 9.60 | 4.5 | PASS |
| success on raised | #4ADE80 | #18241F | 9.19 | 4.5 | PASS |
| warning-text on raised | #FBBF24 | #18241F | 9.60 | 4.5 | PASS |
| danger on danger/10 tint over raised | #F87171 | #2E2C27 | 5.04 | 4.5 | PASS |
| danger on danger/15 tint over raised | #F87171 | #3A302B | 4.64 | 4.5 | PASS |
| warning-text on warning/10 tint over raised | #FBBF24 | #2F3420 | 7.70 | 4.5 | PASS |
| warning-text on warning/15 tint over raised | #FBBF24 | #3A3B20 | 6.89 | 4.5 | PASS |
| raw warning on warning/10 tint over raised (informational) | #FBBF24 | #2F3420 | 7.70 | - | n/a |
| raw warning on warning/15 tint over raised (informational) | #FBBF24 | #3A3B20 | 6.89 | - | n/a |
| ring on raised | #5EEAD4 | #18241F | 10.83 | 3 | PASS |
| accent-text as outline/active indicator on raised | #5EEAD4 | #18241F | 10.83 | 3 | PASS |
| border-strong (input boundary) on raised | #6A8480 | #18241F | 3.99 | 3 | PASS |
| on-accent (white) on accent fill | #FFFFFF | #0F766E | 5.47 | 4.5 | PASS |
| accent-text on accent-soft | #5EEAD4 | #12423D | 7.58 | 4.5 | PASS |
| text on accent-soft | #E6EFEC | #12423D | 9.57 | 4.5 | PASS |
| accent-soft fill vs raised (informational) | #12423D | #18241F | 1.43 | - | n/a |
| border on canvas (decorative; inputs use ring/accent) | #2A3A37 | #0C1413 | 1.56 | - | n/a |
| grid on canvas (decorative) | #17221F | #0C1413 | 1.14 | - | n/a |

### Animation slider (AnimationBar, added after review)

Track and thumb sit on the animation card, which is `raised`. Values computed with the same formula as above.

| Pair | Foreground | Background | Ratio | Required | Result |
|---|---|---|---|---|---|
| slider track `border` (old) on raised, light | #DCE5E3 | #FFFFFF | 1.28 | 3 | FAIL (replaced) |
| slider track `border` (old) on raised, dark | #2A3A37 | #18241F | 1.34 | 3 | FAIL (replaced) |
| slider track `border-strong` on raised, light | #68807B | #FFFFFF | 4.23 | 3 | PASS |
| slider track `border-strong` on raised, dark | #6A8480 | #18241F | 3.99 | 3 | PASS |
| slider thumb `accent` (old) on raised, dark | #0F766E | #18241F | 2.93 | 3 | FAIL (replaced) |
| slider thumb `accent-text` on raised, light | #0F766E | #FFFFFF | 5.47 | 3 | PASS |
| slider thumb `accent-text` on raised, dark | #5EEAD4 | #18241F | 10.83 | 3 | PASS |

Thumb against the track (it sits on it, with a 2px `raised` ring): `accent-text` vs `border-strong` is 1.29 light and 2.72 dark, but the ring separates them and the thumb edge still meets 3:1 against the card. Rule: the slider track is `border-strong` and the thumb fill is `accent-text`, never `accent`. (The 1.28 and 1.34 light/dark rows for `border` on raised were computed here; the table above lists `border` against canvas only.)

Result: 0 failing pairs. Regenerate with `node docs/decisions/2026-10-01-ui-tokens-contrast.mjs` (token values are duplicated at its top; keep in sync with index.css).
