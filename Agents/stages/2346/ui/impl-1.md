STATUS: IMPLEMENTED (translator owes 7 locales; Gate 2 pending)

# #2346 UI stage: impl-1

## Summary
Run now seam, section edits and 9 en.ts keys implemented per PLAN r2. 83 tests in the two new/edited test files pass; svelte-check 0 errors; all 21 mutants killed; every scratch edit restored (hash-checked). Only localeParity fails, as expected until the translator adds the 7 locales.

## Files changed (all CRLF, CR count equals LF count)
- NEW src/ts/process/utility/schedules/runNowAction.ts (chooser, confirm, send closure, outcome map, lastRunLine, default lazy deps)
- NEW src/ts/process/utility/schedules/tests/runNowAction.test.ts (S1-S8 as grouped tests)
- src/lib/Setting/Pages/ScheduledRunsSection.svelte (Run now button in a `scheduled-run-now` span wrapper, onRunNow, runNowId/actionNote state, note slot, lastRunLine, in-flight disabling of the row's own actions)
- src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts (mocks for runNow and runNowAction; new `Run now` describe with R1-R5 and G1-G5)
- src/lang/en.ts (9 keys, English only)
- Untouched as instructed: runCopy.ts, runNotices.ts, runCommands.ts, scheduleRunNow.ts (their uncommitted orchestrator edits are intact), ledger, ports, Kotlin, other locales.
- Worktree had no node_modules; I created a junction `node_modules` to C:\Projects\RisuAI\node_modules (git-ignored, not in status) to run tests. Remove the junction only, never recursively.

## New en.ts keys (scheduledRuns)
- runNow: 'Run now'
- runNowConfirm: (conversation, preset) => `Send this run's message to "${conversation}" now with ${preset}? It's sent like a message you type, with the usual tools.`
- runNowNoPreset: "This run's preset no longer exists. Choose a preset in Utility, then try again."
- runNowFailed: "Couldn't run this now. Try again later."
- runNowBusy: 'A reply is in progress. Try again when it has finished.'
- runNowNotSaved: "The message was sent, but the conversation couldn't be saved. Tapping Run now again sends it a second time."
- runNowSentNotMarked: "The message was sent, but the run couldn't be marked done. Tapping Run now again sends it a second time."
- runNowSentSettled: 'The message was sent. This run already has a newer result.'
- lastDoneByYou: (when) => `Last: done by you ${when}`
Coordinator copy constraint checked: no string presents Run now as required or as something the person must do. "Tapping Run now again..." only states a consequence. No softening needed.

## Evidence
- Red (red.txt, unchanged code; tests written first): section file 6 failed / 47 passed (R1, R2, R3, R4, R5, G2 second half; failures are assertion failures: wrapper null, `not.toBe(lastDone)` equality on R4); runNowAction.test.ts fails to import (module absent; the plan marks S tests as guards with no pre-fix run, so mutants carry their evidence). G1, G3, G4, G5 and G2's first half pass on base, as designed.
- Green (green.txt): 2 files, 83 tests passed.
- Related run (related.txt): src/ts/process/utility/schedules (all) + section test + localeParity: 75 files passed, only localeParity failed (7 tests, one per locale). Expected. Missing keys in each locale: scheduledRuns.lastDoneByYou, runNow, runNowConfirm, runNowNoPreset, runNowFailed, runNowBusy, runNowNotSaved, runNowSentNotMarked, runNowSentSettled.
- svelte-check (check.txt, 8 GB heap, --threshold error): 12086 files, 0 errors, 9 warnings (same 9 as the first run, before any fix; not in files I touched).
  The first run had 4 errors in my seam (boolean discriminant not narrowed by truthiness in this tsconfig); fixed with `=== true` / `=== false`.

## Mutants (mutants.txt; one rule each, scratch edit then restore; originals hash-compared equal after)
All killed: M1, M2, M3, M4, M5, M6, M7, M8, M9, M10, M11a, M11b, M11c, M12, M13, M14, M15, M16, M17, M18, M19. Survived: none.
Killers match the plan (M12 G2, M13 G3, M14 section tests incl. G1-style rows, M15 R4 and lastRunLine, M16 R2, M17/M18 R5, others in the seam test).

## Deviations from the plan
1. The three read deps `presets()`, `currentPresetId()`, `assistantPresetId()` are typed `T | Promise<T>` and the defaults are async, because they must `await import(...)` the engine/store lazily. The action awaits them. Behavior as planned.
2. The untitled-preset name is applied inside `chooseRunNowPreset` (name || language.utility.editor.untitled), so the chooser test pins it. Key path confirmed: `language.utility.editor.untitled`.
3. The seam test replaces `../runCommands` with `vi.mock` returning `{ runNow: vi.fn() }`: loading the real module pulled the store/parser graph, which threw an uncaught `$effect` error in vitest. Every test passes its own fake `runNow`. The section test mock is as planned.
4. R2 compares `mock.calls[0][0].fields` with `toEqual` (the listing is a `$state` proxy, so `toBe` on the entry fails).
5. The section's in-flight disable uses `runNowId === entry.fields?.id` on Edit, Turn on again, Pause and Delete as planned.
6. `assistantPresetId` default returns null for a bound but unusable assistant (read not ok) per plan text; engine then refuses at send.

## Not done / owed
- 7 non-English locales (translator). Device rows D1-D6, Gate 2, Opus copy look on the two partial-completion strings (recommended in plan).
- No git writes done. The hybridEntry/UtilityScreen mounting question (D6) is unverified.
