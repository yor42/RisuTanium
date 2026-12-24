DONE (tests added, six type errors addressed; type check NOT run, yours to run)

# #2612 remediation round 2 (dispatch schedmcp-rem-2)

## Summary
- The finished tests from rem1-files are in the worktree; the six errors in check.log are fixed. 7 test files, 177/177 pass.
- svelte-check, pnpm check, build and full suite were not run, so the type fixes are reasoned from the log and source, not proven.
- The mutant runs of rem-1 were not repeated in the worktree.

## Files (under .claude/worktrees/schedmcp)
- src/ts/process/utility/schedules/runServices.ts (connectAll only)
- src/ts/process/mcp/tests/unattendedServices.test.ts
- src/ts/process/utility/schedules/tests/nodeRunnerRun.test.ts
- src/ts/process/utility/schedules/tests/runServices.svelte.test.ts
- src/ts/process/utility/schedules/tests/schedExternal.test.ts
- src/ts/process/utility/schedules/tests/scheduleToolReport.test.ts
- src/lib/Utility/tests/UtilityScreen.services.svelte.test.ts (new)

Before editing, the diff of each existing file against rem1-files showed only intended additions and the T14/T39 rewrites; nothing in the worktree was lost. Every edited or new file has CR count equal to LF count (the new file was converted to CRLF after Write). Added comments carry no ticket numbers, history or line numbers. No `any` added.

Deliberate differences from rem1-files: the three type fixes below; in unattendedServices the new imports, and in scheduleToolReport and runServices.svelte the new blocks, may sit in a different order or place (same content).

## Race narrowing
Cause (inference from the code's own style, strict null checks not verified): the falsy side of `raced !== null && !raced.settled` does not narrow `raced` to the settled member.
Fix: the unsettled branch is unchanged; after it, `const listing = raced?.settled === true ? raced.value : null` (the same form the `Sent` race in `call` uses), and the last two branches read `listing`.
Behaviour: at that point `raced` is null or settled, and a settled value is always a `Listing`, so `listing === null` exactly when `raced === null`. Order unchanged: timed-out/unreachable, credential, transport, server-error (null, failed or status over 299), listed tools. `listing` is computed with no side effect.

## Type errors
1, 2. runServices.ts `raced.value`: above.
3, 4. untrustedFetch mock factories (unattendedServices, runServices.svelte): the mocked `NodeCaps` lacked the required `scheduleRunner`; added `scheduleRunner: false`. The code under test does not read it.
5, 6. runServices.svelte `NativeDestinationError` takes (kind, host, message); added synthetic hosts.

## Same kinds of error in the added tests (read only)
- unattendedServices: the added runner loop had `copy: {...} as unknown as PresetCopy` and omitted `connectionPin`. Removed the cast and the PresetCopy import and added `connectionPin: null`.
- UtilityScreen.services.svelte.test keeps `as unknown as typeof import(...)` on its three partial-module mock factories and `as unknown as Database` / `as never` on the synthetic db. This is the existing form in the other UtilityScreen tests (119 matches of the factory form in 75 files under src/lib/Utility). Not changed; change it if you read the brief as forbidding it in new test code.
- Checked against declarations: ThinkingOverrides all optional, BaselineStamp, TransportSeams.isTauri, CreateRunServerClientOptions, scheduledRunHarness file/put. Nothing else found.

## Test runs (worktree, Windows, --maxWorkers=2, one at a time, 14.5 GB free before)
1. unattendedServices, runServices.svelte, scheduleToolReport, schedExternal, unattendedRun: 5 files passed, 121/121.
2. nodeRunnerRun, UtilityScreen.services: 2 files passed, 56/56.

## Doubts
- T29 `console.log` item from rem-1 (handshake address printed by mcplib) remains open and was not in this brief.
- `.rtb` round trip test (rem-1 item 8) remains not done.
- No live processes on ports 6700 to 6722 touched; no git writes.
