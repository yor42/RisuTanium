# Stage handoff #2513 (Run now leave question, pencil overlap)

Branch `claude/runnowfix` off origin/main `1ff37453f`. Refs #2346, #2150.

## Result

Neither report is an application defect on the evidence available; the code change is test-only.

### D3, "no leave question" (not reproduced; sweep misread)
- Source trace: `runNowAction` passes `leaveConfirm` to `openUtilityConversation`, whose `needsDiscardAsk()` is `runId !== null || (unsaved && turns > 0)`. `runId` is set before the model request, so a live reply in the open conversation asks.
- Executed: new real-engine test `src/lib/Utility/tests/runNowLeave.svelte.test.ts` (real engine, run registry, store and `runNowAction` defaults; request held). With a reply live in X, Run now on Y asks the leave question, No keeps X live and sends nothing (one request total); after X ended, no question and Y opens and sends. A scratch mutant (`runId !== null` -> `false`) fails the first test; reverted, tree clean of it. Both tests are guards (pass on the unmodified base), not reproducers.
- Why the sweep saw none: the mock logs a request when its reply finishes (`mock-https.mjs` calls `log` after the 8 s delay and the stream), so log time = arrival + 8 s. Attempt 2: X sent 12:22:04, logged 12:22:12 (X's reply ended about 12:22:12, not 12:22:20); YES at 12:22:14.9; Y logged 12:22:23 = arrived about 12:22:15, immediately after YES. So YES came about 3 s after X ended: no live reply, no question is correct. The findings' "X still in flight until about 12:22:20" and "Y sent after X ended" came from the log time, and "11 s after X" is log-to-log. Attempt 1 is marginal by the runner's own note.
- Not closed on the device: a rerun with YES tapped while X is still streaming (mock delay long enough, or X sent right before the tap, confirm answered within the delay) is OWED. It also proves the screen path (Settings in front, native foreground send) that the unit test does not.

### Pencil over YES at 360 dp (not an app element)
- Screenshots `a2-41.png` (no dialog) and `a2-45.png`: the translucent pen circle sits at the right screen edge at the same spot with and without the dialog, half off screen, drawn over the dialog, the scrollbar and the app's close button area. No app file draws a fixed pencil there (greps of `src/lib` and `src/App.svelte` for fixed bottom-right pen buttons found none in Settings or Utility). It matches the Samsung Note S Pen floating shortcut (Air command), a system overlay above every app window; an app cannot change its z-order. READ from screenshots plus source search, not device-verified (a rerun with the overlay disabled in system settings would confirm).
- No app change made; the dialog's buttons are fully on screen and tappable (YES was tapped).

## Leftovers
1. Device D3 rerun with a real overlap, as above (OWED).
2. Optional hardening, not done: `needsDiscardAsk()` ignores `utilityConversation.preparing`, so a Run now tapped during X's short prepare window (before `runId` is set) opens Y without the question and X's send then ends `stale`. The window is milliseconds in practice (not the sweep's 5.7 s). Not changed: a lifecycle-contract edit without a reproducing case; filing is a maintainer call.

## Changed files
- `src/lib/Utility/tests/runNowLeave.svelte.test.ts` (new), `Agents/mc/runnowfix.md`, this file.
