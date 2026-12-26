STATUS: STEP 1 IMPLEMENTED (tests pass on Windows; D2/R-10, Linux and the type check not run)

# #2623 step 1 (nodestdio-impl1), sonnet-coder

## Summary
- The server part of plan step 1 is built in `C:/Projects/RisuTanium/.claude/worktrees/nodestdio` (branch claude/nodestdio, base 08cb5ba56, uncommitted). No amendment requested.
- Last run: 5 files, 221 of 221 tests pass on Windows.
- All listed mutants are killed. One (M22b, key module programs by owner) first survived; the P18 test was strengthened and it is now killed.
- Not run: docker row R-10 (no Docker run), Linux, `pnpm check` (forbidden by the brief; CI type-checks the new test files).

## Files
| File (all under the worktree) | Change |
|---|---|
| server/node/mcpProgramLaunch.cjs | new: programHash, resolveLaunch, childEnv |
| server/node/mcpPrograms.cjs | new: approvals file, grants, programs, follow/send, sweep, stopTree, exit stop |
| server/node/server.cjs | child_process and module require; wiring, start-up log lines, exit hook, limiter, body-error answer, nine routes (all beside the mcp-oauth routes); `mcpPrograms` in /api/caps |
| docker-compose.runner.yml | RISU_MCP_PROGRAMS, volume risutanium-npm-cache:/root/.npm |
| docker-compose.yml | new `environment:` with RISU_MCP_PROGRAMS |
| .github/workflows/docker-check.yml | row_10, step "R-10" between R-8 and R-4, header comment |
| src/ts/storage/tests/nodeMcpPrograms.test.ts | new: P1 to P18 |
| src/ts/process/mcp/tests/nodeProgramsLive.test.ts | new: L2, L3, C9 |
| src/ts/process/mcp/tests/fixtures/syntheticMcpServer.cjs | new fixture |
| nodeGuardedRoutes.test.ts, nodeListPrefix.test.ts | caps expectation gains `mcpPrograms: 0` (NR, per C6) |
| runnerDockerFiles.test.ts | volume and setting rows (NR, per C6) |

All files are CRLF like their neighbours. The untracked `Agents/mc/nodestdio.md` and `Agents/stages/2623/` existed before and were not touched.

## Gate 1 dispositions for step 1
| Item | State | Where |
|---|---|---|
| C1 numbers remembered themselves, bounded window | met (server half; the one-at-a-time send is the step 2 link) | `send`, `follower.seen`, SEEN_LIMIT 1024; P11 |
| C4 only a page's message and its answer count as use | met | `lastUse` set in `send` and `handleLine` answers; P13 |
| C6 changed rows NR | met (stated here) | the three changed test files |
| C8 no await from grant to spawn; restore ends starting programs | met | `start`, `restoreClear`, `end`; P5 |
| C9 caps 0 on an unreadable binding, never 500 | met | /api/caps uses `runnerWriteGuard.callerRole`; live test row |
| C10 unknown follower gets 404 gone | met | `followerOf`; P11 |
| C11 UTF-8 stream | met: bytes are split at newline and each whole line decoded | `handleOutput`; P16 |
| No unknown-member keeping | met | `writeEntries` |

## Security rules (S)
| Rule | State | Where |
|---|---|---|
| S1 off by default, `start` returns `off` before reading the request | met | `start`; only `'1'` in server.cjs; P1, L2 |
| S2 signed-in pages only, runner refused on nine routes | met | `mcpProgramsRoute` with `authBeforeBody(checkViewerKey)`; L3 |
| S3 no start without a yes; restore drops all | met | `start`, `isStanding`, `onceFor`, `restoreClear`; P2 to P5, P18. L4, L8, C1 are later steps |
| S4 no shell, five names | met | `resolveLaunch`, `spawnProgram` (`shell: false`); P6 to P8 |
| S5 secrets | met | `childEnv`; fixed codes; only `error.code` logged; P9, P10 |
| S6 life and bounds | met | `sweep`, `stopTree`, `stopAll` + `process.on('exit')`, line, queue, stdin and count limits; P11 to P16. L1, L5, L7 are later steps |
| S7 compatibility | met for step 1: file name outside the key names; `mcpPrograms` is a new caps field | C2 to C5, N6 are later steps (C5 rows updated) |
| Brief: one spawn call site behind setting and grant; hash from the spawned values | met for programs, with one note below | `spawnProgram`, called only by `start` |

Note on "one spawn call site": `stopTree` also calls the injected `spawn`, to run `taskkill.exe` with a numeric pid on Windows (the plan asks for a non-blocking taskkill, and the dependency list has no other asynchronous runner). Programs are spawned in `spawnProgram` only.

## Choices the plan did not fix (step 2 must follow the first one)
- `send` takes `message` as a JSON object, not a string; the server serialises it and adds the newline.
- `page`, `follower`, owner and program-owner strings are limited to 1024 characters (memory bound of the grants).
- A body that is too large answers 413 `{ok:false, code:'too-large'}`, any other parser error 400 `bad-request`; an unexpected handler error answers 500 `io`.
- `list` answers 500 `io` when the file cannot be read.
- A join consumes Once. A `too-many` refusal does not consume it.
- Revoke removes only the remembered entry; a This-session grant stays, as the plan's grant table says.
- R-10 puts its package in `/app/save/r10-pkg` (removed afterwards), not `/tmp`, because I infer Docker mounts a tmpfs `noexec`; it uses `npx --offline`.

## Verification
Command (through lightrun): `node node_modules/vitest/vitest.mjs run src/ts/storage/tests/nodeMcpPrograms.test.ts src/ts/process/mcp/tests/nodeProgramsLive.test.ts src/ts/storage/tests/nodeGuardedRoutes.test.ts src/ts/storage/tests/nodeListPrefix.test.ts src/ts/storage/tests/runnerDockerFiles.test.ts --maxWorkers=2`
- run1 (P and L only): 1 failed, a wrong `after` value in the new P16 queue test; fixed.
- run2: 221/221. run3 (after the last test edits): exit 0, 221/221. Logs in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/nodestdio/impl1/`.
- Also: `bash -n` on the extracted rows library ok; the three YAML files parse.
- Processes: L2 waits for the program and its child to be gone; a final process query for the synthetic program, its child and `risu-mcp` paths counted 0.

## Mutants
Harness `impl1/mutants.py`: scratch copy of server/node per mutant, selected with `RISU_NODE_SERVER_SCRIPT`; results in `impl1/mutants.txt` and `mutants2.run.log`. Unchanged control: 88/88. No worktree file was mutated.

| Mutant | Failing test (one or more) |
|---|---|
| M1 no setting check in start | P1 (two rows), L2 |
| M2 checkAuth instead of checkViewerKey | L3 refusal row |
| M3a start without grant / M3b join without grant | P2, P18 / P3, P18 |
| M4a environment out of the hash / M4b owner out of the grant key | P2, P17 / P2, P18 |
| M5 Once not consumed | P3 |
| M6a memory grants kept / M6b programs kept / M6c mod rows kept | P5 / P5 (two) / P5 |
| M8 shell: true | P6, P10 |
| M9a any name / M9b relative entries (Linux) / M9c relative entries (Windows) | P7 / P8 / P8 |
| M10a process.env / M10b every npm_config_* | P9, P10 / P9 |
| M11 log error.message | P10 |
| M14 last-page / idle / start bound / ping satisfies start bound | P13, P14 / P13 idle / P13 pings / P13 pings |
| M15 count limit / line limit | P15 / P16 line |
| M16 answers to all / forward every initialize | P12 / P12 |
| M17 drop on send / ignore n | P11, P12 / P11 |
| repeated = not higher than the highest | P11 "2 before 1" |
| M22a first owner only / M22b key modules by owner | P18 "either module" (both) |
| M23 owner prefix dropped | P18 "module id ws:x" |

M10 and M6 also name L-tests of later steps (L1, L4, L8), which do not exist yet.

## Not run / open
- R-10 and therefore D2 (CI's docker check runs it; the runner compose file change triggers it). The pre-fix failure of D2 is not demonstrated.
- Linux behaviour of the process-group kill with a real child (L1, L5 are step 2; step 1 asserts the `kill(-pid)` calls).
- `pnpm check`, build, full suite.
- readme.md, page, locales: later steps. The compose comments already point to the readme section "MCP programs", which step 4 writes.
