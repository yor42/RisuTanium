STATUS: DONE (stages 3 and 4, checklist item 10). Type check not run (CI only).

# #2602 stages 3, 4 and checklist item 10

Worktree C:/Projects/RisuTanium/.claude/worktrees/pauseb3, on top of 4857c73cb, uncommitted. No pre-existing edits (tree was clean). No git writes. scheduledRun.ts not edited. CRLF kept, new files CRLF.

## Changes
- server/node/schedulePauses.cjs `readRow`: a `called` row takes an optional `count` (safe integer >= 1), kept on create and again. A wrong one is a 400 on write and makes a stored `run` unusable; the entry stays live.
- request/toolLoop.ts: type `UnattendedFolderChange {op, rels}`; optional `UnattendedRun.already` and `onDone`; `authorityCeiling` request has optional `change`.
- mcp/toolAuthorize.ts: `already` is asked right after a successful preview, before every tier, cover and question; a non-null answer (or a throw) is a `folderRefusal`. Every `ceilingAllows` call passes the binding.
- mcp/mcp.ts `callMCPTool`: `onDone` awaited beside `noteExecutionRefusal`; a throw is logged and changes nothing.
- mcp/folder/folderTier.ts: `folderCoversUsed`, `seedFolderCovers` (only raises); ceiling gets `change` from `folderTierEligible`.
- schedules/runContinuation.ts (new): row and run types, `readStoredRun`, `runFits` (16 KiB), `argsHashOfText`/`argsHashOf`, `groupRows`, `repeatedChange`, `continuationNote`, `runFormatGoesOn`, `namedInMessage`, `continuedCreateNeedsYes`.
- schedules/unattendedRun.ts: input `ContinuedLoopRun` (`LoopRun & {earlier?}`), result `RecordingRunLoop` (`RunLoop & {rows?()}`); records ran folder changes and sent service calls (wraps `services.call`, grouped with count).
- Tests: runContinuation.test.ts (new), unattendedContinue.test.ts (new), schedulePausesServer.test.ts (count cases).

folderDeleteSwitch.ts (not in my list) calls `ceilingAllows` without `change`; `change` is optional for that reason. Deletes are outside MC-16910, so no amendment is needed.

## Test ids
- T9, T24, T25 (every LLMFormat value): runContinuation.test.ts.
- T3 and T4 gate parts, MC-16910 at the gate, E1 (X, Y, X under "Always"), E5 (key order), cover seed, row content: unattendedContinue.test.ts. Letter case and denied move at the gate; NFC in the pure test.
- T44: the existing gate tests pass unedited; new rows for "no seams" and "ceiling that ignores change".
- No base reproducer run: the new tests import exports and seams that the base does not have, so none is claimed. The rig-level R tests belong to later stages.

## Mutants (script s34-mutants.py beside this file; all killed, files restored, diff stat unchanged)
| Mutant | Killed by |
|---|---|
| M9a denied paths not checked | unattendedContinue, 6 T3 rows |
| M9b only first path of a denied move | "a denied move covers both names" |
| M9c compared with case | "another letter case is refused" |
| M10 equal arguments not refused | "equal arguments in another key order..." |
| M19 server URL in a row / M19b raw arguments in a row | "changes that ran and calls that were sent..." |
| M22a global route for a pinned preset / M22b Mistral let through | runContinuation T25 rows |
| M23 line breaks not cleaned | "a name cannot add a line..." |
| M33 compares with rows of the current part | "X, Y and X again..." |
| Own: `already` asked after the tier decision | 9 rows of unattendedContinue (under "Always" the change runs) |
| count not checked on the server | 6 rows of schedulePausesServer |

## Commands (through lightrun.mjs, vitest --maxWorkers=2)
1. 22 files: exit 1, 639 passed, 4 failed. All 4 were my own T25 fixture (the pinned preset was not in db.taskPresets). Log s34-run.log.
2. runContinuation + unattendedContinue: exit 1, 1 failed (test expectation: a connection cannot carry OpenAIResponseAPI). Fixed in the test.
3. runContinuation: exit 0, 66/66.
4. After a last type-narrowing edit in runContinuation.ts (`readRow`): runContinuation, unattendedContinue, scheduleModuleGraph, unattendedRun: exit 0, 127/127.

Existing tests run unedited, all passing in run 1: mcp/tests unattendedPause, unattendedDecision, unattendedGate, unattendedServices, unattendedRefusalDomain, toolAuthorize, toolAuthorizeGrants, toolAuthorizeGrantsV2, toolAuthorizeHookThrow, toolAuthorizeWorkspaceMcp, toolAuthorizeNotSaved, toolAuthorizeRunLabel, toolAuthorizeOAuthSignOut, callMCPToolHooks; mcp/folder/tests folderTier; schedules/tests unattendedRun, scheduleModuleGraph, nodeRunnerPause, nodeRunnerResume (schedulePausesServer with its new rows).

Not run: pnpm check / tsc / svelte-check (rules), full suite.

## Choices the plan did not fix
1. `already(name, change)` receives `{op, rels, args}`, `args` being the call's own object, so `onDone` can match it. It is synchronous (hash by `@noble/hashes`, already a dependency), so the gate gains no new await.
2. `already` and `onDone` exist only when the run has `approve` or `earlier`; other runs have today's seam object.
3. "Longer ASCII word" counts letters, digits, `_`, `-`, and a `.` followed or preceded by one of these. So `my-report.md` and `report.md.bak` do not name `report.md` (the stricter side: more questions).
4. A server with no readable name is stored as "outside server".
5. A throwing `already` refuses with the "already done" text.

## For later stages (runner)
- Build the asked change's row itself (approved or denied): `path`/`to` normalized, `args: argsHashOfText(ask.args)` on `ran` only, `made` for a new file, `byAnswer`; pass it in `earlier`.
- Pass `authorityCeiling` using `continuedCreateNeedsYes(change, message, loop.rows())`; seed `state.rounds` and `seedFolderCovers`; read `folderCoversUsed`. Sub-tasks are read-only, so the root's cover count is complete.
- A preset with its own connection cannot use the Responses API format (a refused pin), so that format goes on only by the global or custom-model route.
- `runServices.call` gives no `notSent` on its early "stopped" and "no open row" answers, so those would be listed as called. The gate's `ready` check and the ending run make this practically unreachable.

## Amendment requests
None.
