STATUS: REMEDIATED (all F1-F7 fixed, no rebuttals)

# B-1b (#2302) remediation of Gate 2 round 1

Nothing committed. Worktree C:\Projects\RisuAI\.claude\worktrees\b1b. All edited and new src files keep or got CRLF (lf-only count 0). Commands use `node node_modules/...` (no pnpm, as before).

## Finding table

Red = the new row failed on the pre-fix code (executed before the fix). Mutant = the fix reverted by script (scratch text, exact restore); results in %TEMP%\risu-b715\b1b\mutant-results3.txt (script mutants2.ps1).

| Finding | Fix (scheduledRun.ts unless noted) | Test (schedules/tests/scheduledRunRemediation.test.ts) | Red / green | Mutants |
|---|---|---|---|---|
| F1 token double count | second check after a successful `noteAttempt` sets `tokens = 0` (the note carried them) | "a Stop while noteAttempt is in flight leaves the first attempt in the day once" | red: day 200 expected 100; green after fix | F1 revert KILLED |
| F2 wrong reason | both checks split: `interruptedCause()` keeps `aborted`; `!schedLast()` returns `failed: conversation changed` (tokens per F1) | rows: sched dropped during noteAttempt, during the retry delay, other writer appends during the request (N31 row, nothing stored) | red: delay row (reason stopped), noteAttempt row (200 tokens); post-request row passes before and after (guard, killed only by mutant) | F2a, F2b, N31 KILLED |
| F3 re-check before claim (O4) | new `itemNow`; in `handleDue` right before `port.claim` (no await between) the item is re-read; missing, paused, input null or changed: no claim, `again = true`; the stretch uses `itemNow` too | rows: r2 paused (setSchedulePaused) while r1 runs: claimed only r1, `day.runs` 1, r2 skipped paused in the same trigger; r2 edited (updateSchedule): not claimed | red: claimed `["r1","r2"]`; green after | F3a, F3b, F3c, F3d KILLED (F3c and F3d needed the extra edited row and the ledger assertion) |
| F4 stall | `trigger` loop: a pass that did not schedule a timer (`passTimed` false) and a visible page get `scheduleTimer(null)`; `scheduleTimer` sets the flag | "an unreadable state file leaves a pass timer behind" | red: no timers; green after | F4 KILLED |
| F5 keep-alive before commit | none (code correct) | "the in-flight token is held while the commit is awaited and gone after it" | passes before and after (guard) | S3 KILLED |
| F6 N45 | none (code correct) | "tokens after a noteAttempt that met the seal, seal lifted before the settle: settle adds none" (probe P3 as a row) | passes before and after (guard) | N45 KILLED (my earlier "equivalent" claim withdrawn) |
| F7 N33, N48, S10 | none (code correct) | clock-changed once per page life with no write; unarmed item created after today's slot writes nothing; refused settle delivers no report | pass before and after (guards) | N33, N33b, N48, S10 KILLED |
| E1 (S1, S2) | none | seal held without abort; abort without seal (the seal is released inside the settle wrapper so the settle step runs unsealed) | guards | S1, S2 KILLED |
| E2 stale comment | utilityConversation.svelte.ts needs-you key comment reworded | - | - | - |
| E3 real producers | scheduledRun.test.ts T12 rows now use `updateSchedule` and `setSchedulePaused` (helper `viewOfItem`) | existing rows | green | - |
| E4 leftover L5 | scheduledRunBoot.ts: `startScheduledRunsIfOn` on an already started runner now `trigger()`s it; doc comment updated | scheduledRunBoot.test.ts asserts two later triggers | red by mutant | E4 KILLED |
| E5 evidence limit | none | - | - | Left: the tool-free path is shown at mock level plus source reading (`newToolFreeLoop`, `beginToolRound`); state it in the PR as reasoning, not provider-path execution |

Disagreements: none. Editorials left: E5 (PR wording only).

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap`: 153 files, 3000 tests passed.
- `svelte-check --tsconfig ./tsconfig.json` (NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 9 warnings.
- Earlier mutant run (mutants.ps1) was not repeated after the retry-loop edit; its N39e row targets text that changed (the split checks). The replacement coverage is F2a/F2b and the delay row in the remediation file.

## Files changed in this round
scheduledRun.ts, scheduledRunBoot.ts, utilityConversation.svelte.ts (comment), tests: new scheduledRunRemediation.test.ts, edited scheduledRun.test.ts, scheduledRunBoot.test.ts.
