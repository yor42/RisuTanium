STATUS: STEP 2 IMPLEMENTED (targeted tests pass on Windows except localeParity, red by design until step 4; type check, Linux and full suite not run)

# #2623 step 2 (nodestdio-impl2), sonnet-coder

## Summary
- The page part for library servers is built in C:/Projects/RisuTanium/.claude/worktrees/nodestdio, uncommitted on 002e19cbb. No amendment requested. mcp.ts, .svelte files and other locales untouched.
- Both reproducers (N1, C1) fail on 66426b22a for the intended reason. All listed mutants are killed.
- localeParity fails 7 rows (7 new keys missing per locale): expected, the translator adds them in step 4.
- `pnpm check` was not run. Types were read by hand; CI type-checks, new test files included.

## Files
| File | Change |
|---|---|
| src/ts/process/mcp/nodePrograms.ts | new: page detection, `nodeProgramState`, request function with test seam, approval/list/revoke/restore-clear calls, `createNodeProgramLink` |
| src/ts/process/mcp/stdioSpawn.ts | `ShellModule` narrowed to a structural type; new exported `ShellCommand`; nothing else |
| src/ts/process/mcp/stdioSpec.ts | both consent formatters take `host` (default false) |
| src/ts/process/mcp/stdioApproval.ts | server-kept yes for `ws:` and `mod:` owners, seal for both, restore-clear, server list and revoke with log entry |
| src/ts/process/mcp/stdioApprovalList.ts | names `mod:` rows and workspace rows (by `stdioSpecHash`) on a Node page |
| src/ts/process/mcp/workspaceStdio.ts | Node branch, admission key, stale-entry check, refusal outcomes, `endForAll` |
| src/ts/process/utility/runServerTools.ts | `node` route lists stdio servers when programs are on; three notices |
| src/ts/storage/nodeStorage.ts | `NodeCaps.mcpPrograms?: 'on' \| 'off' \| 'absent'` |
| src/lang/en.ts | 7 keys (below) |
| server/node/mcpPrograms.cjs | hash must be a string in approved, approve, revoke (`isHash`) |
| Tests new | mcp/tests/workspaceStdioNode.svelte.test.ts, mcp/tests/nodePrograms.test.ts |
| Tests changed | nodeProgramsLive (L1, L4, L5, L6), syntheticMcpServer.cjs, stdioApprovalList.svelte, stdioApprovalRevoke, restoreClearsNodeWorkspaces, runServerToolsNode, nodeCaps, nodeMcpPrograms |

All files keep CRLF; `git diff --check` is clean. Pre-existing untracked records under Agents/ were not touched.

## New en.ts keys
`alerts.mcpHostStdioConsent`, `alerts.mcpHostStdioConsentQuestion`, `alerts.mcpHostStdioModuleConsent`, `alerts.mcpHostStdioModuleConsentQuestion`, `utility.servers.notInstalled`, `utility.servers.notAllowed`, `utility.servers.hostBusy`. Wording is the plan's. Left for later steps: `alerts.mcpHostStdioConsentSessionHelp`, `errors.mcpHostProgramsOff`, the library/editor/remembered-programs strings.

## Gate 1 dispositions for step 2
| Item | State | Where |
|---|---|---|
| C1 (link half): one message at a time per program | met | `deliver` chain in `createNodeProgramLink`; retry keeps the number; nodePrograms.test |
| C2: N1 in workspaceStdioNode with real workspaceStdio and stubbed fetch | met | that file; runServerToolsNode M2-T3b row unchanged and passing |
| C3: A19 "while both devices use it"; limitation for a page that never used the server | noted, no code | PR body line: disabling a server on a page that never used it does not end the program another page uses |
| C7: hard-kill row without the stdin-ignoring child | met | L5 third row, `SYN_NO_CHILD=1` |
| C14: live GONE_MS about 5000 | met | L1 (`SHORT`); L4/L5 do not depend on it |
| C15: own time limits | met | approvals, list, revoke, restore-clear 10 s; start 15 s; send 30 s; stop 10 s; follow wait + 10 s |

## Security rules S1 to S7 (page side; server side as in step 1)
| Rule | State | Where |
|---|---|---|
| S1 off by default; a missing cap is off | met | `readNodeCaps`, `nodeProgramState`; nodeCaps and runnerServerTools rows |
| S2 signed-in pages only | met | every request carries `risu-auth`; `nodeProgramState` is `absent` on the runner page |
| S3 no start without a yes; restore drops all | met | `admitWorkspaceStdio`, `admitStdio`, `clearWorkspaceStdioApprovalsForRestore`; N2, C1, L4. L8 is step 3 |
| S4 no shell, five names | unchanged (server) | L6 runs real npx with difficult arguments |
| S5 secrets | met | no argument or value in any new console line or error; secret values never enter the prompt or list; see the LOGONSERVER note |
| S6 life and bounds | met | link beat/poll/gone/stop; L1, L4, L5 |
| S7 compatibility | met | desktop path gets no new await, file, hash or prompt (`isNodeProgramsPage` is synchronous); older server: 404 clears, lists nothing, caps `absent` |

## Verification
All runs through lightrun, Windows, `--maxWorkers=2`; logs in C:/Users/yoonc/AppData/Local/Temp/risu-b715/nodestdio/impl2/.

| Run | Result |
|---|---|
| 74 test files that import a changed module, 5 chunks (chunk_aa..ae, list files.txt) | 407, 261, 334 (+1 skipped), 365, 261 passed; 1 failure in my new runServerToolsNode row (mock lacked `transportKind`), fixed, file rerun 24/24 |
| nodeProgramsLive.test.ts | 10 passed, 1 skipped (SIGTERM row, Linux only); L6 ran |
| C3 and UI suites (c3.txt: mcpRegistry, mcpStdioConsent, toolDispatchRefusal, mcpImport*, mcpStdioBinRoundTrip, McpServerNodePage, RememberedPrograms, localeParity) | 165 passed, 7 failed, all 7 in localeParity (missing keys) |
| Final rerun after a last comment edit (restoreClearsNodeWorkspaces, workspaceStdioNode) | 33/33 |

### Reproducers on 66426b22a
Scratch `git archive` export with a node_modules junction (removed with rmdir), `-t "N1: |\(RR\)"`:
- `N1 ... offers the tools of a program server`: `AssertionError: expected [] to deeply equal [ 'echo' ]`
- `(RR) the restore sends one restore-clear of the MCP programs`: `AssertionError: expected [] to deeply equal [ 'page-sig' ]`

## Mutants (scratch copy impl2/mut, never the worktree; mutants.py, mutants.txt, mutant13.txt)
| Mutant | Killed by |
|---|---|
| M7 page skips restore-clear | 5 rows of restoreClearsNodeWorkspaces |
| M12 kill the root only | L2, L1, L4, L5 `process.exit` |
| M13 no exit hook in server.cjs | L5 `process.exit` |
| M18a missing cap read as on | nodeCaps row |
| M18b absent state treated as on | runnerServerTools "no field" row |
| M19 poll held all the time | 5 rows of nodePrograms |
| M20 no stale check (workspace) | N5 |
| M24a / M24b endForAll always true / false | 3 N10 rows each |
| M25 (link half) awaited ids not answered | 2 rows of nodePrograms |
| hash fix removed | nodeMcpPrograms "a hash that is not a string" |
| two messages sent at once | nodePrograms "one message at a time" |

After the runs, a process query for the synthetic program, its child and the npx package found 0.

## Choices the plan did not fix, and notes
1. Remembered list on a Node page: a module group's `ownerKey` is the module id (so RememberedPrograms.svelte works unchanged); its rows keep the server key `mod:<id>`, which revoke needs.
2. `listStdioApprovals` on a Node page rejects when the server cannot be asked (404 means no rows); the existing component shows its "list failed" line. Its text for an unreadable server file is the desktop's; step 4 may want to check that.
3. A tool call whose start was refused maps to `failed`, so mcp.ts needs no new case.
4. nodePrograms caches its dynamic `import` of nodeStorage: with two concurrent imports vitest gave one caller the unmocked module.
5. On Windows a program also receives `LOGONSERVER`: libuv adds it to every child. It is not in the plan's allow list; it holds a domain controller name, no secret. L1 allows exactly that name on Windows.
6. The fixture's child is now detached on Windows. Without that it dies with its parent by itself, and M12 cannot fail there.
7. Answered ping ids clear earlier unanswered pings in the link, so a lost early ping does not keep a poll open. Errors for awaited ids are not sent to pings (an error would count as a pong).

## For step 3 (mcp.ts)
- `admitStdio` already handles a Node page (`mod:` owners); call it only when `nodeProgramState() === 'on'`. It throws when the server cannot be asked or does not take a yes, and returns false for decline and for the restore seal.
- Module link: `createNodeProgramLink({ owners: owners.map(mod:), endForAll: () => false })`; pass `loadShell` through `spawnStdioClient` options (without options the link is not used and `close` is not reported).
- Stale client check: `link.quietFor()` and `link.check()`.

## Not run / open
- `pnpm check`, build, full suite, Linux (SIGTERM row, process-group kill with a real child), docker R-10.
- N6 module rows, N7 to N9, L7, L8, M20 (module half), M21 to M23, M26 (step 3); U tests of components and M27 through the UI (step 4). M27's engine half (revoke without log) is covered by the stdioApprovalRevoke Node rows, not run as a mutant.
- No independent review is claimed.

## After the hand-back (ticket session)
Reading the diff found one defect: a request the server refused as bad or too large stayed in the link's list of awaited requests, so the page kept a poll open for an answer that cannot come. Fixed in `nodePrograms.ts` with the row "a request the server refuses is not waited for" (`nodePrograms.test.ts`), which fails without the fix. Rerun on Windows: nodePrograms, workspaceStdioNode and nodeProgramsLive, 46 passed, 1 skipped (Linux only).
