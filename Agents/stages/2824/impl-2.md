STATUS: PARTIAL (stage 2 of #2824; code and tests written and passing, mutant table not done)

# Stage 2 progress, for a fresh coder

Worktree C:/Projects/RisuTanium/.claude/worktrees/runneroauth, branch claude/runneroauth, HEAD 3c7df9af4 (stage 1). No git writes made. Plan: Agents/stages/2824/PLAN.md; Agents/stages/2824/G1-DISPOSITIONS.md wins. All my changes are uncommitted in the worktree. No mutated or half-edited file is in the worktree: mutants were only ever written to scratch copies.
Scratch folder S = C:/Users/yoonc/AppData/Local/Temp/risu-b715/runneroauth/.

## Files (all CRLF)
Changed: src/ts/bootstrap.ts, src/ts/drive/rtbExportEntry.ts, src/ts/process/mcp/library/mcpOAuthStore.ts, src/ts/process/mcp/libraryTransport.ts, src/ts/storage/nodeStorage.ts, and tests rtbExportEntry.test.ts, gateBypassInventory.test.ts, nodeCaps.test.ts, store2/ffPrepare.test.ts.
New: src/ts/process/mcp/library/mcpOAuthNode.ts, library/tests/mcpOAuthNode.svelte.test.ts, library/tests/mcpOAuthNodeBoot.test.ts, src/ts/storage/tests/nodeOAuthScheduled.test.ts.
oauthFakeProvider.ts was allowed but not needed.
nodeOAuthRoundTrip.test.ts and mcpOAuthStore.svelte.test.ts are unedited.

## Checklist (brief points)
1. Done. runRefresh reads nodeTokensAvailable() before the slot reads; server path refreshThroughServer; direct path unchanged; runner without the route returns retry and sends nothing.
2. Done. adoptSlot(entryId, binding, sent, value): runner check, synchronous compare with connectionKeyForUi, writeOAuthSlotValue. Empty-slot repair through copyNodeTokens (a sealed, unreadable slot value is skipped, not sent as empty). dead clears only the sent value.
3. Done. FAIL_RETRY has retry: true; attended texts and behaviour unchanged.
4. Done. fromRefresh = minted; renew passes stale.
5. Done. forgetNodeTokens in the unscoped invalidation listener with keepAt = live binding at, and after completeSignIn with (at, true).
6. Done. copyNodeTokens(limitMs, sweep): bootstrap passes (10_000, true) after saveDb(), not awaited, Node and not runner; rtb export passes (3_000, false). Sweep only when no record was skipped. Never rejects.
7. Done. NodeCaps.mcpTokens parsed as === 1, with a nodeCaps row.
8. By construction: tokens only in POST bodies, nothing logged; Tauri returns before any request. Not separately tested beyond P7/P8/E4 Tauri rows.
9. Tests written: P1-P5, P7, P8 (mcpOAuthNode.svelte.test.ts), P9 (gate test), P10 and E4 live deps (rtbExportEntry.test.ts), E4 boot (mcpOAuthNodeBoot.test.ts), E4 caps (nodeCaps), F1 (ffPrepare), E2 (nodeOAuthScheduled). P6 is the existing unedited tests.
10. NOT DONE (see below).

## One departure to report (within allowed files)
The plan says nodeTokensAvailable() uses nodeLibraryCaps(). It does not. That made the unedited nodeOAuthRoundTrip fail with an 'appOnly' notice: the fire-and-forget forget after a sign-in ran a second concurrent dynamic import of the vitest-mocked platform module beside the listing's, and vitest then answered with the real platform.ts ("window is not defined", nodeLibraryCaps returns null). Confirmed by instrumentation in a scratch copy, and by the test passing with that forget call commented out. Fix: mcpOAuthNode.ts imports isNodeServer/isTauri statically from platform, keeps nodeStorage lazy, and answers caps.libraryProxy && caps.mcpTokens === true. No production failure is implied; it is a test-runtime effect.

## Tests on the current tree
All runs: node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2
- S/s2-guards.log: exit 1 only because of one unhandled EnvironmentTeardownError ("Closing rpc while onUserConsoleLog was pending", bootstrap.characterIds.test.ts). 82 files passed, 1220 tests passed. Files: nodeOAuthRoundTrip, nodeOAuthScheduled, process/mcp/library/tests, libraryTransport, mcpWriterInventory, oauthRefreshLog, oauthSignInLog, toolAuthorizeOAuthSignOut, gateBypassInventory, utility/tests/runServer*, schedules/tests/runServices, lib/Utility/tests/McpServer*, nodeMcpTokens, nodeCaps, ffPrepare, drive/tests/rtb/rtbExport*, src/ts/bootstrap*, nodeRunnerBackstop, nodeRunnerToolKeys, nodeRoutesUnchanged.
- Rerun of src/ts/bootstrap alone (S/s2-boot.log): exit 0, 34 files, 310 tests, no error. characterIds alone: exit 0, 22 tests. So the teardown error did not recur.
- ONE TEST WAS ADDED AFTER THOSE RUNS AND HAS NOT BEEN RUN: in mcpOAuthNode.svelte.test.ts, "a sealed value this page cannot read is not sent as an empty slot, and stops the sweep".
- No pnpm check, build or full suite (CI does them).

## E2 base failure (done, as the plan expects)
Scratch copy S/base = git archive of 98adb4fd9 plus the new E2 test and oauthFakeProvider.ts, node_modules as a junction. Log S/s2-base-e2.log: exit 1, 1 failed: the second page's current() is {fail:'auth-required'}, expected {token:'ACCESS-2'}. Diagnostic (S/s2-base-e2-diag.log, extra print in the scratch copy only): slot "" and the provider received ["REFRESH-1","REFRESH-1"]. So invalid_grant and a cleared slot.

## Mutants
No result yet. Script S/mutants2.mjs (about 43 mutants, names as arguments to run a subset; copies the worktree src into S/cur, one mutant at a time). The first batch of 12 gave only INVALID: "There was an error when mocking a module" for every run of mcpOAuthNode.svelte in S/cur (S/mutants2-a.log). That says nothing about killed or survived. The cause is not yet found. The same test file passes in the worktree. First check: run that test unmutated in S/cur and read the full error. S/cur has src, server, patches, util, the config files and a node_modules junction; stage 1's mutants.mjs (which worked) used S/m with the same kind of junction.

## Open notes for the report
- On the server path, renew can join a flight that current() started without `stale`; it would then get the server's cached token once. Needs a narrow overlap; not changed.
- Not verified: a real provider, a real browser with several pages.

## Next steps
1. Run mcpOAuthNode.svelte.test.ts in the worktree (the added sealed-value test).
2. Get an unmutated baseline passing in S/cur, then run S/mutants2.mjs in batches of about 8 to 12 (each call under 10 minutes) or in the background; collect the table (mutant, killing test).
3. Run the brief's guard set once more if any app code changed.
4. Remove the junctions S/base/node_modules and S/cur/node_modules as links only (PowerShell: (Get-Item <path>).Delete()); also S/m/node_modules if present.
5. Write the report to S/s2-result.md (status, checklist 1-10, files, commands with exit codes and counts, E2 base failure, mutant table, departure above, left out or assumed) and hand back three lines.

## Processes and incidents
No process of mine is running (all runs were foreground calls that returned). The mutants batch finished by itself.
