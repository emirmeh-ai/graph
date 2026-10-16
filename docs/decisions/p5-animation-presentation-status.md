# P5 animation and presentation: status

Branch `feature/p5-animation-presentation` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P5). Built from the plan text; GravelGraph's own Scenario mode was not looked at, so "Scenario" here is our reading of it.

## Built

- **15 Scenario narration.** A scene has an optional `caption` (plain text, at most 280 characters, stored as `c` in the scenes JSON, markup characters stripped like names). Edited in the Scenes tab; shown under the controls in Present, in the viewer's control bar (`textContent` only) and read out by the status region. A flow can carry a **token label** (`label=` in the flow attribute, at most 24 characters, no `;` `=` `<` `>`), shown on the dots of a particle flow in place of the link speed; the static speed badge stays when the dots carry a token label. Field "Token label" in the flow row.
- **16 Flow mode switch.** The Animate panel's switch now has Continuous, Causal and Scenario (`anim_mode` document attribute: `causal`, `scenario`, none). Scenario plays like continuous and adds Previous/Next with the scene name and caption, driving a scene player on the live canvas; leaving the mode shows everything again.
- **17 Density and Pulse.** Density Fewer, Normal, More stretches the gap between dots by 2x or shrinks it to 0.55x (`anim_density` document attribute, so the viewer and exported video follow it; the global 3000-dot cap still applies). New flow style **Pulse**: the whole connector swells and fades, period 2 s at 80 px/s and faster for faster flows, a pure function of the clock. Exported frames read the pulse opacity (`stroke-opacity`) and paint it.
- **18 Laser pointer.** In Present, `L` or the Laser button toggles a red dot with a short fading tail that follows the pointer (system cursor hidden over the surface; clicks still step on).
- **19 Keep animations on.** View menu, per-user preference (`ui/motionPref.ts`): ignores the system "reduced motion" setting for the editor's autoplay and for Present. Off by default (the old behaviour: start paused, scenes still).

## Verified

- `tsc` clean; full suite 1772 tests pass. New `p5-animation.test.ts` (15): label and pulse round trip and hostile label text, caption storage and caps, mode and density parsing, density changes the dot count, pulse opacity follows the clock and is hidden before its start, frames read the pulse opacity, token label as text only, scenario plays like continuous, keep-motion preference, Present caption and laser (L, button, cursor class).
- Real Chrome (headless, `vite preview`, Playwright, `reducedMotion: reduce`): the animation started paused; View > Keep animations on made the dots move; the Animate panel shows Continuous, Causal, Scenario and Fewer, Normal, More; dot counts on the template 13 normal, 6 fewer, 23 more; two scenes with captions: Scenario mode showed the first caption, Next showed the second; a token label "GET /api" appeared on the dots; switching a flow to Pulse made the connector opacity vary over time; Present showed the caption, `L` showed the laser and a second `L` removed it; no console errors.

## Not checked

- Their Scenario mode and token labels (the plan says to check the live site first); the viewer's own reduced-motion handling (the embed viewer still follows the system setting; there is no "keep animations" attribute for it); Firefox and Safari; touch (the laser follows pointer events, so a finger works while pressed); pulse and density in an exported WebM or GIF were not looked at by eye (frame reading is unit tested only); a screen reader pass over the Scenario stepper.

## Review round (2026-10-16)

`ecc:typescript-reviewer`: no injection or security problem. Fixed: the Scenario stepper kept a stale scene list after a caption edit, undo or another file (now re-keyed on the stored scenes; checked in Chrome: editing a caption while stepping refreshes it); entering Scenario or stepping started the clock despite reduced motion (now uses the same rule as Present); unmounting the Animate bar left a dead frame hook on the overlay (the stepper now restores the hook only if it is still its own); "Keep animations on" no longer plays or pauses unless the system asks for reduced motion; the token label field now refreshes after undo.

Left alone: closing the Animate card while in Scenario mode clears the scene filter (everything shows) though the mode stays set.
