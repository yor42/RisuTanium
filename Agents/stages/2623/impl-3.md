STATUS: STEP 3 IMPLEMENTED (targeted tests pass on Windows except localeParity, red by design until step 4; type check, Linux and full suite not run)

# #2623 step 3 (nodestdio-impl3), sonnet-coder

## Summary
- Programs named by modules now run on a Node page with programs on. Uncommitted on 86207712b. No amendment requested.
- N7 fails on 66426b22a for the intended reason. All listed mutants are killed.
- localeParity fails 7 rows with 8 missing keys each (7 from step 2, 1 from this step).
- `pnpm check` was not run. Types were read by hand.
- Pre-existing untracked records under Agents/ were not touched. All four files are CRLF; `git diff --check` is clean.

## Files
| File | Change |
|---|---|
| src/ts/process/mcp/mcp.ts | module branch: `beginMCPActivity` reads `nodeProgramState()` only for a program address on a build that cannot start programs; `ensureMCP` takes `host`, checks a quiet program client and re-reads; new `startModuleProgram`, `moduleRefusalText`; `createMCPClient` off/on branch |
| src/lang/en.ts | `errors.mcpHostProgramsOff` |
| src/ts/process/tests/mcpStdioNode.svelte.test.ts | new: N6 (module rows), N7, N8, N9; 35 tests |
| src/ts/process/tests/mcpModuleNodeLive.svelte.test.ts | new: L7, L8 (a, b, c), one hash guard; 5 tests; `// @vitest-environment node` |

The fixture and nodeProgramsLive.test.ts were not edited (the live test has its own small `alive`/`until`).

## Dispositions and security rules
| Item | State | Where |
|---|---|---|
| C5 exit at once reads "MCP did not respond"; send after gone rejects | met | `onClose` aborts the start in `startModuleProgram`; N9 "ends at once"; M C5 |
| C12 `MCPs[url]` and `creations` read after the new await | met | `ensureMCP`; N9 "two activities at once" |
| C13 declined module yields no client, listing finishes | met | first guard of `ensureMCP`; N8 "Decline" |
| C14 live `GONE_MS` about 5000 | met | `ON` in the live test |
| S1 off by default | met | off refused before prompt or request, absent unchanged; N6, L8(a) |
| S2 signed-in pages only | met (unchanged transport and server) | link and approval requests carry `risu-auth` |
| S3 no start without a yes; restore drops all | met | `admitStdio` before `ensureMCP`; N8, L8(b), L8(c) |
| S4 no shell, five names | unchanged (server) | - |
| S5 secrets | met | new texts hold module name and command only; N9 refusal rows assert no argument or value in the message or console |
| S6 life and bounds | met | 20 s bound (timer cleared once settled), `endForAll` false, ended client dropped; N9, L7 |
| S7 compatibility | met | desktop gets no new await, hook, bound or kill; mcpStdioConsent passes unedited |

## New en.ts keys
`errors.mcpHostProgramsOff(module)`, plan wording. The refusals reuse `utility.servers.notInstalled/notAllowed/hostBusy` with the module's name, as the plan says ("used with the module's name for modules"), so no module-form keys were added.

## Choices the plan did not fix
1. The module name in refusal texts is the first owner's (the one the prompt asks through).
2. Refusals other than the three, and other start errors, keep the "Failed to parse MCP JSON" wrapper. These carry fixed codes, statuses or the program's own handshake answer, not arguments or values.
3. Setting off and an address no active module owns: no client ("not found"), no error.
4. `onClose` removes the client from the registry without destroying it: destroying removes the listeners before the link sends the error to an open call, which would then hang.
5. A client whose program ended before registration is not registered.

## Commands and results
All through lightrun, `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`; logs in C:/Users/yoonc/AppData/Local/Temp/risu-b715/nodestdio/impl3/.
- 117 files (importers of mcp.ts plus the named C3 suites and both new files; list importers.txt), 8 chunks: all passed, 2619 tests (266, 334, 319, 435, 355, 225, 388, 297).
- `src/lang`: 400 passed, 7 failed (all localeParity).

## Reproducer
`git archive 66426b22a` into impl3/base with a node_modules junction, the new unit test copied in, `-t "N7:"`: 1 failed, `Error: Failed to parse MCP JSON: Error: stdio MCPs are only supported in Local Version`. Both junctions (base, mut) were removed with rmdir.

## Mutants (scratch copy impl3/mut; mutants.py, mutants.txt, mutants3.txt)
| Mutant | Result |
|---|---|
| M20 (module) no stale check | killed, 3 rows |
| M20b capabilities read for any address | killed |
| M21 module skips `admitStdio` | killed, 15-16 unit rows and 4 live rows |
| M22 (page) only the first owner asked for approval | killed (mutated stdioApproval.ts in scratch only) |
| M23 (module) no `mod:` prefix | killed, unit and live |
| M25 (module) ended client kept | killed, 4 rows |
| M26 restore seal only for workspaces | killed (stdioApproval.ts, scratch only) |
| C12 no re-read of `MCPs[url]` | killed, 2 rows |
| C12 `creations` read before the await | survived first; the test now holds both activities inside the check, then killed |
| C5 `onClose` does not abort | killed |
| off treated as on | killed, unit and live |
| no 20 s bound; refusal text wrapped; `endForAll` true | killed |

M22's "key module programs by owner" half is server-side (step 1); the page has no such half.

Not covered by a mutant or test: the "still the one registered" identity check in `onClose`, and choice 5 (both need a timing the fake server does not produce).

## Incident (resolved)
The first passing live run left two synthetic child processes (pids 27464, 4684; created during my run, parents gone): the fixture's detached child of programs still running when the fixture server was hard-killed. I stopped them by pid. The live test now records the pids of every program it leaves running so `afterAll` stops them; a process query after later runs, including the final one, found none.

## Not run
`pnpm check`, build, full suite, Linux. No independent review is claimed.
