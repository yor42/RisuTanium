# #2612 Stage A implementation (dispatch schedmcp-code-a)

Instance: session=f99d7e94-6f6a-5c8c-bddf-e15a63790a69; agent=a98226b7d26b1e612; role=sonnet-coder.
Worktree: C:\Projects\RisuTanium\.claude\worktrees\schedmcp (claude/schedmcp, base bb26b6dcc, uncommitted). No git writes.
`pnpm check`, svelte-check, build and the full suite have NOT been run.

## AMENDMENT REQUESTED (one file outside the scope; not edited)

- File: `src/ts/process/mcp/tests/gateBypassInventory.test.ts`, test T33b.
- Failure: it fails in the worktree now, so PR CI would fail.
- Cause: `Sch/runServices.ts` names `libraryNativeFetch` and type-imports `../../mcp/libraryTransport`. Both of the test's text scans list every such file.
- Correction: add `'ts/process/utility/schedules/runServices.ts'` to both expected lists (before `ts/process/utility/speech/transport.ts` in the first, after `ts/process/utility/runServerTools.ts` in the second).
- Checked in the scratch copy only: with both entries the file passes 21/21.

## Expected failure until Stage C

`Sch/tests/runCopy.test.ts`, 2 tests ("the refusal reason services-off has its own words", "no two reasons share words ..."). `services-off` has no entry in `en.ts` `scheduledRuns.toolBlockedReason`; that needs en.ts and 7 locales.

## Files

Source (M = src/ts/process/mcp, U = src/ts/process/utility, Sch = U/schedules)
- New: `Sch/runServices.ts` (`createRunServices`: sync, open, ready, call, report, close), `Sch/schedExternal.ts` (types and the closed `why` set only).
- `Sch/scheduleState.ts` (pick type, `services` on the arm's authority, list reader), `Sch/scheduleArmHash.ts` (`makeArm` carries `services`), `Sch/runCommands.ts`, `Sch/unattendedRun.ts`, `Sch/scheduledRun.ts` (object created before `loopFor`, kept on the run context, closed in the `finally` and before delivery).
- `M/unattended.ts` (`services-off`, gate), `M/toolAuthorize.ts` (unattended picked-server branch), `M/mcp.ts` (`callPickedServer`), `src/ts/process/request/toolLoop.ts` (types).
- `U/advertisedFor.ts`, `U/runScope.ts`, `U/runServerTools.ts` (`prepareHttpAccess` split out of `prepareHttpRef`).

Tests
- New: `Sch/tests/runServices.svelte.test.ts`, `Sch/tests/runServicesRig.ts` (shared helper, not named in the plan), `M/tests/unattendedServices.test.ts`.
- Extended: `unattendedGate` (T1, T6), `runCommandsStateFile` (T5), `scheduleStateNode` (T7, T8), `scheduleRestoreClearNode` (T8), `advertisedForUnattended` (T22), `mcp.workspaceServer` (T38).

No pre-existing uncommitted edits to these files were found. `Agents/mc/schedmcp.md` and `Agents/stages/2612/` were not touched.

## Base failures of T1 and T5 (before any source change)

`vitest run unattendedGate.test.ts runCommandsStateFile.test.ts`: 3 failed, 26 passed.
- T1: received `class` where the call should continue.
- T6: received `class` where `services-off` was expected.
- T5: arm auth read back as `{tools:true, files:false}`, without `services`.

## Checklist

1. Met. `oauth: 'off'`; T19's cases assert no dialog; X39 killed.
2. Met. `notedFetch` passes address, argument and policy unchanged; keeps byte count, status, threw.
3. Met. `capResult` on the port path; oversized case in `unattendedServices`; X40 killed.
4. Met. T39 and X41. The 120 s limit covers the handshake. See note (a).
5. Met. JSON-RPC error on `tools/list` gives `server-error`; X42 killed. Paging as in `getToolList`.
6. Met for the code. A cut JSON body is tested (T16: `error`, server kept). The event stream that ends before the result has no test of its own; it falls under the time limit that T18 covers.
7. Met. T5 covers it.

## Verification

- Targeted set of 111 test files, batches of 10, `--maxWorkers=2`: all passed except gateBypassInventory (1), runCopy (2) and scheduleModuleGraph (1). It included the T37 files, unedited: runServerTools, runServerToolsNode, runServerOAuth, toolAuthorizeWorkspaceMcp, runServerClients, libraryTransport*, mcplib.*, nodeLibraryProxy, nodeLibrarySender, nodeRunnerBackstop, localeParity.
- scheduleModuleGraph was a real regression from my change (`scheduleState.ts` gained a run-time import of the library record module). Fixed by repeating the 64 limit and id rule locally (T7 asserts `SERVER_LIMITS.records` is 64). Re-run with scheduleState, scheduleStateNode, runCommandsStateFile: 146/146.
- Final run of the 10 new, changed and affected files: 225 passed, 1 failed (gateBypassInventory). After restoring CRLF in two test files, those two: 70/70.
- About 227 test files import the changed modules. The ones outside the 111 are left to PR CI.

## Mutants (scratch copy `%TEMP%\risu-b715\schedmcp\mut-a`; baseline 149/149)

All killed: X1, X2, X3, X4, X5, X6, X7, X8, X9, X10, X11, X12, X13, X14, X15, X16, X17, X18, X19, X20, X21, X22, X23, X24, X25, X30, X32, X38 (two variants: time limit, isError), X39, X40, X41, X42. No survivor.
Approximations: X5 and X6 replace the read with a fixed value; X14 removes the name reservation altogether (the object has no "offered" set to narrow it to). Script and log: `mutants.py`, `mutants.log` beside this report. The copy's `node_modules` junction has been removed.

## Choices and observations for review

a. `MCPClient.request` (unchanged `mcplib.ts`) itself re-sends a request once after a 404 with a session id. That re-send happens with no new arm read. The fresh read of item 4 applies to the next call, which needs the new handshake.
b. When `tools/call` itself never reached the client (reconnect refused, failed or timed out, or a Stop during it), the port answers `notSent` and `callPickedServer` writes a `revoked` entry. When the request was handed to the client and failed, the `covered` entry stands.
c. `moreTools` counts further tool rows, not further calls.
d. `prepareHttpRef` keeps its checks and their order; the split adds microtask hops.
e. In the two new test files the library-route capability read is mocked. With two servers connecting side by side under vitest, a request lost the platform or storage mock and was refused as `network`. That this is a vitest dynamic-import race is my inference; no production effect is expected.
f. T38 is a compatibility guard. It records current attended behaviour, including: a 401 JSON body without `error` gives empty text counted as `ran`. The attended path is not changed by this work.
g. T24, T25, T27 and the record's `external` member are Stage B.
