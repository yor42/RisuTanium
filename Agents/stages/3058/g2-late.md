[REJECT]

# Gate 2, #3058 L49 (round 1)

Read: commit 2d936fb5bfe307922e58c64348099f53ec01e0d3 (diff `007500a2c..2d936fb5b`), plus `pending-scheduledRun.patch` as part of the change.

During the review the branch moved to 3813cf898 (a merge of main). It differs from 2d936fb5b in one test file, `src/ts/process/tests/sendChatPromptReads.svelte.test.ts`, so the review still applies; the last test runs were made with that file in the tree.

## Summary

One blocking finding (F1), with a small fix that I tried in memory. A one-time run that is already done starts again after the time zone moves west, once the late start is long or "always". The storage, claim, Android and settings parts hold up.

Path keys: S = `src/ts/process/utility/schedules`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Findings

### F1 SUBSTANTIVE, defect, fix-in-this-PR, plan-level: yes (PLAN-late.md "Which missed run")

**A finished one-time run is repeated after a time-zone change.**

- Contract: requirement 3 (no run starts twice) and MC-17480 ("Each schedule catches up once, with its latest missed run"). This run was not missed.
- Cause: "already dealt with" is judged by instant only. `dueSlot` (S/scheduleDue.ts:285) and the preparer (S/schedulePrepare.ts:553, 559-560) compare with `last.slotAt`. In a zone further west the same local date and time is a later instant, so the old slot counts as due. The 15 minutes used to turn it into "missed". With a long limit nothing stops it.
- Steps:
  1. Set the late start to 0, or to any time longer than the age of the slot.
  2. Have a one-time run that finished. It stays in the list and stays confirmed until the user deletes it; I found no code that removes it.
  3. The zone moves west: a flight, or even one hour (Seoul to Shanghai). On a server, the `TZ` of the container is corrected from UTC to an American zone.
  4. Open the app, or let the server runner pass.
- Likelihood: occasional. Loss: every finished one-time schedule in the list sends its request again, whatever its age. That means repeated cost and duplicate messages, and repeated tool actions for schedules with tools.
- Executed: `probe/zone.test.ts` uses the repository's harness with the pending patch applied in memory. A one-time run is done in Asia/Seoul; 20 days later the zone becomes Europe/Berlin.
  - `lateMinutes` 15: 1 request (passes).
  - `lateMinutes` 0: 2 requests (fails), and the ledger is overwritten with a second `done`.
- Executed: `probe/due.mjs` shows the same for Shanghai. It also shows that the condition by which the Android preparer lists the old slot becomes true. That Android would then run it is reasoned, not executed: the claim rows are compared by instant too (K/SchedClaims.kt:363-368).
- Relation to MC-13604: it rules that after a zone change a schedule "runs again when its local time comes round". That on-time run is not questioned here and the fix keeps it. The ruling was made when a late start ended after 15 minutes, and it does not speak about catching up weeks later. If the session reads it as covering this case, that is a question for the maintainer, not a silent acceptance.
- Smallest fix: when the last recorded entry has the same slot key as the due slot, use the stricter of the set time and the starting 15 minutes.
  - `handleDue`: `late = entry.slot === due.slot ? stricterCap(caps.lateMinutes, CAP_RANGES.lateMinutes.fallback) : caps.lateMinutes`, in both places of the pending patch.
  - `prepareInner`: the same value in the `missed` line, with `ledger.slot === latest.key`.
  - No Kotlin change is needed for this path: Android runs only slots the entry lists.
- Tried: with the `handleDue` half applied in memory, the probe passes (2/2) and the pending `scheduledRunLate.test.ts` still passes (7/7). The preparer half was not tried.
- Closes when: a runner test like the probe, and a preparer test with a ledger entry of the same slot key at an earlier instant, both pass, and both fail without the fix.

### F2 EDITORIAL, fix-in-this-PR

The header of S/schedulePrepare.ts (line 53) still says the slot window starts at "the grace, so a slot still inside its grace is kept". The code now lists the latest past slot when it is in time, then the coming ones.

## The six requirements

**1. Releases 0.1.4 to 0.1.6: holds (by their code, not run).** At all three commits `capsOf` loops over five fixed names. `saveRunCapsInner` copies the stored `caps` and sets only those names. `resetRunCapsInner` deletes only those names. `SchedDue.kt` merges the caps by name (line 215 there). So the value is ignored and kept, also on Android.

**2. Same choice, one catch-up: holds, except F1 and the first PR-body line.**
- Page and server: `dueSlot` takes the latest slot at or before now (S/scheduleDue.ts:275).
- Android: `latestDue` is chosen before every other test (K/SchedRearm.kt:44-51), so a looked-at or deferred latest slot is not replaced by an earlier one. The entry lists only the latest past slot (S/schedulePrepare.ts:558-562).

**3. No run starts twice: fails by F1; otherwise holds.**
- Both claims read the setting in the same locked step as the ledger (S/scheduleClaimPort.ts:370-372; K/SchedClaims.kt:363-369). "Resolved" is tested before "late", so a changed setting cannot reopen a slot.
- Raised limit: a slot already recorded as missed stays missed (test in the pending file, run). Raised or lowered while a run waits: follows the new value (run).
- Clock set back: `clock-changed`, nothing starts. Clock set forward: the newest row survives pruning.
- Restore: the arms are cleared, and a new confirmation sets the arm to now (S/runCommands.ts:520), so older slots are below the floor.
- Rows that 0.1.4 to 0.1.6 already pruned: with the switch on, the next page pass writes the old slot again as `missed` under the 15 minutes, before the user can raise them. The one gap is in the PR-body lines.

**4. Only the user changes it: holds.** The only callers of `saveRunCaps` and `resetRunCaps` are in ScheduledRunLimits.svelte (lines 120, 124). The value lives in `consent/schedule-state.json` or `save/__schedule-state.json`, not in the database, a card, a preset or a backup.

**5. Existing installations keep 15 minutes: holds.** The fallback is 15 on both sides (S/scheduleLedger.ts `CAP_RANGES`; K/SchedDue.kt:70), and nothing writes the value until Save. Saving any other limit then stores 15 explicitly, as for the other limits.

**6. Texts: holds.** No "15 minutes" is left in any of the 8 language files. `capMinutesOff` and `nodeRunnerOffline` take the set time and have a form without a time for 0. No `remind*` source file is in the diff.

## Android on its own merits

- `pruneRows` (K/SchedClaims.kt:794-815): the newest row of each id stays, all others prune as before. Correct.
- Backstop (K/SchedRearm.kt:65-69): used only when something is due now. It stays at 1 minute while any due slot is at most 15 minutes old, else 15 minutes or the next coming slot. Correct.
- Overflow (K/SchedDue.kt:55-56): the minutes are cut before the multiplication, and the sum stays far below the Long limit. Correct.
- By reading, the new Kotlin tests would fail if the pruning, the choice of slot, the backstop, the edge or the overflow guard broke.

## Copy (en.ts, by the ui-copy questions)

The new strings are clear, use straight quotes and have proper plurals. The cost warning in `capLateNote` is asked for by MC-17480. The hint reads correctly in place: range, then the converted time, then the note. I compared the parameters of the translations, not their quality.

## For the PR body

- A phone that was off for more than about 31 days can catch up twice: Android starts the last slot in its prepared list, then the page starts the real latest one.
- A one-time run done on Android can repeat if scheduled runs were switched off, an older version dropped its record after 8 days, and after the update a long late start is set before switching them on again.
- On Android, a schedule the phone cannot prepare (for example an `http` connection or a plugin model) is no longer marked as missed when the late start is "always". The notice about the connection still appears.
- Android keeps one small record per schedule id for good, deleted schedules included.

## Non-blocking improvement

The first pending test ("a page opened after three days") opens the page 5 minutes after that day's slot, so it also passes without the patch. Opening it some hours later would make it test the setting. The one-time test in the same file does fail without the patch.

## Evidence

- Run by me, exit 0: `schedulePrepare`, `scheduleReconcile`, `scheduleClaimPort`, `runCommands` and `ScheduledRunLimits.svelte` tests, 5 files, 314 passed. This is the commit without the pending patch.
- Run by me: `scheduledRunLate.test.ts` with the patch applied in memory, 7 passed; without it, 3 failed and 4 passed.
- CI run 52281857450 (6d1def7c5) when I looked: all jobs passed except shard 4, still running again.

## Not checked

- No Kotlin test was run by me; I rely on the CI job for 6d1def7c5. The commit after it changes only a test.
- No device, no real server runner, no Gradle, no build, no full test run, and no `pnpm check` (the brief forbids pnpm; CI ran the type check without the pending patch).
- The older releases were read, not run.

## Artifacts

All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedlate/gate2/probe/`: `vitest.config.ts` (applies the patch in memory; `NOPATCH=1` leaves it out, `FIX=1` adds the proposed fix), `zone.test.ts`, `due.mjs` and the `.log` files. Nothing in the worktree was changed.

---

[APPROVE]

# Gate 2, #3058 L49 (round 2, delta)

Read: commit 643126fd7fa98a898ce9f0ff9979ac3af6d4b9d2, as a delta from 2d936fb5b, with `git diff fbb14cafb 643126fd7` for the runner, the ledger, the preparer and their tests. `src-tauri`, `src/lang` and `src/lib/Setting` did not change since round 1, so round 1 stands for them.

## Summary

F1 and F2 are closed. The runner edit matches what I reviewed and fits #3124. I found no new way to lose or repeat a run that normal or occasional use reaches. No open findings.

## 1. F1 and F2

**F1: closed.** `lateMinutesFor` (scheduleLedger.ts) gives the stricter of the set time and 15 minutes when the due slot has the same key as the last recorded one.
- Page: used in `handleDue` for both the plugin wait and the lateness check. Zone test at 0, 15 and 86400 minutes: one request.
- Server: the same `handleDue`. My own probe on the Node rig (late start 0, Seoul to Berlin): 20 days later still 1 run.
- Android: the preparer uses the same rule, so the old slot is not listed once it is more than 15 minutes past. Android runs only listed slots.
- MC-13604 is kept: in the probe the slot still runs when its local time comes round on time in the new zone.

**F2: closed.** The header of schedulePrepare.ts describes the slots as the code now lists them.

**The tests fail without the fix.** Mutants applied in memory, on the merged code:

| Mutant | Caught by the repository's tests |
|---|---|
| `lateMinutesFor` always returns the set time | 3 fail (preparer zone test, page zone test at 0 and 86400) |
| preparer ignores the rule | 1 fails (preparer zone test) |
| runner ignores the rule | 2 fail (page zone test at 0 and 86400) |
| the plugin wait keeps a fixed 15 minutes | 1 fails (nodeRunnerRun, longer late start) |

My server probe also failed under the first and third mutant.

## 2. The runner edit with #3124

The edit is the reviewed patch with `lateMinutes` from `lateMinutesFor` in both places. The order is now: fixed skips, plugin wait, lateness, busy waits, then on the server the outbox, the waiting replies and the length, then the claim.
- Late: decided before any summary is planned, so a run that is too late costs nothing. The claim checks the set time again after the longer server steps and records `missed`.
- Too long: judged only for a run that is still in time, then `prompt-too-long` or a summary, as #3124 has it.
- Waiting replies without an answer: the slot is left. With no limit it stays left until the server answers, then runs once (probe: five hours without an answer, then one run).

## 3. New ways to lose or repeat a run

None that blocks. The rule only applies when the same local date and time was already recorded for that schedule. An edit does not lose a run by it: a new confirmation already excludes earlier slots.

For the PR body, one more line:
- After a move west, a phone that was prepared in the new zone before the slot's new time, and was then switched off, can still start that already finished run late. It needs the zone move, the app opened in between and the phone off at that moment.

## Evidence

- Run by me on 643126fd7: nodeRunnerRun, scheduledRunLate, schedulePrepare, scheduleLedger and nodeRunSummary, 5 files, 236 passed. That count includes my 3 server probes, added in memory.
- Four mutant runs over three of these files, results above.
- CI on 643126fd7 was still running when I wrote this; merging still needs it green.

## Not checked

- Kotlin, a device, a real server, a build and the type check: not run by me. The Note 9 check runs in parallel and I have not seen its result.
- The Android line for the PR body is reasoned from the code, not executed.
- #3124 was read only where it touches `handleDue` and the length check.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedlate/gate2/probe2/`: `vitest.config.ts` (probes and mutants, in memory) and the logs. Nothing in the worktree was changed.
