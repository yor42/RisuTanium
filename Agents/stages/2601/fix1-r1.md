[APPROVE]

# #2601 delta check (pb2-fix1): be667edd2..9828c92e5

## Summary
The fix does what MC-16787 asks. No blocking finding, no SUBSTANTIVE or EDITORIAL finding. The test fails when the fix is removed, and an existing test fails when the message is added on every host.

## Findings
None.

## What I verified, and how
Executed (through lightrun, --maxWorkers=2, worktree at HEAD):
- nodeRunnerRun, nodeRunnerPause, nodeRunnerResume, scheduledRun, scheduledRunRequest, pauseWatch, ScheduleRunCard.svelte: 7 files, 324 of 324 tests passed.
- Mutant "drop" (`promptMessages(copy, saved, null)`, the pre-fix code), in memory through a scratch Vite transform: the new nodeRunnerRun test failed (1 failed, 110 passed over three files).
- Mutant "always" (`item.text` on every host): scheduledRunRequest "instructions first, then the earlier turns and the scheduled text, in order" failed (1 failed, 110 passed). So a double send on desktop is guarded.

Traced in source:
- Hosts: `seams.nodeRunner` is supplied only by scheduledRunBoot.ts. A Node page without it, and a plain web page, run no schedule. Tauri passes `null` as before and sends the turn that `runClaimed` appended.
- Double send: the runner appends no turn. `attemptOnce` rebuilds `formated` from the stored turns on each attempt, so a second attempt holds the message once (also asserted by the test). A retry of a failed append or settle makes no model request. A resume of a paused call makes no model request. The attended page imports the user/reply pair only after the outbox record exists, which is after the last request of the run.
- Compaction and Hybrid: the message is pushed after the turns that follow the compaction point, so it is always last. Persona and summary are unchanged.
- Other request paths: the only `seams.request` calls are the pre-claim preview (already passed `item.text`), `attemptOnce` (fixed) and the tool loop's `request` seam, which sends the caller's own `rest`. Later tool rounds extend the fixed `formated`.
- Estimates and caps: the `prompt-too-long` estimate in `staticReason` already included `item.text` on every host, so the Node request now matches what is estimated. Day token caps count provider-reported usage.
- The message equals `blob.text` (`schedBlob`) that the attended page imports. A changed text between read and claim is refused by the `input` comparison.
- schedulePauses.cjs header: `classOf` answers only `deliver`, `dropped`, `unreadable` or null. `create` answers `conflict()` for a non-null class other than `deliver` before it reads or writes the entry. True.
- pauseWatch.ts header: ScheduledRunsSection calls `requestPauseRead()` when it opens, which reaches the watcher's `read`. True.
- ScheduleRunCard.svelte: `pauseHours` is `editing?.fields.pauseHours ?? 24` as before, taken at the same moment. No behaviour change.
- T28 `beforeAll`: the file passes with it.

## What I did not verify
- No `pnpm check`, build, dev server or live Node run (the brief excluded them). PR CI is the type check.
- No separate Hybrid or compacted-conversation test on the Node host; that rests on reading `promptMessages`.
- I did not read the PR body. The defect shipped in 0.1.4 and 0.1.5 (MANUAL.md), which the session may want to state there.
- Gate 2 scope (g2-r1) was not repeated.

## Note for the session
`git status` showed an untracked `Agents/stages/2601/STAGE_HANDOFF.md` after my test runs. I did not create it.

## Scratch
C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb2/fix1/mutant.config.mjs
