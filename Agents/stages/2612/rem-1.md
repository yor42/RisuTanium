BLOCKED NEEDS GRANT (tests written and verified in scratch; NOT yet in the worktree)

# #2612 remediation after Gate 2 round 1 (dispatch schedmcp-rem-1)

## Summary
- The first Edit in the worktree was denied (no write grant for this instance). I did not retry or write through the shell. The worktree is unchanged by me.
- All tests were written and run in the scratch copy `...\schedmcp\mut-r1`. Baseline green, all 22 mutants killed.
- No product source change. One brief item (T29 `console.log`) fails on unchanged code: stopped and reported below. Item 8 (`.rtb`) not done.

## Grant needed
session `f99d7e94-6f6a-5c8c-bddf-e15a63790a69`, agent `ac3d0e973cf05e4d8`, role `test-warrior`, root `C:\Projects\RisuTanium\.claude\worktrees\schedmcp`. Exact files:
- `src/ts/process/mcp/tests/unattendedServices.test.ts`
- `src/ts/process/utility/schedules/tests/nodeRunnerRun.test.ts`
- `src/ts/process/utility/schedules/tests/runServices.svelte.test.ts`
- `src/ts/process/utility/schedules/tests/scheduleToolReport.test.ts`
- `src/ts/process/utility/schedules/tests/schedExternal.test.ts`
- `src/lib/Utility/tests/UtilityScreen.services.svelte.test.ts` (new)

The finished files, with the same relative paths, are in `C:\Users\yoonc\AppData\Local\Temp\risu-b715\schedmcp\rem1-files\` (all CRLF). Either register the grant and resume this instance, or apply those files yourself. The worktree copies of the five existing files equalled the scratch base when I copied them (`diff -rq` of `src` and `server` shows only these six). `rem1-edits.py` in the same folder holds the edits to the five existing files as exact replacements.

## Items (all test names are new or extended; guards of new rules, no pre-change base)
| # | Item | File: test |
|---|---|---|
| 1 F1 | runner loop to picked servers | unattendedServices: "the loop the runner builds for a tool run > offers the picked server's tool, sends its call once ... after the pick is removed" (real `unattendedLoopFor`, `createRunServices`, `callMCPTool`) |
| 2 F2 | engine revoke | nodeRunnerRun: "a later authority read of the run turns its servers off" (pick removed; device switch off) |
| 2 F2 | reconnect | unattendedServices: T39 is now three cases (pick removed; arm unreadable; record edited) |
| 3 F3 | summary on screen | new UtilityScreen.services.svelte.test: "is shown once, under the reply that carries it" (6 turns, one with `external`) |
| 4 E1 | transport policy | runServices.svelte: "the transport policy of a picked server > reaches the route as the transport made it" |
| 5 E2 | workspace case | unattendedServices T14: begun workspace clients, real `enableMcpServer`, `addToolGrant`; refused `class`, nothing sent, no dialog |
| 6 E3 | close the notice | scheduleToolReport T33: "closing the notice empties the list ..." |
| 7 G9 | duplicate ids | runServices.svelte: "two library records with one id > give no connection" |
| 7 G11 | header cannot fit | nodeRunnerRun: "a reply whose server report cannot fit > is still delivered ..." (pads the baseline stamp seam; a synthetic size, not a reachable schedule text) |
| 7 G15 | left-out tool | unattendedServices T14: "a tool the offer left out is refused when called, with nothing sent" |
| 7 G17 | oversized member | schedExternal T28: "a member over the byte limit is unreadable ..." |
| 8 | `.rtb` round trip | NOT DONE, see below |
| T29 | `console.log` | NOT ADDED, see below |

## Possible defect (T29 with console.log)
- Adding `console.log` to T29's checked calls fails on the unchanged code: `expected 'MCP Handshake https://status.example.…' not to contain 'ZZMARKZZ'`.
- Cause: `mcplib.ts` handshake logs `console.log("MCP Handshake", this.url, ...)`. A server address with a secret in its query is printed. In the diagnostic run, the only marked `console.log` lines were these handshake lines (one per server). Legacy SSE was not exercised, so the "MCP SSE Data" line is not covered.
- The line is older than this ticket (`321b7aa16`). The Gate 2 reviewer noted it: it now also runs on the runner page, whose output `scheduleRunner.cjs` discards (the reviewer's reading; I did not check it). I left T29 as it was. A source change or a decision to accept it is yours.

## Item 8 not done
`rtbExportConversations.test.ts` has no exporter or restore rig. It mocks `getDatabase`, `alert` and `exportShell` and tests only the confirm names. A `.rtb` export and read-back would need new machinery (or another test file, which is not in my list). The round trip stays verified by reading only.

## Runs (scratch copy, Windows, shared node_modules junction, `--maxWorkers=2`)
- First run, 4 files: 117 passed, 2 failed. Failures: my wrong expected step outcome for the left-out tool (`denied`, not `refused`; corrected) and the T29 `console.log` item above (reverted).
- Final state: unattendedServices + runServices.svelte + scheduleToolReport + schedExternal: 4 files, 106/106. nodeRunnerRun + UtilityScreen.services: 2 files, 56/56.
- Mutant baseline: 13 files in 4 batches, 32 + 159 + 77 + 15 = 283/283.
- Log: `...\schedmcp\mut-r1.log`; script `mutants-r1.py`.

## Mutants (scratch only)
| Mutant | Result | Killed by |
|---|---|---|
| G1, G2, G3 | killed | F1 loop test |
| G4, G5 | killed | nodeRunnerRun revoke cases |
| G6 | killed | T39 unreadable arm |
| G7 | killed | T39 record edited |
| G8 | killed | transport policy |
| G9 | killed | duplicate ids |
| G10 | killed | existing T26 |
| G11 | killed | cannot-fit reply |
| G12 | killed | screen test |
| W1, W2, W3 (turn id of index-1, index-2, index+2) | killed | screen test |
| G13 | killed | close the notice |
| G14 | killed | T39 (3 cases) |
| G15 | killed | left-out tool |
| G16 | killed | existing T31 |
| G17 | killed | oversized member |
| G18 | killed | existing T18 |
| X12 (unattended call with a workspace falls to workspace policy) | killed | T14 workspace case; a separate run shows the failure is `expected 1 to be +0` sends, so the saved "always" really would send it |

## Limits
- Mocked servers, byte store and capability read; nothing shows real-server or real-browser behaviour.
- No type check, build or full suite (not allowed here). The new tests have not been type-checked.
- Tests ran only in the scratch copy. After they are in the worktree, rerun the six files there.
- The scratch `node_modules` junction is already removed (`rmdir` on the junction); shared modules are intact. `mut-r1` can be deleted.
