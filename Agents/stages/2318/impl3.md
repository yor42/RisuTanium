STATUS: DONE (step 3)

## Summary
CheckInput `disabled`, WeekStrip, ScheduleRunCard and their tests are written. No amendment needed.

## Files
- src/lib/UI/GUI/CheckInput.svelte: optional `disabled` (CRLF kept, 64 -> 68 CR/LF); forwarded to the input, `cursor-not-allowed opacity-60` replaces `cursor-pointer`.
- src/lib/UI/GUI/CheckInput.disabled.svelte.test.ts: T-R2 (new).
- src/lib/Utility/WeekStrip.svelte: read-only (aria-hidden, filled `bg-selected text-textcolor`, others `border-darkborderc text-textcolor2`) and picker (aria-pressed buttons, min-h-11 min-w-11, long weekday aria-label, narrow initial via runCopy.weekdayLabel; Sunday 0).
- src/lib/Utility/ScheduleRunCard.svelte: S4 card; "Runs with" and limits lines from prepareRun(conversationId) in create, edit and Turn on again; busy guard on Save; radio group; role=alert error.
- src/lib/Utility/ScheduleRunCard.svelte.test.ts: T-W1 and T-W1b (37 tests).

## T-R2 red before green
On unmodified CheckInput: `AssertionError: expected false to be true` at `input.disabled` (1 failed, compatibility guard passed). Raw: Temp\schedui\step3\r2-red.txt.

## Mutants (temporary edits, reverted)
- M24 (removed `{disabled}` from the input): T-R2 reproducer failed.
- M29 (removed `if (busy) return` in save): "two Save clicks ... make one call" failed.
Both reverted; CheckInput diff re-checked (CRLF 68/68); suite re-run green.

## Verification
- `node node_modules/vitest/vitest.mjs run src/lib/UI/GUI src/lib/Utility/ScheduleRunCard.svelte.test.ts`: 30 files, 377 tests passed.
- `pnpm check` (heap 8192): first run 1 error in my card (PrepareRunResult narrowing), fixed; second run 0 errors, 9 warnings all pre-existing files.

## Omissions and notes
- Line endings: Write cannot emit CR, so the four new files are LF; CheckInput.svelte stays CRLF. ReminderEditor neighbours are CRLF; normalize if the maintainer's .gitattributes demands.
- T-G1 rows for WeekStrip/ScheduleRunCard in runDormancy.test.ts are outside this step's allowed files; neither file imports `scheduledRun`/`scheduledRunBoot` (they import runCommands, runCopy, scheduleList only). Needs adding by whoever owns runDormancy.test.ts.
- No separate WeekStrip read-only test (no allowed file for it); the read-only mode is exercised only by step 4 rows. Say if wanted.
- Preview failure (prepareRun refused) shows its message in the alert line and hides the Runs-with line; Save stays enabled and the command refuses on its own.
- Assumed 90 % of 4000 code points as the counter threshold.
- Nothing staged or committed.
