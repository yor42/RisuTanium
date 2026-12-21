# #2553 amendments to PLAN-r2.md (Gate 1 round 2 [EDITORIAL], g1-r2.md E1-E4)

PLAN-r2.md plus these four notes is the approved plan; implementers read both.

- **E1.** Every session start (watcher start, visible, followed-id change) sets `lastLive='unknown'` together with the generation bump. Add a test row: hide, visible, first answer `[]` with run items present gives exactly one `run-ended`; add mutant "lastLive kept across sessions" killed by it.
- **E2.** Accepted as a known limitation (RK line in the PR body): a busy hold whose cause ended before the pass finished, or a preparing refusal that ends no run, while the poll chain is stopped, waits for the next trigger (visible, boot, export, report). No extra mechanism.
- **E3.** The watcher value-imports from `utilityConversation.svelte` only names that `scheduleIntakeBoot.test.ts` and `scheduleNativeBoot.test.ts` mocks provide, or those mocks gain the name (list the mock change in the report). The lazy `import()` of the watcher in `bootNative` is wrapped: a failure is logged and the boot continues (the watcher is a view aid, not a gate).
- **E4.** T7 and T12 assert the literal English text "Scheduled reply being written" (not the language key). T4 holds `liveRuns` steady (or non-ok) so only T-c adds the pass. The screen fixture is `src/lib/Utility/tests/runNowLeave.svelte.test.ts`.
