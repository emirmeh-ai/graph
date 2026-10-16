# P8 robustness messages: status

Branch `feature/p8-robustness` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P8). Checked each item against the code first.

## What was already there

Autosave failure and "skipped, cannot be read back" notices; a recovery list of 3 copies used by share links and recovered copies; a Discard-unsaved-changes confirm on New, Open, Import; a 50 MB cap on imports only (opening a `.drawio` had none).

## Built

- **Autosave paused because another tab changed the diagram.** The autosave record carries the writing tab's id, and a small second key (`current-stamp`, written in the same transaction) lets a tab check who wrote last without reading the whole diagram. Before each write a tab compares: if another tab saved after the newest copy this tab wrote or restored, this tab pauses instead of overwriting. Pausing puts this tab's copy in the recovery list, shows a persistent notice, turns the status pill to "Autosave paused" and adds **File > Resume autosave here** (which takes over: this tab writes again, and the other tab then pauses in its turn). Reloading a tab restores the saved copy first, so a reload never pauses.
- **Storage full.** A write that fails with the browser's quota error shows a specific notice once per run of failures ("this browser's storage for the site is full ... use File > Save ... free up space"). Separately, after a successful save (and at most once a minute) the controller asks the browser how full the site's storage is and warns at 90 percent.
- **Replace safety.** Import, Open and New (and New from template) now put unsaved work into the recovery list before they replace it; if the copy cannot be kept, an import or open replaces nothing. The confirm text says so ("Replace the open diagram? Its unsaved changes are kept under File > Recover earlier copy."). For the two synchronous actions (New, template) the copy is taken first but a failure to store it can only be reported afterwards.
- **Crash boundary.** `ui/CrashBoundary.tsx` wraps the app: if the editor throws while drawing, the page shows "Something went wrong" with the error text, and buttons Reload, Download autosaved copy (the diagram as a `.drawio` file) and Copy error details. It says nothing was sent anywhere.
- **25 MB file limit with clear errors.** The limit is now 25 MB for opening and importing (was 50 MB, import only). The size is checked before the file is read, on both the file picker and the input paths, and the message gives the real size: "the file is 26.4 MB, and 25 MB is the most Graph opens".

## Verified

`tsc` clean; full suite 1822 tests pass. New `p8-robustness.test.ts` (17): pause, keep own copy, resume, reload not paused, cheap stamp path; quota message once, name detection, near-full warning, failed estimate; recovery copies for import, open, new; unreadable file keeps nothing; failed copy blocks the import; the size limit on both pickers and in the controller; the crash screen (error text, children pass through, Reload, Download, no autosave, read failure). Real Chrome (headless, real IndexedDB, three tabs): two tabs open together, the first edits and saves, the second edits and shows "Autosave paused" with the notice, File > Resume autosave here is offered and works, a third tab restores the resumed copy; no console errors.

## Not checked

- The crash screen in a real browser (a render error was only simulated in jsdom); the storage-full path in a real browser (the quota error and the estimate are simulated); Firefox and Safari; two windows racing within the same millisecond (the stamp check is read then write, not one transaction, so a very tight race can still overwrite).
- Errors outside rendering (a rejected promise in an event handler) do not reach the crash screen; they remain notices or console errors.

## Review round (2026-10-16)

`ecc:silent-failure-hunter` found no case of one tab overwriting another's work; the real defects, all fixed: a restored tab that had only re-routed edges paused itself and pushed a stale copy into the recovery list (now it stays quiet unless the user edited or replaced the diagram); the pause notice claimed a copy was kept even when keeping it failed, and did not say later changes are unprotected (now it says which); the pause never ended (a paused tab now re-checks when it comes back into view and resumes if the other tab's copy is gone or no newer); resume had no error handling; autosave notices never cleared after a later successful save (now they do, only the ones autosave put up); the near-full warning could nag every minute (now once per session); a stamp left without its record by an older build made a tab pause wrongly (the stamp is ignored unless the record exists, and both keys are deleted in one transaction); the crash screen could loop on a bad autosave (new button "Reload with an empty diagram" sets the autosaved copy aside in the recovery list first, and clears nothing if it cannot).

Known and left: New and New from template take their recovery copy without waiting, so a failure to store it is reported after the diagram is already replaced; a very tight race between two tabs (read then write, not one transaction) can still overwrite; the 25 MB limit stops File > Open on a larger file that Save could still write; a paused tab does not resume by itself when the other tab is merely closed (its copy is still the newer one), only when the user resumes or the copy is gone.
