STATUS: DONE (stages 8 and 9, plus the runContinuation.ts type fix). Type check not run (CI only).

# #2602 stages 8 and 9

Worktree C:/Projects/RisuTanium/.claude/worktrees/pauseb3, on a7e3a5ae7, uncommitted. The tree was clean at start (no pre-existing edits). No git writes. CRLF kept, new files CRLF. No existing test file or assertion was edited.

## Decide or know first

1. **`s8.patch`** (C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb3/s8.patch) holds stage 8 only (`scheduledRun.ts`). The working tree now holds stages 8 and 9 together. `git apply --cached s8.patch` stages stage 8 alone (checked with `--check`).
2. **The rig's untested format is Vertex, not Mistral.** A utility chat cannot use a Mistral preset (`utilityRefusal`), so with it every existing row was `skipped: preset` (84 failures). `UNTESTED_MODEL = 'gemini-3.5-flash-vertex'`; `TESTED_MODEL = 'gpt4o'` (`goesOn: true`), which is also the fixtures' preset.
3. **runContinuation.ts type fix** (your CI message): `readRow` builds `count`, `to`, `args`, `made`, `byAnswer` from positive checks; no cast, no behavior change. I used the same positive form in my `usageOf`. `runContinuation.test.ts` not touched. Commit it with or before stage 9; it is not in `s8.patch`.
4. Until stage 11, a continuation under "Always" can make a new self-named file without asking (no ceiling yet; checklist item 3).

## Stage 8: `produce` takes a `RunPart`

File: `scheduledRun.ts`. `RunPart` = `userText`, `note`, `deliver`, `approver` (factory), `seed` (rounds, covers, earlier rows), `usage` (earlier parts). `ticket` left `produce`'s parameters. `deliverNode`, `reportWithoutReply`, `handleDue` and the settle are unchanged.
The tools and external totals of earlier parts are not in `RunPart`: `produce` does not read them; `continueRun` reads them from the entry.

T34: 22 files (all scheduledRun*, nodeRunner*, nativeRun*, unattended*, pauseAnswer, scheduleModuleGraph), before any rig or test change: exit 0, 497 passed.

## Stage 9: go on after Allow

Files: `scheduledRun.ts`; `tests/nodeRunnerPauseRig.ts`; new `tests/nodeRunnerContinue.test.ts`, `tests/nodeRunnerContinueLimits.test.ts`. `unattendedRun.ts`, `pausedCall.ts`: not edited.

- The first part stores `run` (asked 1, rounds, covers, grouped rows) when the server reports `scheduleContinue`, whatever the format.
- `stepWaiting` makes one `RunContext`; the hold's abort writes that object. `ResumeContext` is gone.
- `runResume` goes on when: outcome `ran`, `goesOn`, readable `run`, the resume loop recorded the change, tested format. Otherwise today's path.
- `continueRun`: checks (switch, Stop or minutes, conversation full, `chargeDay(0)`), then `continue` (three tries), then `produce` with a new loop, no approver, `earlier` = stored rows plus the asked change (`byAnswer`). It lands the reply or `noReply`, then charges the day with `last` except after a restore.
- `pendingFinishes` keeps `body64`. A 400 or 413 for a record with a body counts as refused; the change then lands as `not-delivered`. Any other refusal keeps the record for later passes, and the part counts as done.

Choices the plan did not fix:
- The switch is read again after the change, so a switch-off the poll has not seen yet sends no `continue`.
- `attemptOnce` clears the running token total once an attempt's entry settled, so a record built from `ctx.usage()` does not count it twice (this matters once stage 11 sets an approver).
- An end reason outside the `noReply` list (`conversation changed`, `tools requested`) reads as `request-failed`.
- A change the resume loop did not record (not reachable with `unattendedLoopFor`) does not go on: the note could not name it.
- `resumeCheck` is not repeated after the change. A schedule edited while the change is being made still continues with the text read at the claim.

Places for stage 11: `part.approver` in `continueRun` returns undefined; after `produce`, `continueRun` already awaits `ctx.pauseWork` and sends nothing on `restore` or `pausePosted`. `usage` of the first part is in `part.usage`; tools and external are in `entry`.

For stage 10: `continuing` entries are still untreated in `stepWaiting`, and a Deny lands as today. A kept reply that is refused only on a later pass leaves the entry `continuing` with nothing pending; the cut-off rule must take it.

### Test ids

Reproducers ran against `git show HEAD:scheduledRun.ts`, with the new tests, the new rig and the fixed runContinuation.ts: 28 failed, 3 passed. The 3 that pass are guards: untested format, old server, T5. Source restored and compared byte for byte. Log `s9-base.log`.

| Id | Class | Base failure |
|---|---|---|
| T1 | R | `expected 1 to be 2` (no second request) |
| T4 second half | R | `expected 1 to be 2`; `expected [] to match object [ { tool: 'folder_write' } ]` |
| T5 | G | passes on base |
| T12 (stored, not stored) | R | `expected +0 to be 3` (no `continue`) |
| T16 | R | `expected 1 to be 4`; record lacks `noReply` |
| T17 | R | `expected undefined to match object { rounds: 2, covers: 3 }`; day `tokens: 165` missing |
| T18 | R | `expected +0 to be 13` (no body) |
| T22 | R | `expected undefined to match object { asked: 1, rows: [...] }` |
| T23 | R | `expected 1 to be 2` (no second connection) |
| Checklist 7 | R | `expected [] to deeply equal [ 1 ]` |

Also: stopped rows (Stop during the request, Stop during `continue`, switch off while the change is made, restore during the request) and a 413 reply. These overlap T13/T15/T40 rows of stage 11 but do not complete them.

### Mutants (`s9-mutants.py`, log `s9-mutants.log`)

All killed; the source was restored after each and compared with my copy.

| Mutant | Killed by |
|---|---|
| M1a the resume loop is reused | T4, both rows |
| M1b an approving approver reaches the continuation | T4 "other arguments" |
| M2 request although `continue` was not confirmed | T12, both |
| M5 goes on after another outcome | T5 |
| M13a rounds zero, M13b covers zero | T17 rounds and covers |
| M13c attempt tokens not charged, M13d last tokens not charged | T17 day rows |
| M14a note before the message, M14b note in its own turn | T1 |
| M20 services of an earlier part reused | T23, both |
| Own: last charge before the reply is sent | checklist 7 row (it survived the first form of the row; the row now records every last charge) |
| Own: a restore still lands | restore row |
| Own: the switch not read after the change | switch-off row |

Two notes on strength:
- M1 as "reuse `createResumeApprover`" alone is not observable: that approver requires state `resuming`, and after `continue` the entry is `continuing`; equal arguments are refused by `already` first. M1a and M1b are the observable forms.
- M5 is guarded twice (the outcome check, and the recorded-row requirement). The mutant had to remove both.
- M14's "done text for a denied change" half belongs to stage 10.

## Commands

All tests through `lightrun.mjs`, vitest `--maxWorkers=2`.
- Final run: 35 files (scheduledRun*, nodeRunner*, nativeRun*, unattended*, paus*, runContinuation, scheduleModuleGraph, schedulePausesServer, scheduleDayCharge, nodeIntakeContinue, schedTools, schedRunHeader): exit 0, 826 passed. Log `s9-full.log`.
- One earlier run of the new test file hung for about 15 minutes: my `keyAccess` mock imported a module that imports the mocked one. I stopped that process tree (my own, `taskkill /T` on its lightrun PID) and made the mock load the rig at call time.

Not run: pnpm check, tsc, svelte-check, build, full suite.

## Amendment requests

None.
