STATUS: completed (steps 6 and 7: B2 to B7, checklist 1, 4, 7, 8). pnpm check, svelte-check, tsc, build and the full suite were NOT run.

# Coder 4: the next scheduled run reads the replies that wait on the server

## Summary
- Steps 6 and 7 are in the worktree, not staged or committed. No pre-existing edits (tree was clean at start).
- Last full related run: 72 files, 71 passed and 1 skipped, 1955 tests passed, 5 skipped. After it, one small change to the read budget in `waitingReplies.ts`; the 5 affected files were rerun: 164 passed.
- The runner writes nothing to the save and sends no DELETE. No transport change was needed (`outboxList` and `outboxBody` existed). No server change.
- T25 (real Node server) shows what the plan says: the proof is refused right after another page's commit and holds after the fast-forward.

## Files (under C:\Projects\RisuTanium\.claude\worktrees\schedsteps\src\ts)
- `process/utility/schedules/waitingReplies.ts` (new, CRLF): `createWaitingReplies`, `withWaiting`, `waitingTokens`, `fitWaiting`. The reader loads `scheduleIntake` on demand.
- `process/utility/schedules/scheduledRun.ts`: `NodeRunnerSeams.waitingReplies`; `RunContext.waiting`; `fullReason(saved, replies)`; read in `handleDue` after `restoreGen()`; reads in `stepDenied` and `stepWaiting`; `underClaim` takes the replies; `fitWaiting` once in `produce`; `attemptOnce` sends `withWaiting`; header paragraph.
- `process/utility/schedules/scheduledRunBoot.ts`: the reader wired in `bootNodeRunner` (`withCurrentTree`, `bootBaselineStamp`, `runIdsOf`); one header sentence.
- tests: `waitingReplies.test.ts` (new), `nodeRunnerWaiting.test.ts` (new), `nodeRunnerRun.test.ts` (new rows; mocks `getModelContextLimit`; `nodeRig` takes `waiting`, `estimate`, `onClaim`, `restoreGenNow`), `nodeRunnerBoot.test.ts` (member key, booted-reader row, `withCurrentTree` in the saveLoop mock, empty default answer for the outbox list), `nodeRunnerPauseRig.ts` (reader member, `useRunnerTransport`).
- `storage/tests/store2/ffLoopCurrentTreeNode.test.ts` (new): T25.

## Invariants as written in the code
- Order: whole list, then bodies, then proof.
- A reply is "already saved" when either turn id is in the conversation at hand; request and count test the same object.
- Ids and usage are read from one object with no await between.
- `restoreGen()` is read before the list and used for the claim.

## Base proof (class R), rig's `waitingReplies` member left out
- T14: `expected [ 'earlier question', ...(2) ] to deeply equal [ 'earlier question', ...(4) ]` (reply 1 missing).
- T22: ledger entry not `skipped` (`to match object { state: 'skipped', ... }` failed).
- T23 (once, deny): the continuation request misses reply 2 (`expected [ Array(2) ] to deeply equal [ 'earlier question', ...(3) ]`); the list-failure rows fail with `expected 1 to be +0` (claimed although the list answered 500).
- Restored by copy and compared byte for byte; green afterwards.
- All other new rows are guards of new code.

## Test rows
| Plan | Where |
|---|---|
| T14, T15, T17, T23, T29, checklist 8 | `nodeRunnerWaiting.test.ts` (real server) |
| T16, T18, T24, T27 (count), checklist 7 | `waitingReplies.test.ts` |
| T19, T20, T21, T22, T27 (ledger), T28 a/b/c, checklist 1 | `nodeRunnerRun.test.ts` |
| checklist 4 | `nodeRunnerBoot.test.ts` |
| T25 (diagnostic) | `ffLoopCurrentTreeNode.test.ts` |
| T26 module graph | existing `scheduleModuleGraph.test.ts`, passed (localeParity is step 8, not mine) |

## Mutants (one at a time, restored from a copy, byte equality asserted). None survived.
| Mutant | Killed by |
|---|---|
| Proof runs before the list | T16 (and 3 more rows) |
| Merge does not skip saved ids | T16 |
| Order by key | unit order row, T24 |
| Stamp / conversation / needs check left out (3) | T18 |
| Failed list counts as none | T19 (2) |
| 403 counts as no clear answer | T20 |
| Newest left out first | unit fit row, T21 |
| Waiting usage not added | T22, T27, T28b |
| Only replies with a text counted | T24/T27 |
| Count uses `item.saved` | T28a |
| Stretch checks saved usage alone | T28b |
| Usage added without the id test | T16, T28c |
| Trimming uses `item.text` | T29 |
| Continuation ignores `ctx.waiting` | T23 (2), T29 |
| Member left out of `bootNodeRunner` | boot rows (2) |
| `restoreGen` read after the replies | checklist 1 row |
| Resume always reads, run going on or not | checklist 8 row |
| Kept texts never dropped | cache row |
| Request built without the waiting replies | T14, T15, T23 |
| Newest taken as last candidate even when gone (after the budget change) | T24/T27 row |

Note: the plan names T15 for "order by key"; it was killed by the unit order row. T15's three slots may happen to have keys in slot order.

## Choices and deviations
- `stepWaiting` and `stepDenied` test `busyOn` again after the read, since the read adds an await between the old busy check and the claim; a conversation that became busy would otherwise end an approved call as unavailable.
- "Run can go on" in `stepWaiting` is: server goes on, the entry has a stored run, the preset's format goes on. Whether the call then changes anything is only known after the claim.
- Pre-claim check records whatever `fullReason` answers (`conversation-cap`, or `conversation-full` if imports filled it).
- A record with an empty body is not read (nothing to decode). A removed one is already excluded by the id test.
- Read budget: a body is left unread when it would pass 1 MiB or 45 s have passed, and every older one with it; the newest reply that is still there is always read.
- `scheduledRun.ts` imports `waitingReplies.ts` statically (the stretch needs the count synchronously); that module has only light static imports and loads `scheduleIntake` on demand.
- The `paused-call` / `paused-run` tokens are repeated as constants in `waitingReplies.ts` (not exported by the intake, which is not in my file list).
- Test rows added beyond the plan: occurrence dedupe, 45 s budget, three proof tries, estimate count (at most 9).

## Not done / not tested
- pnpm check / type check: not run (rule). New test casts were written by hand and are unchecked by tsc.
- Hand rows M1 to M5 (step 9): not run.
- No browser or production build; the real-server rows fake the model, the folder and the tree proof (T25 covers the proof by itself).
