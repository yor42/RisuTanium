# #2611 + #2570: checklist beside the plan (Gate 1 round 1, `g1-r1.md`, [EDITORIAL])

The plan is `DESIGN.md` (r2). Where a line here differs from it, this line wins.

1. **E1, B4.** `restoreGen()` is taken before the list read, and that value is used for the claim. A restore during the read then makes the claim's generation old. Test: a restore between the list and the proof gives a claim with the old generation.
2. **E2, A3.** The steps are left out of a pause entry when the whole create request would pass `REQUEST_LIMIT` (272 KiB, `server/node/schedulePauses.cjs`). The call still waits. T6 names the limit each of its rows tests, with one row for this one.
3. **E3, A5.** `asked` marks are removed when no other step and no count is left, so the turn has today's bytes. T8 gets a case with a paused record whose reply fills the turn limit.
4. **E4, tests of step 7.** `schedules/tests/nodeRunnerBoot.test.ts` ("the boot supplies the pauses member") gets the new key. One more row runs the booted runner's own `waitingReplies`: list, then bodies, then the tree proof; 403 gives none; 500 gives null. Mutant: the member left out of `bootNodeRunner`.
5. **E5, A7.** The `via` word is shown only for `grant`, `run`, `server` and `auto-create`, as `ToolStepList` does. Any other value shows no word.
6. **E6, premises.** `withCurrentTree` on a no-commit page is already tested on the memory backend (`saveLoopRunner.test.ts`). Only the real Node server is open (T25).
7. **Read texts are kept in memory by record key** while the runner page lives, and dropped when the key leaves the list. A record is never rewritten.
8. **`stepWaiting` reads the waiting replies only when the run can go on after the answer.** A failing read never delays an approved change whose run ends there anyway.

Both derived points of the plan were confirmed: a due slot waits while the waiting replies have no clear answer (B7), and the Settings row shows the skip reason too (B8).
