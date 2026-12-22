STATUS: PLAN READY

# W1b (#2616) plan: workspace routes, switch state with epochs, root rules, caps, limiter, docs

Designer, r1. Base `claude/nodew1b` = origin/main `78caf19b7` (reads only, under `C:\Projects\RisuAI\.claude\worktrees\nodew1b`). Binding spec: `Agents/stages/2457/DESIGN.md` r7 section 2 "W1b" (lines 144-163), I5/I14/I15/I16, WF11-WF15, A6/A7/A9/A10/A15, W1-T5..T17 rows, mutant rows for W1-T6..T17. "Design §2" below means that section. `S/` = `server/node/`, `T/` = `src/ts/storage/tests/`.

## Summary

- New `S/workspaceState.cjs`: pure `checkWorkspaceRoot`, a `prepareWorkspaceRoot` sequence (check, mkdir, recheck, probe) with injected seams, and `createWorkspaceState` (switch file `save/__workspace-state.json`, epochs R-1, serialised mutations, memory advances only at the rename).
- `S/server.cjs`: wiring at module load, `sweepAtStart` before listen, 14 routes under `/api/workspace`, `workspaceRouteLimiter`, caps `workspace:1` only with a passed root. W1a's engine contract is unchanged.
- `S/readme.md`: three env vars, the root rules, the switch file and bind-mount notes.
- Tests: two new files (root, routes + state unit) and the two exact-equality caps tests. No row is a base-demonstrated regression reproducer (all new rules); red evidence is a named mutant, DESIGNED, NOT DEMONSTRATED.
- No en.ts or locale keys (server only; log lines are not localised). No product questions are open. The wire details the design leaves open are listed as PROPOSED under Open items for Gate 1 and W2a.
- Size: about 340-450 prod / 650-850 test. That is above the design's 260-390 / 420-600, because of the wire table and the state unit (see Risks).

## Requirements and scope

In: everything in design §2 "W1b" bullets Root, Root availability, State, Layout, the route table and the paragraph after it; issue #2616 body; R-1 (`Agents/stages/2454/PLAN-S3b-S4a.md:336`). Out: page side (W2a/W2b), M1 `/proxy-library`, any `workspaceFs.cjs` change, S3b-1b epoch readers.

Gate 1 r3 non-blocking items, decided here as the design asks (`DESIGN.md:39`):
- `workspaceState:1` cap: NOT APPLIED. Nothing consumes it. `restore-clear` already tells "no W1b" (404) from "refused root" (2xx).
- Restart note in the refused-root log line: APPLIED. The one log line names the rule and the cause, and says to fix `RISU_WORKSPACE_ROOT` and restart.
- NFC compare before `not-exact`: NOT APPLIED to root rules. W1a's `checkReal` already NFC-folds for `not-exact` (`S/workspaceFs.cjs:252-260`). NFC folding under the allow rule would only accept more variants.

## Approach and stages

One PR, one coder, in this order.

**1. `S/workspaceState.cjs` (new, CommonJS, `'use strict'`, no `require('fs')`; every seam injected).** Exports `checkWorkspaceRoot`, `prepareWorkspaceRoot`, `createWorkspaceState`, `STATE_NAME`.
- `checkWorkspaceRoot({root, savePath, distPath, codeDir, platform, path, realpath, lstat})` → `{ok:true}` or `{ok:false, rule, cause}`; it never throws (the body sits in try/catch → `rule:'resolve'`). `real(p)`:
  - `realpath(p)`. On `ENOENT`: `lstat(p)`. An entry found means a dangling link, which is refused. `ENOENT` again recurses on `path.dirname(p)` and joins the basename. Reaching the filesystem root still missing is refused.
  - Any other error code from either call is refused (`EACCES`, `ELOOP`, `ENOTDIR`, `EISDIR`, `EPERM`, ...).
- Compare: `path.normalize`; trim trailing separators unless `path.parse(p).root === p`; fold with `toLowerCase()` on `win32` and `darwin`. `inside(a,b)` = `a !== b && a.startsWith(b.endsWith(sep) ? b : b + sep)`. Rules exactly as design §2 Root and I15:
  - `same(R,S) || inside(R,S)`: pass only if `same(R, join(S,'__workspaces'))`.
  - Otherwise refuse if R equals, lies inside, or is an ancestor of S, D or C.
  - `rule` is one of `resolve`, `inside-save`, `save`, `dist`, `code`.
- `prepareWorkspaceRoot({...check seams, mkdirSync, openSync, closeSync, unlinkSync, randomBytes, log})` → `{ok:true, realRoot}` or `{ok:false}`. Order:
  1. Check, then `mkdirSync(root,{recursive:true})`.
  2. Check again on `realpath(root)` (seams re-resolved), then `realRoot = realpath(root)`.
  3. Probe `join(realRoot, '.rt-probe-'+hex16)`: open `wx`, close, unlink.
  - Any failure after the first check (mkdir, recheck, probe open or unlink) refuses the same way. Exactly one log line: `Workspace root refused (<rule>): <cause>. Fix RISU_WORKSPACE_ROOT and restart the server; the server runs without the workspace.`
  - A refusal before mkdir calls no mkdir. The probe-fail rule (PROPOSED P-4) makes W1-T8's "unwritable" row consistent with the risk row "root probe logs it".
- `createWorkspaceState({fs, saveDir, path, randomBytes, now, log})`. Memory: `mode` ∈ `ok|unreadable`, `rows` (own-property map of lowercase-UUID → row object), `extra` (unknown top-level members, `__proto__` kept with `defineProperty` as `S/scheduleState.cjs:86-92`), `junk` (non-UUID keys or non-object values under `on`, kept verbatim and never on).
  - `load()`, sync, once at start:
    - Absent → `ok`, empty.
    - `statSync`/`readFileSync` error other than `ENOENT`, a non-file, bad JSON, a non-object, `v !== 1` (newer included) or `on` not a plain object → `unreadable` (PROPOSED P-3 for the I/O case). It is never written while this process runs.
    - Then `sweepTemps()` (P-6).
    - Then the load-time mint: every row whose `epoch` fails `^[0-9a-f]{32}$` gets one, all in ONE write. If that write fails, memory keeps the rows without epochs (design §2 State).
  - `isOn(id)`, sync: `mode==='ok' && Object.hasOwn(rows,id)`. This is the engine's `isOn`.
  - `bound()` → `{on:[ids], epochs:{id:hex}}`. `epochs` holds only ids whose row holds a valid epoch. Unreadable → `{on:[], epochs:{}}`.
  - Mutations, all run one at a time through one promise chain (`serial`, PROPOSED P-5) and each answering `{ok:true,...}` or `{ok:false,status,body}`:
    - `switchOn(id, ensure)`: unreadable → 409 `state-unreadable`. Then `await ensure()` (the engine's `ensureFolder`); `{ok:false,code}` → 409 with that code, no write. Then: row with a valid epoch → no write. Otherwise new row `{at: existing.at ?? now(), epoch: hex(randomBytes(16))}` (unknown row members kept), written, then memory.
    - `switchOff(id)`: unreadable → 409. No row → no write. Otherwise write without the row.
    - `dropRow(id)` (DELETE): unreadable or no row → no write, ok (E5). Otherwise write without the row; failure → 500.
    - `clearAll()`: unreadable → 409. `off` = number of rows. Rows and junk both empty → no write. Otherwise one write with `on:{}`. Answers `{off}`.
  - Write: `encode` = `{"v":1,"on":{...rows, ...junk},...extra}`. Temp `join(saveDir, STATE_NAME+'.tmp-'+hex16)`; `openSync(tmp,'wx',0o600)`, write all, `fsyncSync`, `closeSync`, `renameSync(tmp,file)`. Memory is assigned only after `renameSync` returns, then dir fsync best effort (P-2).
    - A failure before or at the rename: temp unlinked best effort, memory unchanged, 500 `{code:'workspace-state-write-failed'}`.

**2. `S/server.cjs` (CRLF in the worktree, LF in the index).**
- Requires, after the `createRunnerWriteGuard` require: `createWorkspaceEngine` from `./workspaceFs.cjs`; `createWorkspaceState`, `prepareWorkspaceRoot` from `./workspaceState.cjs`.
- Module-load wiring, after `installReleaseOnSignals(...)` and before `appendRevisionRecords` (sync, as the schedule block above it):
  - `workspaceState = createWorkspaceState({fs: require('fs'), saveDir: savePath, ...})`, then `.load()`.
  - `WORKSPACE_MAX_BYTES = positiveIntegerFromEnv('RISU_WORKSPACE_MAX_BYTES', 1073741824)`, `..._MAX_FILES` (10000).
  - `root = (env.RISU_WORKSPACE_ROOT ?? '').trim() || join(savePath,'__workspaces')`, resolved with `path.resolve(process.cwd(), root)`.
  - `prepareWorkspaceRoot` with `savePath`, `distPath = path.join(process.cwd(),'dist')`, `codeDir = __dirname`, `realpath = fs.realpathSync.native`, `lstat = fs.lstatSync`, `platform = process.platform`, `path`.
  - Pass → `workspaceEngine = createWorkspaceEngine({fs: require('fs'), realRoot, caps:{maxBytes, maxFiles}, isOn: workspaceState.isOn, randomBytes: crypto.randomBytes, log})`. Else `null`.
- `startServer()`: after the empty-password warning, before `getHttpsOptions()`: `if (workspaceEngine) { const swept = await workspaceEngine.sweepAtStart(); log counts }`. It never rejects (W1a `guarded`).
- Limiter after `scheduleEnrolLimiter`: `workspaceRouteLimiter` with windowMs 60000 and `max: positiveIntegerFromEnv('RISU_WORKSPACE_RATE_LIMIT_MAX', 6000)` (test override, P-7); same options as the others.
- `/api/caps`: add `...(workspaceEngine ? { workspace: 1 } : {})` before `...exportJobs.caps()`.
- Routes, a new block after `app.delete('/api/schedule/outbox/:key', ...)` and before `app.get('/api/list', ...)`. Every route: `workspaceRouteLimiter, noStore`.
  - `fs/*`: `authBeforeBody(checkAuth)` (page and runner keys), then `workspaceEngine === null` → 404 `{code:'workspace-unavailable'}`.
  - Page routes: `authBeforeBody(checkViewerKey)`, the S3a-1 predicate (`server.cjs` `checkViewerKey`, 403 `schedule-runner-refused`, 500 `schedule-runner-io` only on a binding I/O error; an unparsable binding reads not-runner, `S/scheduleRunnerBinding.cjs:176-212`).
  - JSON `fs/*` parse `express.json({limit: NODE_BODY_LIMIT_BYTES})`; PUT switch `express.json({limit:1024})`.
  - Answers (P-1): an engine `{ok:true,...}` → 200 with that object. `{ok:false,code}` → 400 if `code==='invalid'`, else 409, body `{ok:false,code}`. Body or `root` malformed → 400 `{ok:false,code:'invalid'}`, no engine call. `root` must be exactly `node-workspace:<lowercase uuid>` (P-1). Route-to-engine wire mapping, mirroring the desktop invoke args (`src/ts/process/mcp/folder/folderBackend.ts:362-398`):

| Route | Body → engine call |
|---|---|
| POST `fs/check` | `{root}` → `check(id)` |
| POST `fs/bound` | `{}` → `workspaceState.bound()` (200) |
| POST `fs/list` | `{root,dir,cap}` → `list(id,dir,cap)` |
| POST `fs/walk` | `{root,prefix,caps}` → `walk(id,prefix,caps)` |
| POST `fs/hash` | `{root,rel}` → `hash(id,rel)` |
| POST `fs/read-many` | `{root,rels,options}` → `readMany`; ok → 200 `application/octet-stream` `frame` |
| POST `fs/write` | `authBeforeBody(checkAuth)`, `express.raw({type:()=>true, limit:NODE_BODY_LIMIT_BYTES})`, `parseWriteArgs(header 'x-risu-folder-args', req.body.length)`, then `write(id,args,req.body)` |
| POST `fs/move` / `fs/delete` / `fs/remove-temp` | `{root,from,to,expectPreHash,token}` / `{root,rel,expectPreHash,token}` / `{root,dir,tmp,token}` |
| GET `/api/workspace` | passed root: `scanRoot`; `folders` = each scanned id `{id,on,files,bytes}` from `usage` (a failed usage gives `files:null,bytes:null`, P-8), plus on ids with no folder as `{id,on:true,files:0,bytes:0}`; `unknown`; `root:true,maxBytes,maxFiles`. A failed scan → 500 `workspace-io`. Refused: `{root:false, folders:[{id,on:true}] for rows}`, root never read |
| PUT `/api/workspace/:id/switch` | id not `isWorkspaceId` → 400; `on` not boolean → 400; `on:true` with no engine → 409 `root-refused`; else `switchOn(id, () => workspaceEngine.ensureFolder(id))` / `switchOff(id)` → 200 `{on}` |
| DELETE `/api/workspace/:id` | `dropRow(id)` (failure → 500, nothing removed); then engine → `removeWorkspace(id)`: `removed` or `absent` → `{folder:'removed'}` (P-9), refusal → `{folder:'kept'}` (W1a handoff); no engine → `{folder:'kept'}`; always 200 after the row step; the trash `cleanup` is not awaited |
| POST `/api/workspace/restore-clear` | `clearAll()` → 200 `{off}` or its 409/500 |

**3. `S/readme.md`.**
- "Environment variables": `RISU_WORKSPACE_ROOT`, `RISU_WORKSPACE_MAX_BYTES`, `RISU_WORKSPACE_MAX_FILES`, and `RISU_WORKSPACE_RATE_LIMIT_MAX` as "exists for tests".
- New section "Assistant workspaces":
  - Layout `<root>/<uuid>/`, `.trash-*`, `unknown` entries; switch file `__workspace-state.json` (an unreadable or newer file is kept, reads all off, switch writes and restore answer 409, a delete still removes the folder).
  - Root rules on resolved paths; a refusal gives one log line and no workspace, so fix and restart.
  - Docker keeps the server root (MC-14699). Bind-mount ownership: `read-only` answers are the symptom.
  - No part of `save` may be mounted or named as the root by another route (`-v ./save/__exports:/ws`, a case variant on a case-insensitive Linux mount).
  - Orphan folders are removed by hand on the host. A second server process on one save is unsupported.

## Expected files

New: `server/node/workspaceState.cjs`, `src/ts/storage/tests/nodeWorkspaceRoot.test.ts`, `src/ts/storage/tests/nodeWorkspaceRoutes.test.ts`. Changed: `server/node/server.cjs`, `server/node/readme.md`, `src/ts/storage/tests/nodeGuardedRoutes.test.ts` (caps line 152), `src/ts/storage/tests/nodeListPrefix.test.ts` (caps line 139). Paths verified at `78caf19b7`. `nodeScheduleRoutes.test.ts:110,118` use `toMatchObject` and need no change. Unchanged: `server/node/workspaceFs.cjs`.

Line endings (measured): every file above is CRLF in the worktree and LF in the index (`git ls-files --eol`: `i/lf w/crlf`; byte counts in Premises). Edit with CRLF in the worktree. New files are written CRLF like their siblings; git stores LF. No formatter.

## Invariants and compatibility

I5, I9, I10, I14, I15, I16 (design) hold as written. Also:
- (a) Memory changes only after `renameSync` returns, so a write that fails leaves `isOn`, `bound()` and GET as before.
- (b) A file in `unreadable` mode is never opened for writing; `load` mints nothing into it.
- (c) The root check creates nothing before a pass, and a refusal never stops the server.
- (d) `fs/*` and switch-on need a passed root. Every other switch route answers at any root state.
- (e) The runner key reaches `fs/*` only.
- (f) The `.bin`/`.rtb` shapes are untouched. `__workspace-state.json` and `__workspaces` are invisible to key routes because they are not even-length hex (W1-T11 guards this).
- (g) No guard reads provider or plugin data (MC-14640 untouched).
- (h) Desktop and Android are unaffected (server-only change).

## Acceptance scenarios

A9, A10 (server half), A15, and the server halves of A5, A6 and A7, as WF11-WF15 state them. Plus: B1, every `fs/*` op round-trips over HTTP with the desktop wire keys. B2, a write with no `content-type` is accepted and auth is checked before the body. B3, the limiter has its own bucket.

## Required tests

Classes: NR = new rule (no defect exists at `78caf19b7`; red = the named mutant, DESIGNED, NOT DEMONSTRATED); CG = compatibility guard; DG = diagnostic. "Any host" rows run on this Windows PC; POSIX-only rows skip on win32 and are proved by Linux CI.

Red-before-green procedure (every NR row): apply the named mutant (table below) to the green tree in a scratch copy (`node vitest.mjs`, no pnpm in junction scratch) and record the failing assertion. Also run the row once against a stub with the route or function present but answering `{ok:true}` / a constant, so the row is never vacuously green. A 404 at base, or a missing module, is not red evidence.

| Id | File | Asserts | Class | Host |
|---|---|---|---|---|
| W1-T15 | Root | `checkWorkspaceRoot` table per design row (win32 seam with `path.win32` and injected `realpath` returning on-disk case; `D:\`; `save2` sibling; trailing-separator root `c:\risu\save\__workspaces\` passes; linux `path.posix` exact compare, `/Risu/SAVE/x` passes when save is `/Risu/save`, `/` refused; missing `dist` through its parent; `EACCES`, `EISDIR`, dangling link refused with a `rule:'resolve'` result, never thrown) | NR | any |
| W1b-P | Root | `prepareWorkspaceRoot` with a recording seam: refusal → zero mkdir and one log line containing "restart"; pass → order check, mkdir, recheck, probe open `wx`, close, unlink, `realRoot` = seam realpath; realpath flips to `S/__exports` after mkdir → refused; recheck throws `EACCES` → refused, not thrown; probe open or unlink fails → refused | NR | any |
| W1-T8 | Root | Server via `startNodeServer({env})`: roots `save`, cwd, `save/__exports`, `save/__x`, `save/__workspaces/sub`, `dist/x`, `__dirname` and its parent → caps without `workspace`, GET `root:false`, no new directory, one refusal line in `fx.output()`; default and a relative `RISU_WORKSPACE_ROOT=ws` (resolved against cwd; passes) have `workspace:1`; prepared `workDir` whose `save` is a dir symlink (junction on win32): `<target>/__exports` and `save/__exports` refused, default passes; no `.rt-probe-*` left | NR | any (junction) |
| W1-T8u | Root | Root dir `chmod 0o555`: refused, `workspace` absent | NR | POSIX-only, skip when uid 0 |
| W1b-S1 | Routes (state unit) | Load classes: absent; garbage, array, `v:2`, `on:[]`, stat `EACCES` → unreadable, all off, every mutation 409 except `dropRow` ok; unknown top-level and row members survive a write; junk keys never on, dropped only by `clearAll` | NR | any |
| W1b-S2 | Routes (state unit) | Recording fs order: open tmp `wx` → write → fsync → close → rename → dir fsync; temp name `__workspace-state.json.tmp-<16hex>`; open/write/fsync/rename failure → 500, temp unlinked, `isOn`/`bound()` unchanged (on stays on after a failed off; off stays off after a failed on); dir fsync failure → logged, ok | NR | any |
| W1-T17u | Routes (state unit) | Injected `randomBytes` (asserts arg 16) → epoch = its hex; on-to-on with valid epoch: no fs write; on-to-on, row without valid epoch: mints and writes; off/`dropRow`/`clearAll` drop it; load mints for two rows in one write; load write fails → `bound()` has `on:[X]`, `epochs:{}`; then `switchOn(X)` mints; a fresh state over the same fs (next start) mints; unreadable and `v:2` get no write | NR (security) | any |
| W1b-S3 | Routes (state unit) | `switchOn(X, gatedEnsure)` then `switchOff(X)` before release → final off, writes in call order; `ensure` → `{ok:false,code:'read-only'}` → 409 `read-only`, no write | NR | any |
| W1b-S4 | Routes (state unit) | `dropRow` with no row: zero `openSync` calls | NR | any |
| W1b-S5 | Routes (state unit) | Load removes `__workspace-state.json.tmp-<16hex>` only; `__workspace-state.json.tmp-x` and other `__` files kept | NR | any |
| W1b-W | Routes | Each wire row of the table above round-trips over the fixture (write create then replace; read-many frame decodes; walk with `caps:{maxFiles:20000,maxBytes:2**40,ms:60000}` → 200); status map: bad `root` 400, engine `invalid` 400, `not-consented` 409 `{ok:false,code}`; write with no `content-type` → 200; header `size` ≠ body length → 400 | NR | any |
| W1b-A | Routes | `fs/write` without `risu-auth`, `content-length` 50 MiB, 1 KiB sent → refusal arrives before the body is sent | NR (security) | any |
| W1b-B | Routes | PUT `{on:'yes'}` 400; uppercase-UUID id 400 on PUT and DELETE; GET carries `cache-control: no-store` | NR | any |
| W1-T5r | Routes | `RISU_WORKSPACE_MAX_FILES=2`: third create `workspace-full` (409); GET `maxFiles:2`, `maxBytes` from env | NR | any |
| W1-T6r | Routes | On creates the folder; off keeps files; garbage and `v:2` state files (the `v:2` one made by taking the writer's own output and setting `v:2`, MC-329): PUT on/off and `restore-clear` 409 `state-unreadable`, DELETE → `{folder:'removed'}`, state file byte-equal | NR | any |
| W1-T7r | Routes | `restore-clear` with X, Y on, files present → `{off:2}`, files byte-equal, GET all off; again → `{off:0}`, no file mtime change | NR | any |
| W1-T9r | Routes | Halt; plant `<root>/.trash-<uuid>-<16hex>/f` and `<root>/<uuid>/.rt-<16hex>.tmp`; restart → both gone, `<root>/notes.txt` kept | NR | any |
| W1-T10 | Routes | `pairRunner` (`T/nodeScheduleKeys.ts:104`): runner key → `fs/bound`, `fs/check`, `fs/list` 200; GET, PUT, DELETE, `restore-clear` 403 `schedule-runner-refused`; page key 200 | NR (security) | any |
| W1-T11 | Routes | `/api/list`, `/api/list-prefix` never name `__workspaces` or the state file; `.bin` export holds no workspace bytes. Planted by hand on base, by routes after | CG (passes before and after) | any |
| W1-T12 | existing caps tests | Exact equality now includes `workspace: 1` | CG (changed expectation; red on the current server until wired) | any |
| W1-T16 | Routes | X, Y on; restart with `RISU_WORKSPACE_ROOT=<cwd>/save` (refused): GET `{root:false,folders:[X,Y on]}` with an orphan dir not listed; PUT off 200; PUT on 409 `root-refused`; `fs/check` and `fs/bound` 404; DELETE Y → `{folder:'kept'}` and row gone; `restore-clear` `{off:n}`; restart with default: all off, files byte-equal | NR | any |
| W1-T17r | Routes | Turn-on: 32 lowercase hex in `fs/bound` (page and runner keys); off then on gives a different one; restart gives the same one; halt, strip `epoch` from the writer's own file (MC-329), restart → minted and written, equal after a second restart | NR (security) | any |
| W1b-L | Routes | `RISU_WORKSPACE_RATE_LIMIT_MAX=3`: 4th `/api/workspace` call 429; `/api/read` still 200 | NR | any |
| W-D1 | - | The any-host rows above on this PC (junction rows, native realpath case) | DG | Windows |

Fixtures: `startNodeServer` (`T/nodeServerFixture.ts:191`) with `env`, `restart({env})`, `workDir`. State files come from W1b's own writer (MC-329), edited only where a row says so. The state unit uses an in-memory recording fs in the style of `T/nodeWorkspaceEngine.test.ts`. Root rows use an injected `realpath`/`lstat` map.

## Mutants to kill

Each mutant changes one rule. "→" names the row that must fail.

Root:
1. Literal `savePath` compared → W1-T15 (case seam), W1-T8 (symlinked save).
2. Literal `distPath` → W1-T15 `C:\Risu\DIST\x`.
3. Literal `codeDir` → W1-T15 code row.
4. Allow rule replaced by a deny of `__exports` → W1-T8 `__x`, `__workspaces/sub`.
5. R equal to S passes → W1-T8 `save`.
6. Ancestor rule dropped → W1-T8 cwd, W1-T15 `c:\risu`.
7. Dist check removed → W1-T8 `dist/x`.
8. Code-dir check removed → W1-T8 `__dirname`.
9. No fold on win32 → W1-T15.
10. Fold on linux → W1-T15 `/Risu/SAVE/x`.
11. `startsWith(b)` with no separator → W1-T15 `save2`.
12. Separator appended to an R ending in one → W1-T15 `D:\`, `/`.
13. No trailing-separator trim → W1-T15 trailing row.
14. Resolution error thrown → W1-T15.
15. Non-`ENOENT` treated as missing → W1-T15 `EACCES`.
16. Dangling link joined literally → W1-T15.
17. A missing path refused instead of resolved through its parent → W1-T15 missing `dist`.
18. `mkdir` before the first check → W1b-P, W1-T8 "no new directory".
19. Recheck dropped → W1b-P flip row.
20. Recheck error thrown → W1b-P.
21. Probe skipped → W1b-P, W1-T8u.
22. Probe not removed → W1b-P, W1-T8.
23. Refusal exits the server → W1-T8.

Caps and limiter:
24. `workspace:1` unconditional → W1-T8.
25. Flag missing with a pass → W1-T12.
26. Limiter missing on a route, or `storageRouteLimiter` used → W1b-L.

Body and wire:
27. `fs/write` parser before auth → W1b-A.
28. `size` not compared to the body → W1b-W.
29. `express.raw` limited to octet-stream → W1b-W no-content-type row.
30. Wrong wire key (`caps`/`options` misread) → W1b-W walk/read-many rows.
31. Refusal answered 200 or `code` dropped → W1b-W.
32. `on` truthy accepted → W1b-B.

Keys and root availability:
33. Page route on `checkAuth` → W1-T10.
34. `fs/*` on `checkViewerKey` → W1-T10.
35. `fs/*` answered with a refused root → W1-T16.
36. PUT on allowed with a refused root → W1-T16.
37. Switch routes mounted only with a passed root → W1-T16.
38. DELETE keeps the row with a refused root → W1-T16.
39. Refused GET scans the root → W1-T16 orphan.

State:
40. Unreadable overwritten by PUT or `restore-clear` → W1-T6r, W1b-S1.
41. `v:2` read as v1 → W1-T6r.
42. DELETE writes, or answers 409, while unreadable → W1-T6r.
43. DELETE writes without a row → W1b-S4.
44. Memory before the write (on stays after a failed write) → W1b-S2.
45. Unknown members dropped → W1b-S1.
46. `writeFileSync` in place (no temp, fsync or rename) → W1b-S2.
47. Load I/O error read as absent → W1b-S1.
48. `restore-clear` with a constant `off`, or touching files → W1-T7r.
49. Serial chain removed → W1b-S3.
50. State temp sweep matches by prefix → W1b-S5.

Epoch:
51. Re-mint on an on-to-on with a valid epoch → W1-T17u.
52. No mint on an on-to-on without one → W1-T17u.
53. Epoch kept after off, `dropRow` or `clearAll` → W1-T17u, W1-T17r.
54. Epoch answered before its write → W1b-S2, W1-T17u.
55. Load mint not written → W1-T17r.
56. Per-row load writes → W1-T17u.
57. `epochs` lists an off id or no-epoch id → W1-T17u.
58. Mint written into an unreadable or newer file → W1-T17u.
59. `randomBytes(8)` or uppercase hex → W1-T17u, W1-T17r.

Sweep:
60. `sweepAtStart` not called → W1-T9r.

Read-only checks, no row: DELETE dropping the row before `removeWorkspace` (order inside the handler); `sweepAtStart` before listen.

## Risks and trade-offs

- Size over the design's estimate. The wire table (W1b-W) and the state unit carry the persisted contract; trimming them would leave mutants 28-31 and 40-59 unkilled.
- P-1 status mapping and `root` canon are W1b's choice, which W2a must parse. Gate 1 should confirm them, or W2a carries a one-line adapter.
- Flush rule P-2 (dir fsync best effort after the rename) follows W1a's "nothing after the rename turns a commit into an error" and I3, not `scheduleState`'s 500 `flush-failed`. A crash before the directory entry is durable can lose the last switch write. Accepted: fails closed (off, no epoch).
- `checkViewerKey` gives 500 on a binding I/O error. A delete or restore then fails visibly (I14: "neither 2xx nor 404"). An unparsable binding reads not-runner and does not block.
- Design risk rows (bind mounts, case-insensitive Linux mounts, host races, second process, newer state file) are inherited unchanged.

## Premises

| Premise | Status |
|---|---|
| `savePath` literal `path.join(cwd,'save')` and created at load; `dist` served from `path.join(cwd,'dist')`; no `__dirname`/`realpath` in `server.cjs` | REOPENED (`S/server.cjs:60`, `:108-111`; grep 0 hits) |
| `positiveIntegerFromEnv` `:35-38`; limiter pattern `:703-794`; caps `:2366-2372`; `checkViewerKey` `:2450-2468`; `startServer` `:3791-3828`; schedule wiring `:353-407` | REOPENED |
| Engine API, `removeWorkspace` → `removed`/`absent`, `ensureFolder` ungated, `usage` → `root-missing` without folder, `sweepAtStart` guarded | REOPENED (`S/workspaceFs.cjs:1058-1169`, `:1289-1309`) |
| `isRunnerKey` throws only on binding I/O; unparsable → not runner | REOPENED (`S/scheduleRunnerBinding.cjs:176-228`) |
| Temp+fsync+rename and injected `randomBytes` | REOPENED (`S/scheduleState.cjs:167`, `:501-536`) |
| Desktop wire keys | REOPENED (`folderBackend.ts:362-398`) |
| Caps tests exact equality | REOPENED (`T/nodeGuardedRoutes.test.ts:152`, `T/nodeListPrefix.test.ts:139`) |
| Line endings | REOPENED (byte count: server.cjs 3849 CRLF/0 LF, readme.md 42/0, both caps tests and engine test all CRLF; index LF) |
| `realpathSync.native` on-disk case on Windows | INHERITED FROM SIZING (Gate 1 r3 probe) |
| Rulings MC-14760, MC-14761, MC-14764..14766 product rulings; MC-14763/14767/14769 scope cuts | REOPENED (`Agents/Maintainer-Context.md:59015-59077`) |

## Open items

No product questions for the maintainer. PROPOSED technical resolutions for Gate 1 (each is the designer's choice where the design is silent):
- P-1 Wire: `root` = `node-workspace:<uuid>`. Status 200 ok / 400 `invalid` / 409 other engine codes, body `{ok:false,code}`. 404 `workspace-unavailable` for `fs/*` with a refused root.
- P-2 Commit at rename; dir fsync best effort.
- P-3 A load-time I/O error is `unreadable` for the process life.
- P-4 Probe failure refuses the root.
- P-5 Switch mutations serialised.
- P-6 State temp sweep at load.
- P-7 `RISU_WORKSPACE_RATE_LIMIT_MAX` test override.
- P-8 GET `files:null` on a failed usage; on ids without a folder listed with zero counts.
- P-9 DELETE answers `removed` for an absent folder (W2b reads two values only).

Not needed: a location survey (the runner-key predicate is `checkViewerKey`, located).

Artifacts: this file only.
