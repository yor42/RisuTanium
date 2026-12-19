# B-1b (#2302) implementation 1

Worktree C:\Projects\RisuAI\.claude\worktrees\b1b, branch claude/b1b. Nothing committed, staged, stashed or pushed. node_modules is a junction to the main checkout (created to run vitest; vitest and svelte-check were run with `node node_modules/...`, not pnpm).

## Files by commit stage (all uncommitted; CRLF applied to every new src file; edited files keep their own endings)

Stage 1 (pure parts and port)
- edited: schedules/scheduleArmHash.ts (+15/-2: `scheduleArmHashInput`), scheduleClaimPort.ts (+37/-2: `switch-off` refusal, `snapshot`, widened `SettleDecision`), scheduleState.ts (+2/-1, header E3)
- new: scheduleDue.ts 193, scheduleRunTarget.ts 54, scheduleRunEvents.ts 57
- tests edited: scheduleArmHash.test.ts, scheduleClaimPort.test.ts (+110/-3), scheduleModuleGraph.test.ts
- tests new: scheduleDue.test.ts 115, scheduleRunTarget.test.ts 126, scheduleRunEvents.test.ts 85

Stage 2 (UC and run bookkeeping)
- edited: utilityRuns.svelte.ts (+31/-2: `onUtilityRunEnded`), utilityConversation.svelte.ts (+89/-28: busy entry and stale checks, exports, `reloadOpenConversation`, `promptTurnsAfter`, `newToolFreeLoop`)
- tests: utilityRuns.test.ts (+37/-2), new utility/tests/utilityBusyEntry.svelte.test.ts 204 (R1-R3, T16, reload, promptTurnsAfter)

Stage 3 (runner and boot)
- new: scheduledRun.ts 705, scheduledRunBoot.ts 61; edited: src/ts/bootstrap.ts (+7, one try block after `folderGrantsAtBoot`)
- tests new: scheduledRunRig.ts 17, scheduledRunHarness.ts 235, scheduledRun.test.ts 368, scheduledRunSettle.test.ts 289, scheduledRunRequest.test.ts 166, scheduledRunBoot.test.ts 96, src/ts/bootstrap.scheduledRuns.test.ts 308

Pre-existing edits preserved: all files listed as modified at session start were the stage-1/2 work of this same task; Agents/mc/b1b.md and Agents/stages/2302/ untouched.

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap` : 152 files, 2986 tests passed (includes the 31 bootstrap files, turnScopeSource guard, all UC tests, schedules folder). One earlier run showed an EnvironmentTeardownError in bootstrap.upstreamAgreement.svelte.test.ts (rpc closing under load, 31/31 tests passed); the file passes alone and in the later full run.
- `svelte-check --tsconfig ./tsconfig.json` with NODE_OPTIONS=--max-old-space-size=8192: 0 errors, 9 warnings (pre-existing tsconfig/other warnings; none in changed files reported as errors).
- Errors found and fixed on the way: non-strict narrowing (`!x.ok` does not narrow; used `=== false`), Verdict state excluded `claimed`, test typing fixes.

## Reproducers (regression, red then green)
- R1, R2 (`utilityBusyEntry.svelte.test.ts`): with the `runSend` entry check mutated away (N14) 2 failed / 8 passed; restored: pass.
- R3: stale check removed (N16): 1 failed / 9 passed; restored: pass.
- No pre-change base available (git writes forbidden); red evidence is by mutation of the intended rule.
- Guard hit during the work: turnScopeSource.test.ts allows only the Utility conversation to assign `maxRounds`; the runner therefore calls the new UC export `newToolFreeLoop` instead of assigning it.

## Mutants (by hand, exact revert from saved text; script $TEMP\risu-b715\b1b\mutants.ps1, results mutant-results*.txt)
KILLED: N8, N11, N12, N17, N18 (forceStreaming), N18b (tools), N18c (blockPlugins), N18d (tool loop not exhausted), N19, N20, N22, N22b, N23, N24, N25, N26, N27, N29-sched-marker, N30, N34, N36, N37, N39a-e, N41, N42, N43, N44, N46, N47, N49, N49b, N14, N16.
Equivalent or covered at another layer (survived at the runner suites):
- N35 (no Node gate in the runner): the claim port refuses on Node before any read or write, so the gate is defense in depth; the T20 test asserts no request, no write, no state read.
- N45 (sealed settle carries tokens): the port refuses a sealed settle itself; killed by the port-level tests ("a sealed or unowned settle that adds tokens"). The runner test asserts day tokens stay 0 under a held seal.
Not mutated here: N1-N7, N9, N10, N13, N21, N28, N31-N33, N38, N40, N48 (port, due calculator and target mutants live in the stage-1 test files; I did not run them as separate scripted mutants; N18 outer-call: no mutable line in the runner because the seam is `requestWithPreset`; T9 asserts the outer spy is never called) and N15 (withdrawn). N13, N21, N28, N31, N38, N40 have no dedicated runner row; flag if you want them.

## Deviations
- `newToolFreeLoop` exported from utilityConversation.svelte.ts (guard above).
- Settle with `sealed || !owned` returns decide null (port refusal wins); a report is delivered only when settle ok and state is not done.
- `requestWithPreset` takes an `observe` callback to read `usageMeter.failed()` (the usage meter is a spread copy otherwise).
- The scheduled prompt omits the checklist and memory sections of an attended send (tool-free, no workspace).
- Harness mocks globalApi.svelte through `importOriginal` plus the six save-loop functions; the save loop is a fake `RunCommitDeps`.

## Assumptions / open questions
- T23 "prior bytes untouched" is not tested in the runner (the port owns `prior`; claimPort tests cover it).
- T9/T21 run through the mocked `requestChatDataMain`, not a real provider.
- Date key of the day caps in tests is local-date based; fixtures use UTC noon so any zone within +-11h agrees.

No amendment requests.
