STATUS: STEP 4 IMPLEMENTED (tests pass on Windows except the rows that wait for the translator and one environment failure; type check, Linux and full suite not run)

# #2623 step 4 (nodestdio-impl4), sonnet-coder

## Summary
- Screens, the remaining English texts, the readme and both wiki pages are done, uncommitted on 1fba0181a. No amendment requested. No locale other than en.ts was touched.
- Red until the translator is done: localeParity (7 rows, 14 missing keys each) and one row in the new `stdioConsentPrompt.svelte.test.ts` (stops at `cn mcpHostStdioConsentQuestion`, undefined).
- U1 fails on 66426b22a for the intended reason. All mutants are killed.
- All changed files are CRLF, `git diff --check` is clean, both scratch junctions were removed with rmdir. The worktree was clean at the start of this step.

## Files
| File (under C:/Projects/RisuTanium/.claude/worktrees/nodestdio) | Change |
|---|---|
| src/lib/Utility/nodeProgramState.svelte.ts | new: `createNodeProgramStateView()`, `absent` until known, no read off a Node page |
| src/lib/Utility/McpServerLibrary.svelte, McpServerSheet.svelte, McpServerEditor.svelte, WorkspaceServers.svelte | show and label by the state |
| src/lib/Utility/mcpServerRows.ts | comments only (the meaning of `desktop` is now "programs run for this page") |
| src/lib/Others/StdioConsentPrompt.svelte | Node "This session" help on a Node page |
| src/lib/Setting/Pages/Advanced/RememberedPrograms.svelte | `helpHost` on a Node page |
| src/lang/en.ts | 6 keys |
| server/node/readme.md | two variables, volume sentence, section "MCP programs" |
| docs/wiki/Utility-Mode.md, Modules.md | rows, lists, starters, approvals, module sentence |
| Tests new | src/lib/Utility/tests/nodeProgramState.svelte.test.ts, src/lib/Others/tests/stdioConsentPrompt.svelte.test.ts |
| Tests changed | McpServerNodePage, stdioApprovalList, RememberedPrograms |

The other test files in the write list needed no change; existing desktop, Android and no-field expectations are unchanged.

## UI states
| State | Met | Where |
|---|---|---|
| on: program records, type choice, Filesystem starter, no "Desktop app only" | met | the four components (`hostRuns`) |
| on: host folder label and rights note | met | library starter; editor `programRightsNoteHost` |
| on: "Ask again" | met | WorkspaceServers `canAskAgain` |
| off: hidden plus one muted line naming the setting | met | library `server-programs-off` |
| absent, unreadable, failed or pending read: hidden, no line | met | same guards |
| records never written by showing or hiding | met | before/after comparison in the tests |
| desktop and Android unchanged | met by construction: every new branch needs a Node page (`libraryOnNodePage` / `isNodeProgramsPage`) | existing suites pass |
| no secret value shown | met | stdioApprovalList Node rows |
| theme colours only | met | the new line uses `text-textcolor2`; styles.css untouched |

impl-2 choices: (1) module rows in "Remembered programs" work unchanged; (2) the unreadable-file text ("...it's kept as it is and can't be changed here") still fits a list kept on the host: Revoke answers 409 there. A list that cannot be fetched shows the existing "Remembered programs couldn't be shown." No change to either.

## Keys for the translator (all #2623 keys missing in the 7 locales, per localeParity)
| Key | Parameters | Where the user sees it |
|---|---|---|
| alerts.mcpHostStdioConsent | (server, workspace), both already quoted | first line of the "Start a program?" prompt, workspace server, Node page |
| alerts.mcpHostStdioConsentQuestion | none; no blank line allowed | question of that prompt |
| alerts.mcpHostStdioModuleConsent | (moduleName), quoted | first line of the prompt, module program |
| alerts.mcpHostStdioModuleConsentQuestion | none; no blank line allowed | question of that prompt |
| alerts.mcpHostStdioConsentSessionHelp | none | help line under the "This session" button, Node page |
| errors.mcpHostProgramsOff | (module); keep `RISU_MCP_PROGRAMS=1` | error that ends a send when a module program needs a host that runs none |
| utility.servers.notInstalled | (server, program) | notice on a reply; error for a module (server = module name) |
| utility.servers.notAllowed | (server); keep node, npm, npx, uvx, docker | same |
| utility.servers.hostBusy | (server); number 16 | same |
| utility.servers.page.programsOff | none; keep `RISU_MCP_PROGRAMS=1` | muted line at the top of the server library, Node page with the setting off |
| utility.servers.page.folderLabelHost | none | label of the folder field of the Filesystem starter |
| utility.servers.page.folderRightsNoteHost | none | note under that field |
| utility.servers.editor.programRightsNoteHost | none; same text as the row above | note in the server editor, type Program |
| utility.rememberedPrograms.helpHost | none | help text of Settings, Advanced, "Remembered programs", Node page |

All English wording is the plan's; no sentence was found wrong against the code.

## Readme and wiki claims and their source
| Claim | Source (server/node unless said) |
|---|---|
| only `1` turns it on; restart; two start-up log lines | server.cjs, `MCP_PROGRAMS_ENABLED` and the lines after it |
| signed-in pages only, runner refused | server.cjs `mcpProgramsRoute` with `checkViewerKey` |
| five names, PATH lookup, npm/npx next to Node, no shell | mcpProgramLaunch.cjs `resolveLaunch`; mcpPrograms.cjs `spawnProgram` |
| cwd home or temp, stderr discarded | `spawnProgram` |
| yes bound to command, arguments, environment, owner; proves no button press | mcpPrograms.cjs `start`, head comment |
| file name and content, not served, renamed when unreadable | mcpPrograms.cjs `approve`, `setAside`, `writeEntries`; file name is not whole hex |
| restore clears all and ends programs | `restoreClear`; page `clearWorkspaceStdioApprovalsForRestore` |
| This session ends with reload or server restart | in-memory `session` map keyed by page id |
| 2 min, 30 min, start bound, 16 programs, 16 MiB line | `sweep`, `evictable`, `start`, `handleOutput` |
| shared by workspace, or by module program hash | `programKey` |
| about 10 s, library left out, module send errors | stdioSpawn ping loop (plan "Slow first download"), mcp.ts module path |
| environment list; what is not passed on; DISPLAY, WAYLAND_DISPLAY (C16) | mcpProgramLaunch.cjs `ALL_NAMES`, `POSIX_NAMES`, `WINDOWS_NAMES`, `childEnv` |
| Docker: node/npm/npx only, root, both compose files pass the variable | Dockerfile (node:24-slim, no USER), both compose files |
| read-only apart from save, runner profile, npm cache, /tmp, shared memory | docker-compose.runner.yml |
| no init in the plain container, tini in the runner | Dockerfile `CMD`/`ENTRYPOINT`; defunct entries are inferred, not run |
| hard kill and grandchild limits | `stopTree`, `stopAll`; plan's known limitations |

Correction to the plan: it says only `save`, `/tmp` and npm's cache are writable in the runner container. The compose file also mounts the runner profile as a writable volume, so the readme names it.

## Commands and results
All through lightrun, `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`; logs in C:/Users/yoonc/AppData/Local/Temp/risu-b715/nodestdio/impl4/.
- 98 files (run.txt: importers of the changed components, eager/lazy graph tests, the stdio suites, the new files), 4 chunks: aa 30 files / 294 passed; ab 713 passed, 1 failed (the translator row); ac 385 passed, 23 skipped, 1 failed test and 1 failed suite; ad 8 files / 85 passed.
  - ac failed test: a fixture error of mine in stdioApprovalList (the fake revoke removed a row for an unknown owner). Fixed.
  - ac failed suite: src/styles/tests/packBase.svelte.test.ts, `Cannot find module '@tailwindcss/oxide'` in this worktree's node_modules. Environment, unrelated to this change; not run.
- After the fix, `stdioApprovalList.svelte.test.ts src/lang`: 418 passed, 7 failed (all localeParity).

## Reproducer (U1)
`git archive 66426b22a` into impl4/base with a node_modules junction, the new McpServerNodePage test copied in, `-t "\(RR\)"`:
`(RR) the library shows the program record, the type and the starter...` fails with `AssertionError: expected [ 'Docs' ] to deeply equal [ 'Docs', 'Local files' ]`.

## Mutants (scratch copy impl4/mut; mutants.py, mutants.txt)
| Mutant | Killed by |
|---|---|
| M27 revoke without log, through the UI | "Revoke in the section asks the server, then writes one revoked entry" |
| off treated as on | off-state page row; state test |
| absent treated as off (state) | 3 hidden-without-line rows |
| absent shows the muted line (library) | 5 rows |
| Node help on the desktop | stdioConsentDialog help row; "elsewhere" row |
| Node help never | Node "This session" row |
| host help in the app | RememberedPrograms C12 |
| Ask again desktop only; run label desktop only | workspace "Ask again" row |
| type choice hidden on host | editor row |
| sheet keeps "Desktop app only" | sheet row |

(The translator row also shows as failed in the two help mutants' output; the listed rows fail on their own.)

## Notes for review and the PR
- Rare case, one PR-body line at most: C9 answers `mcpPrograms: 0` when the runner binding cannot be read, so the library line then names the setting although it may be on.
- ScheduleRunServices.svelte also imports mcpServerRows; its use (server LAN only) is unaffected.

## Not run
`pnpm check`, build, full suite, Linux, a browser or device look at the screens. No independent review is claimed.
