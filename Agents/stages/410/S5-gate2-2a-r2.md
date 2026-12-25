[EDITORIAL]

# Gate 2, round 2: remediation of commit 2a of #2585 (#410 S5, PR 2)

Snapshot: `C:\Projects\RisuTanium\.claude\worktrees\sync5`, HEAD fe5372421 plus the uncommitted 2a work. `fix2a\tree.sha256`: 15 of 15 OK at the start and at the end.

## Summary

Both findings of round 1 are closed. The rows that cover them fail without the fix. I found no fault introduced by the fix and none left beside it. There is one wording finding on a plan sentence and a code comment. It needs no further review round.

## Closure conditions

| Condition | Met | Evidence |
|---|---|---|
| 1.1 One `unlinked` tip with own `ok` behaves as with `absent` | yes | `syncCases.ts`, `tableT`, arm `unlinked`: `damaged ? competing : dirty ? unlinked : pull` |
| 1.2 Run rows over more than 256 real roots: no change, Use, Mine | yes | `syncRun.test.ts`, the "further behind than a lineage reaches" describe: 257 clean, Use, Keep mine; 256 as the boundary |
| 1.3 The `unlinked` half of the impossible-combination test and the plan sentences | yes | Only the `older` half remains; plan lines 218, 569 and 888 |
| 2 `folder-changed` leaves `syncRun` unchanged, with a `sessionOpen` row; row and plan and comment corrected | yes | `PUSH_STOPS`, the new S5-MAP row, the narrowed `test.each`, plan lines 612 to 613 |

**Without the fix** (round-1 `syncCases.ts` and `syncRun.ts` put back in a scratch copy): 8 failed, 203 passed.
- Finding 1: the three T8c rows, the repair-and-notice row, and the three 257 run rows. The run rows fail on `stopped internal`, "The roots are in a state they cannot be in.".
- Finding 2: the `folder-changed` row (it got `internal`).
- The two 256 rows pass both ways. They are boundary guards.

## Attack on "readable own root, one unlinked tip"

Executed over the test double with 257 real roots (`probeG2a2.test.ts`, 29 of 29 pass; the course of each case is in `trace.log`).

| Case | Result |
|---|---|
| Keep mine killed at `before:pushPublishRoot`, then Sync | `resolved`, one tip, then `unchanged` |
| Killed at `after:pushPublishRoot`, `before`/`after:pushVerify`, `before:pushAdvance` | Root adopted, `unchanged`, one tip |
| Keep mine fails its verify | `verify-failed`, choice kept; next Sync `resolved` under a new id |
| Restore after the kill | Choice kept, ask `unlinked` with `restored`; Keep mine pushes, Use pulls; then `unchanged` |
| Base table lost after the kill | Ask with `table`; Keep mine pushes; then `unchanged` |
| New tip after the kill | Choice dropped, ask `unlinked` with `interrupted`; Keep mine leaves one tip |
| Clean, tip's manifest missing or damaged | `broken-sync` on every Sync until answered; Keep mine leaves one tip; then `unchanged` |
| Same, base manifest also gone | Own-tip repair puts it back, then `broken-sync`; Keep mine works |
| Clean, base manifest gone | Repaired, then pulled with notice `unlinked` |
| Local change, Use breaks | Ask `unlinked` again with `broken` filled (the dirty rule of T8a); Keep mine leaves one tip |
| Automatic pull killed at `after:pullBegin` | Resumed, `pulled`, then `unchanged` |

- **Coder's survey.** I agree with each entry, the resumed kept choice included (read by the coder, executed here). The own-tip repair before the pull is the path every ordinary fast-forward (T5) already takes.
- **Warnings.** A warning never turns this state into a publish without an answer. A clean PC pulls, as in the `above` arm.
- **`older` beside a readable own root.** It is impossible. `older` means the tip is in the record's `lineage` or `supersedes`. Those are copied from the base root (at an advance) or from the pulled target (`pullCommit.ts`), with the same 256 cap the root itself has. So a base root that reads `ok` names that id, and the id is no tip. A base that superseded others and capped lists do not change this. At 2a a pull does not yet record `supersedes` (plan 2b), which only makes the `older` set smaller. Read, not run against Rust.

## Finding 2: codes of `sessionOpen`

Executed with `sessionOpen` rejecting with each code.

| Code | Leaves `syncRun` as |
|---|---|
| `busy`, `session-gone`, `io`, `internal`, `folder-changed` | itself |
| `not-bound`, `marker-not-ok`, `bad-key-body`, any other code (platform gate) | `internal`, the code in `message` |
| `slotsList` rejecting with a bare string | `syncRun` rejects |

**C15 deferral: sound.** `syncRun` has no caller outside tests (grep over `src`). The bare-string rejection also reaches `pushSnapshot` from the dev sandbox, and 2a does not change that. Until C15 is done, row D2 of the plan and S5-I1 are not met for a slot failure, and `message` is the only thing that tells `not-bound` and `marker-not-ok` apart from a fault. C15 is recorded only in the dispositions, so the 2b dispatch has to name it.

## Findings

### E1. EDITORIAL: the amended sentence about this state is not quite right

- Follow-up class: known-limitation (wording only; the code is right).
- Location: `Agents/stages/410/PLAN-S5.md:218`; the comment over the `unlinked` arm in `syncCases.ts`.
- **"It behaves as with an absent own root (T8a)".** With own `ok` the automatic pull first runs the own-tip repair (`repair: true`, asserted in `syncCases.test.ts`; executed above). With an absent root it does not. "As in T5, with the own-tip repair first" covers it.
- **"once more than 256 syncs lie between".** This is the usual cause, not the only one. A `supersedes` list is filled one id per loser in turn up to 256, so a choice over two or more long branches can drop a base that is much fewer than 256 syncs back. The arm handles that the same way. This part is from reading `supersedingSet`, not from a run.
- The comment says "once the tip's lineage no longer reaches back to it". It could say "lineage or supersedes".

No other sentence of PLAN-S5 still claims the old behaviour. I searched for `unlinked`, `cannot occur`, `internal`, `folder-changed`, `own ok` and `T8a`. The rows that list only T8a (lines 243, 286, 333, 519) are covered by the sentence at line 218.

## Checks run

| Check | Result |
|---|---|
| Hashes, start and end | 15 of 15 OK; HEAD unchanged; 25 status entries |
| `fix.diff` | Read in full |
| `probeG2a2` | 29 of 29 pass |
| Old `syncCases.ts` and `syncRun.ts`, with syncCases and syncRun tests | 8 failed, 203 passed |
| syncCases, syncRun, syncRunAnswers, syncRunMarks, syncNativePull on the current tree (copy) | 5 files, 458 tests pass |

## Not checked

- No `pnpm check`, cargo or build. No TypeScript ran against real Rust; `session.rs` was read.
- The other 27 sync test files were not run again.
- Of my three pull kill points only `after:pullBegin` fired. The other two let the run complete, so they prove nothing.
- A restore that leaves this PC equal to its base while a kept choice is pending, in this state, was not executed. My restore commit kept the local edit. By reading, it takes the same `overOf('pull')` path as T5.
- The rest of 2a was not reviewed again.

## Artifacts

All under `%TEMP%\risu-b715\sync5\probe-g2a2`: `copy\` (current tree plus `probeG2a2.test.ts`), `trace.log`, `probe1.log`, `probe2.log`, `mut.log`, `green.log`. The `node_modules` junction was removed with `rmdir`; the shared folder is present. No repository file was changed.
