[APPROVE]

Gate 2 remediation review, #2393 (switch-on rescan). Verdict token: APPROVE (maps to ACCEPT).

## Evidence
- Diff read (git diff): one import and a 3-line `if (patch.switchOn === true) requestRescan()` in scheduleReconcile.ts, after `recordContentSent(patch, sentTokens)` and before `finish(...)`; plus 4 tests.
- Ran (executed): node node_modules/vitest/vitest.mjs run scheduleReconcile.test.ts scheduleReconcileLoop.test.ts scheduleModuleGraph.test.ts ScheduledRunsSection.svelte.test.ts -> 4 files, 105 tests passed. This includes the import-cycle test (no cycle: remindRuntime imports only remindArm).
- Reasoning from source (not executed as mutant): with the call removed, test 1 (expects exactly 1 rescan) would see 0, so it is red against unfixed source. Tests 2-4 are guards (entries-only, refused, gated) and may pass before and after.

## Checks
- Sent before rescan: requestRescan runs only inside `answer.ok === true`, i.e. after sendContent resolved from the host, so a listener's re-read sees the host ON.
- Synchronous: requestRescan iterates a copy of listeners synchronously and wraps each in try/catch (remindRuntime.ts), so a throwing listener cannot affect finish(). Listeners are `void refresh()` / `void rescanReminders()`, which are async and do not re-enter the round.
- No loop: recordContentSent sets sentSwitch before requestRescan, so the next build has no patch.switchOn. refresh/listRuns and rescanReminders/scanReminders contain no reconcile call (grep: none in runCommands, reminderTimer, remindCommands). Round is not re-triggered.
- No change to send order, gating, epochs or revoke: only an added call on the success branch.
- Section staleness: refresh() uses a sequence counter, so the rescan-started refresh supersedes the earlier post-command refresh. switchShown is skipped only while `busy`; busy is cleared in run()'s finally right after the command ends, before the reconcile round's async storage reads and send complete, so the practical ordering is fine. If the round ever finished while busy was still true, the following finally-refresh would be the one to run, and it would then read ON (host already holds it). No gap found.

## Findings
None SUBSTANTIVE. EDITORIAL: test file lacks trailing newline (pre-existing style unknown; trivial).

## Limitations
No mutant executed (repo read-only); device behavior not re-verified.
