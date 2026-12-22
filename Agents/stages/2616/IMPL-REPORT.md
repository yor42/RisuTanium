STATUS: done (with the deviations and CI-owed rows below)

# W1b (#2616) implementation report

Worktree `C:\Projects\RisuAI\.claude\worktrees\nodew1b`, base origin/main 78caf19b7. No git state change was made. All edited files are CRLF with no bare LF (checked by byte count).

## Files changed

| File | Change | Lines |
|---|---|---|
| server/node/workspaceState.cjs | new: `checkWorkspaceRoot`, `prepareWorkspaceRoot`, `createWorkspaceState`, `STATE_NAME` | 464 |
| server/node/server.cjs | requires, module-load wiring, `workspaceRouteLimiter`, caps flag, 14 routes, start sweep | +226 / -2 |
| server/node/readme.md | 4 env vars, "Assistant workspaces" section (D1 wording, 4 MiB note, probe-leftover note) | +15 |
| src/ts/storage/tests/nodeWorkspaceRoot.test.ts | new: W1-T15 tables, W1b-P, W1-T8, T8d, T8w, T8u | 425 |
| src/ts/storage/tests/nodeWorkspaceRoutes.test.ts | new: state unit (S1-S5, T17u), wire, A, B, T5r..T9r, T10, T11, T16, T17r, L | 775 |
| src/ts/storage/tests/nodeGuardedRoutes.test.ts, nodeListPrefix.test.ts | caps equality gains `workspace: 1` | 1 each |

`workspaceFs.cjs` is untouched.

## Applied from the spec

- E1 (D: row uses save under D:), E2 (drive roots resolve to themselves), E3 (the `.native` realpath is a read-only check, no row), E4 (A3 seam: A differs from root, once-only count for `root`), E5 (T16 on its own fixture, no `clearKeys`, `{off:0}`), E6 (first branch always `inside-save`, `save` = ancestor).
- A1 junk/row rule and text encode, A2 never-throw, A3 one realpath, A4 serial chain survives a rejection, A5 dir fsync logged once for EISDIR/EPERM/EINVAL, A6 4 MiB bounded read.
- Limiter before auth on all 14 routes. Caps flag only with a passed root. `fs/*` returns 404 `workspace-unavailable` on a refused root; switch routes answer at any root state. The runner key reaches `fs/*` only.

## Deviations and decisions the plan left open

1. Response shapes (the plan's PROPOSED P-1; W2a must read them):
   - `fs/bound` answers `{ok:true, on:[...], epochs:{...}}`.
   - PUT switch answers `{ok:true, on}`. DELETE answers `{ok:true, folder}`. restore-clear answers `{ok:true, off}`.
   - An engine refusal answers `{ok:false, code}`, 400 for `invalid`, else 409.
   - GET answers `{root:false, folders:[{id,on:true}]}` (exact) or `{root:true, maxBytes, maxFiles, folders, unknown}`.
2. The `fs/*` routes sit at `/api/workspace/fs/<op>`. The plan wrote `fs/<op>`.
3. The `unreadable` reason strings and log wording are mine (the plan fixed only the epoch line and the dir-sync line).
4. The sweep call is placed after the empty-password warning and before `const port` (it is before `getHttpsOptions()` and listen; the plan said "before getHttpsOptions").
5. The "native realpath dropped" part of mutant 69 has no row (E3: read-only check). The fold-dropped half is killed by W1-T15 and W1-T8w.
6. W1-T11 passes the `__workspace-state.json` and `__workspaces` names as present in `save` and checks only that `/api/list` and `/api/list-prefix` answers do not contain the word "workspace". I did not assert `.bin` export content. This is a guard, not a reproducer.

## Environment issue (not a code defect)

The shared `node_modules` junction holds svelte 5.57.3. The worktree's `vite.config.ts` plugin (`patches/svelte-5.61.1/plugin.mjs`) throws on that version, so `node node_modules/vitest/vitest.mjs run <file>` fails before any test with the "risu-svelte-proxy-patch: installed svelte 5.57.3 ... the patch was made for 5.61.1" error. I ran every test with a scratch config outside the repo (`C:\Users\yor42\AppData\Local\Temp\risu-b715\nodew1b\scratch\vitest.node.config.mjs`: root = the worktree, alias `src`, no plugins). Server tests need no Svelte. `nodeLiveServer.test.ts` imports `.svelte.ts` modules and cannot run under that config; it is CI-owed.

## Verification

Command shape: `node node_modules/vitest/vitest.mjs run --config <scratch config> <files>` from the worktree.

- `nodeWorkspaceRoot.test.ts`: 27 passed, 1 skipped (T8u, POSIX only).
- `nodeWorkspaceRoutes.test.ts`: 50 passed.
- `nodeGuardedRoutes.test.ts` + `nodeListPrefix.test.ts`: 115 passed.
- One combined run of those plus `nodeWorkspaceEngine`, `nodeServerFixture`, `nodeServerRoutes`, `nodeRoutesUnchanged`, `nodeScheduleRoutes`, `nodeScheduleRunnerRoutes`, `nodeFileNameHex`, `nodeBodyBeforeAuth` and `nodeScheduleSignals`: 393 passed, 9 skipped. The 14th file, `nodeLiveServer`, failed to load (`$state is not defined` under the plugin-less config).
- Scoped type check (scratch tsconfig including the two new test files, `types:["node"]`): no error in my files. The only errors are 2 in `src/ts/process/memory/measureFlag.ts` (`import.meta.env`), caused by dropping `vite/client` from the scratch types. The full `tsc -p .` and `pnpm check` were not run.
- Not run: the other ~70 test files that load `server.cjs` (full suite is CI's).

## Red-before-green (critical rows)

Each mutant was applied to my own new code with a scratch script, the named test file run, then the file restored from its original bytes. Restore check: SHA-256 of `workspaceState.cjs` and `server.cjs` equal before and after all mutants (`scratch\hashes-before.txt`).

| Mutant | Change | Failing rows (result) |
|---|---|---|
| M1 literal savePath | `normalize(savePath)` | W1-T15 L-S; W1-T8 symlinked save: red |
| M2 literal distPath | `normalize(distPath)` | W1-T15 L-D; W1-T8d: red |
| M3 literal codeDir | `normalize(codeDir)` | W1-T15 L-C: red |
| M4 non-ENOENT as missing | first catch lets it through | W1-T15 error rows; plain-Error row; W1b-P A2: red (3) |
| M5 dangling link joined | `if (false)` for the entry check | W1-T15 dangling rows: red |
| M14 no trailing-separator trim | trim loop off | W1-T15 trailing row: red |
| M12 caps flag unconditional | `{workspace:1}` always | W1-T8 rows (4 failures): red |
| M6 memory before the write | rows assigned before the temp opens | W1b-S2 (open/write/fsync/rename, 4), load-mint rows (2) and the "epochs never ahead of the write" row: red (7 total) |
| M8 dropRow writes without a row | drop the `!hasRow` guard | W1b-S4: red |
| M13 MC-350 unreadable overwritten | `switchOn` skips the unreadable check | W1b-S1 unreadable table (all load classes): red (10 total) |
| M9 `fs/*` on the viewer key | runner key refused | W1-T10: red |
| M10 refused root not 404 | engine check removed | W1-T16: red |
| M11 turn-on allowed with a refused root | the 409 `root-refused` check removed | W1-T16: red |
| M16 limiter missing on DELETE | limiter dropped from one route | W1b-L: red |

Not run: the remaining plan mutants (a full sweep is the later agent's job). Rows for the load-mint "epoch answered only after its write" share M6.

## CI-owed rows (never run as passed here)

- W1-T8u (chmod 0o555 root; POSIX, non-root only): skipped on this Windows host.
- Linux rows of W1-T8 where a directory symlink is created with the POSIX type (here a junction was used on Windows); the same rows run as junctions on this host and passed, but the POSIX symlink path is unproven.
- `nodeLiveServer.test.ts` (needs the Svelte plugin).
- W1-T8w ran here (win32) and is skipped on Linux CI by design.
- Case-insensitive Linux mounts and bind-mount ownership are design risks with no test.

## Open issues

- The `svelte` mismatch in the shared `node_modules` junction blocks `pnpm`/default vitest runs from this worktree. Not caused by this change.
- A5: only the codes in `DIR_SYNC_UNSUPPORTED` are warn-once; other codes log on every write, as specified.
- `restore-clear` with `checkViewerKey` answers 500 `schedule-runner-io` on a binding I/O error (inherited P-7 behaviour, unchanged).

## Final status check

`git -C C:\Projects\RisuAI status --short` (the main checkout) shows none of my files; a grep over its output for `workspace`, `nodeGuardedRoutes`, `nodeListPrefix`, `server/node` and `storage/tests` returned nothing. In the worktree the status is: M readme.md, M server.cjs, M nodeGuardedRoutes.test.ts, M nodeListPrefix.test.ts, ?? workspaceState.cjs, ?? nodeWorkspaceRoot.test.ts, ?? nodeWorkspaceRoutes.test.ts, as intended.
