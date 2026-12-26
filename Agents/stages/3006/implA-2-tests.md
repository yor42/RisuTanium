DONE: four timing-dependent rows fixed in ffConflictSend.test.ts; ffMergeSendReal.test.ts needs no change.

## Summary
- Final files: `tw1/ffConflictSend.test.ts` (changed, CRLF kept, 554 lines, 554 CRLF) and `tw1/ffMergeSendReal.test.ts` (byte-identical to the original). Originals are in `tw1/orig/`.
- Copy `tw1/ffConflictSend.test.ts` over the worktree file. The worktree was not edited.
- No product code changed. The source mutants were restored and compared byte-equal to the worktree.
- Class: these are test-robustness fixes to compatibility rows, not a reproducer of a product defect.
- No type check was run (the brief forbids it). New code uses `w.b.peer.resolve!`.
- The worktree shows one untracked file, `Agents/stages/3006/LIVE.md`, which this run did not create.

## Rows found (probe: `LATE` ms wait in `step` for index 1, after the gate opens)
Before the fix, original files:

| LATE | ffConflictSend | ffMergeSendReal |
|---|---|---|
| none | 5/5 pass | 6/6 pass |
| 700 | 1 fail (P12) | 6/6 pass |
| 2500 | 4 fail (R-SEND2b, R-SEND2b keep mine, R-SEND2c, P12) | 6/6 pass |
| 5000 | the same 4 fail | 6/6 pass |

- R-SEND2b, R-SEND2c, P12: `timed out waiting for chunk 1 in the chat`. Keep both was answered at once and replaced X before the test read the reply.
- R-SEND2b keep mine: the `expect(asked.calls).toEqual([])` after `step(1)` failed, because the question had already been asked after the reply ended. The brief's concern about that line holds. In R-SEND2b keep both, the step itself fails before reaching it.
- P12b did not fail at any delay (keep mine does not replace X, and it already records the send state at the ask). Unchanged.

## Change per row
New helper `recordSendingAtAsks(w)` wraps the peer's `resolve` and records `sendingNow` for each question.

- R-SEND2b: answer held (`resolver(..., { held: true })`). The empty-calls assertion after `step(1)` is replaced by `expect(sendingAtAsks).toEqual([false])`. `asked.release()` comes after the dialog assertions.
- R-SEND2b keep mine: same assertion replacement. Its answer stays immediate, since it keeps the reply in X.
- R-SEND2c: answer held, `[false]` asserted, then released.
- P12: the second answer waits on `replySeen`, a `gate()`. It asserts `sendingAtAsks` is `[false, false]`, then opens the gate. The reply-in-X assertion runs while that answer is still held.

All the earlier "nothing asked while the reply runs" assertions before `step(1)` are unchanged. No timeouts were changed, and no retries or skips were added.

## Runs
Command, from `p12/head`, always through `lightrun.mjs`:
`node node_modules/vitest/vitest.mjs run src/ts/storage/tests/store2/<file> --maxWorkers=1`
Delayed runs added `--testTimeout=60000` at 2500 and 5000 (and on the post-fix 700 and none probe runs), so that the probe's own sleep could not hit the test timeout. The original 700 and none runs used the default.

Green, after the fix:
- Final file: exit 0, 5/5 (`green-final.log`).
- Probe copy of the final file: LATE none, 700, 2500 and 5000 each exit 0, 5/5 (`green-probe-*.log`).
- ffMergeSendReal (unchanged): the table above (`red-ffMergeSendReal-*.log`).

Probe copies were separate files (`*.probe.test.ts`) in the scratch copy, now deleted. `tw1/probe.py` recreates them.

## Mutants
The mutant that catches the defect: in `prepare.ts`, `const writing = host.writingTargets()` in the whole-pass preparation was replaced by empty sets, so the preparation ignores running sends and questions are asked mid-reply.

- Final file: 5 of 5 fail on assertions (`mutant3-final.log`). The three R-SEND rows fail at `expected 'conflict' to be 'deferred'`. P12 and P12b fail at their ask counts (2 instead of 1).
- To show that the at-question record detects it by itself, a diagnostic copy removed the earlier detectors (the `deferred` expect, the waiting-line wait, the early empty-calls and count checks) and waited for the run's outcome plus 100 ms. All 5 fail on the record (`mutant3-diag.log`):
  - R-SEND2b, keep mine, R-SEND2c: `expected [ true ] to deeply equal [ false ]`
  - P12: `expected [ false, true ] to deeply equal [ false, false ]`
  - P12b: `expected 1 to be +0`
- The same diagnostic copy passes 5/5 without the mutant (`diag-unmutated.log`).

Mutants that were weaker (recorded so they are not reused):
- `waitBlocked` answering false, the brief's example, does not make anything ask: the pass still returns `deferred` whenever `waits` is non-null. All 5 rows failed only on wait timeouts.
- Ignoring `waits` for `conflict` results in `index.ts`, alone or with `sending = false` in the per-character path, does not reach chat X, whose wait comes from the `writing.chats` branch. Only R-SEND2c, P12 and P12b failed (`mutant-final.log` and `mutant2-final.log`; `mutant-final.log` was overwritten by this second mutant run).

## Coverage limits
- The probe delays only the test's poll after chunk 1. It does not vary the timing elsewhere.
- Provider and non-storage modules are mocked, as in the original files.
- "Apply while the reply runs" was not mutated separately. The reply-in-X and X-identity assertions for it are unchanged.
