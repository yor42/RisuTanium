# Stage handoff: W1b (#2616, stage of #2457)

**Delivered:** branch `claude/nodew1b` off `origin/main` `78caf19b7` (S3b-1a, PR #2739). The workspace server routes, the switch state file with epochs, root rules on real paths, the caps flag, the limiter and the operator docs. The feature stays dark until S4b (MC-14217): no page code calls these routes yet (W2a, W2b).

## Changed files
- `server/node/workspaceState.cjs` (new): `checkWorkspaceRoot` (pure, injected fs/realpath/lstat/platform/path) and the switch state store for `save/__workspace-state.json` (`{v:1, on:{<uuid>:{at, epoch}}}`), with epochs minted from injected `randomBytes`.
- `server/node/server.cjs`: root check before and after `mkdir` plus probe, engine wiring (`isOn` from state), `sweepAtStart` before listen with a passed root only, the `/api/workspace/*` routes (DESIGN.md section 2 W1b table), runner key 403 on the four page routes, `fs/*` 404 and PUT on 409 `root-refused` with a refused root, `workspaceRouteLimiter`, caps `workspace: 1` only with a passed root, env `RISU_WORKSPACE_ROOT`, `RISU_WORKSPACE_MAX_BYTES`, `RISU_WORKSPACE_MAX_FILES`, `RISU_WORKSPACE_RATE_LIMIT_MAX`.
- `server/node/readme.md`: operator docs (root, rules on resolved paths, bind-mount ownership, caps).
- Tests: `nodeWorkspaceRoot.test.ts`, `nodeWorkspaceRoutes.test.ts` (new); caps equality in `nodeGuardedRoutes.test.ts`, `nodeListPrefix.test.ts`.

## Decisions
- Designer resolutions P-1..P-9 (`PLAN.md` Open items), all accepted at Gate 1 r1, P-2/P-4/P-5 with amendments. W2a must parse the P-1 wire: `root` = `node-workspace:<uuid>`; 200 ok, 400 `invalid`, 409 other engine codes as `{ok:false, code}`; 404 `workspace-unavailable` on `fs/*` with a refused root. P-2: the switch write commits at the rename; dir fsync is best effort (warn once where unsupported).
- Maintainer (2026-12-23, AskUserQuestion): include the two P-8/P-9 pinning rows in this PR. No MC entry needed (block MC-15380..15389 unused).

## Gates
Plan `PLAN.md` + addendum `PLAN-r2.md` (designer). Gate 1 r1 [REJECT] (`g1-r1.md`: S1 literal dist/code-dir compare had no killing row), r2 [EDITORIAL] (`g1-r2.md`, E1-E6 applied by the coder). Gate 2 r1 [EDITORIAL] (`g2-r1.md`, opus-reviewer, 78 mutants: 72 killed, 2 equivalent, 4 test gaps on non-critical edges), remediation `REMED-G2R1.md`, Gate 2 r2 [PASS] (`g2-r2.md`); P-8/P-9 rows `REMED-P8P9.md`, Gate 2 r3 [PASS] (`g2-r3.md`, each row red under its own mutant alone).

## Evidence
Coder red-before-green on 14 critical mutants (`IMPL-REPORT.md`); reviewer sweep in a scratch copy (`g2-r1.md`); remediation rows red under R3, P67b, R1, R4, R5. Local runs used a plugin-less scratch vitest config because the shared `node_modules` holds svelte 5.57.3 while the repo plugin pins 5.61.1 (environment, not this change).

## CI-owed (never claimed as passed here)
- W1-T8u (`chmod 0o555` root, POSIX non-root).
- POSIX directory-symlink paths of W1-T8 "save is a link" and W1-T8d (junctions here).
- The Linux run of both new files (`path.posix`, glibc `realpath`, exact-case compare).
- `nodeLiveServer.test.ts` and the other server-spawning test files, which now start with a default root under their temp `workDir`.
- `pnpm check` (not run locally).

## Known limitations (PR body)
- W1-T11 `.bin` part dropped: exports stream only even-length hex keys, and neither workspace name is hex (`g2-r1.md` E5).
- DELETE and PUT on for the same id can interleave between the state queue and the engine queue; fails closed, and the page serialises its calls (W2).
- A crash before the directory entry is durable can lose the last switch write; fails closed (off, no epoch).

## For the next stages
- S3b-1b (#2608): read epochs from `POST /api/workspace/fs/bound` (`{ok:true, on:[...], epochs:{<uuid>:hex}}`); `epochs` holds only ids with a saved epoch.
- W2a: parse the P-1 wire and P-8 (`files:null` on a failed usage; on ids without a folder listed with zero counts); W2b reads DELETE `folder` as `removed` or `kept` (P-9).
- `server.cjs` serial order continues with M1 #2619, S3b-2 #2609, S3b-1b #2608.
