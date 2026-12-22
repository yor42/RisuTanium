STATUS: PLAN READY

# W1b (#2616) plan, r2 addendum (answers Gate 1 r1 [REJECT])

Designer, r2. Read this file together with `PLAN.md` (r1, same folder). Where a section below says it **supersedes** a part of PLAN.md, the coder follows this file and ignores the superseded text. A part of PLAN.md not named here stays in force unchanged. Base and checkout are unchanged: `claude/nodew1b` at origin/main `78caf19b7`, read under `C:\Projects\RisuAI\.claude\worktrees\nodew1b`. `S/` = `server/node/`, `T/` = `src/ts/storage/tests/`.

## Summary

- S1 (substantive) ADDRESSED. W1-T15 gets link-style seam rows. In these rows the injected realpath sends `save`, `dist` and the code directory through a link to a different drive, not only to a different case. A new end-to-end row, W1-T8d, uses a `dist` junction or symlink. The mutant map for 1-3 is corrected. A scratch model executed with `node` (stdin only, no file) shows every new row going red under its mutant and green under the plan (see Evidence).
- E1-E9 ADDRESSED. E1 gets a precise `on` parsing and encoding rule. E2 and E3 reshape the trailing-separator, error and dangling seams (executed in the same model). E4, E5 and E9 add assertions. E6 changes the docs wording. E7 and E8 add the never-throw and chain-recovery rules.
- P-2 amendment: an unsupported directory fsync is logged once. P-4 amendment: the docs fix (E6).
- Advisory items adopted: the bounded state read, the logged load-mint failure, a Windows-only server case row, and a docs line about a leftover probe. Not adopted, with reasons: the "simpler path" (junk as unreadable), D/C checks after the allow rule, and engine `io` → 500.
- The mechanism is unchanged. No product questions are open.

## Finding dispositions

| Finding | Disposition | Change | Supersedes or amends in PLAN.md |
|---|---|---|---|
| S1 literal `distPath`/`codeDir` unkilled | ADDRESSED | New W1-T15 link-seam rows L-S, L-D, L-C. New row W1-T8d (`dist` junction/symlink). Mutants 1-3 remapped | Required tests row W1-T15 (line 130), replaced in full below. W1-T8 (line 132) gains W1-T8d. Mutants 1-3 (lines 162-164) replaced |
| E1 junk overrides a written row | ADDRESSED (one-line rule plus assertion; "simpler path" not adopted, see Advisory) | `on` parsing and encoding rule A1 | Approach 1, the `junk` definition (line 43) and `encode` (line 56). W1b-S1 (line 134). New mutant 61 |
| E2 mutant 13 equivalent on a missing root | ADDRESSED | The trailing row uses an existing root whose seam realpath echoes the trailing separator | W1-T15. Mutant 13 (line 173) |
| E3 error seams must fail on one component only | ADDRESSED | `EACCES`/`EISDIR` only on the root's own path, ancestors resolve outside S/D/C. Dangling rows: the root itself, and an intermediate component, with the parent resolving | W1-T15. Mutants 15, 16 (lines 176-177) |
| E4 limiter checked on one route only | ADDRESSED | W1b-L asserts 429 on all 14 routes, sent without auth | W1b-L (line 152). Mutant 26 (line 189) |
| E5 orphan location and exact body | ADDRESSED | Orphan at `<cwd>/save/<uuid>/`; exact refused body | W1-T16 (line 150). Mutant 39 (line 206) |
| E6 readme vs P-4 | ADDRESSED | Docs bullet D1 | Approach 3, bullet "Docker keeps the server root ... `read-only` answers are the symptom" (line 96) |
| E7 no throw at module load; one realpath | ADDRESSED | Rules A2 and A3 | Approach 1, `prepareWorkspaceRoot` steps 2-3 (lines 39-40) and `load()` (lines 44-48) |
| E8 serial chain dies on a rejection | ADDRESSED | Rule A4 | Approach 1, "Mutations, all run one at a time through one promise chain" (line 51). W1b-S3. New mutant 62 |
| E9 old file valid after a failed write | ADDRESSED | Byte-equal assertions (W1b-S2); leftover-temp reload (W1b-S5) | W1b-S2 (line 135), W1b-S5 (line 139) |
| P-2 amendment: log unsupported dir fsync once | ADDRESSED | Rule A5 | Approach 1, "then dir fsync best effort (P-2)" (line 56). W1b-S2. New mutant 66 |
| P-4 amendment: docs | ADDRESSED | = E6 | as E6 |
| P-5 amendment | ADDRESSED | = E8 | as E8 |
| P-1 note: a malformed JSON body or an oversize PUT reaches the global error handler | ADDRESSED (carried forward) | Open item for W2a | none |

## Replaced and added plan text

### A1. Switch-file `on` parsing and encoding (E1)

Supersedes the `junk` clause of PLAN.md line 43 and the `encode` sentence of line 56.

- **Parsing** a readable `v:1` file (after the classes in PLAN.md line 46 and A6). For each own key `k` of `parsed.on`, in `Object.keys` order (`JSON.parse` makes a `__proto__` key an own member):
  - `k` matches `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$` and the value is a plain object (not null, not an array): it is a **row**. The row is copied member by member with `Object.defineProperty`, so a row member named `__proto__` stays an own member.
  - Anything else (an uppercase or non-UUID key, or a non-object value under a UUID key): it goes into **junk** under `k` with `Object.defineProperty`. A junk entry is never on, never in `bound()`, and is kept verbatim.
- **Row write.** Every write that sets a row for `id` builds its next junk snapshot without `id`. Memory gets that snapshot only after the rename, like the rows (invariant (a)). So a key is in rows or in junk, never in both.
- **Encode.** `on` is emitted junk first, then rows, as `{"v":1,"on":{<junk members>,<row members>},<extra members>}`. It is built as text from `JSON.stringify` of each key and value, the way `encodeStateFile` does at `S/scheduleState.cjs:39-48`, so `__proto__` members survive and no key is emitted twice. Extra members named `v` or `on` are skipped.
- `switchOff(id)` and `dropRow(id)` with no row for `id` do not write, even if junk holds `id` (unchanged). `clearAll()` drops rows and junk (unchanged).

### A2. Never throw at module load (E7)

Supersedes "it never throws" as applied in PLAN.md line 30 only to `checkWorkspaceRoot`. The rule now covers every function the module-load wiring calls.

- `prepareWorkspaceRoot` wraps its whole body, including the `realRoot` realpath, the probe and the log sink, in try/catch. Any throw becomes `{ok:false}` with one refusal log line. The rule is `resolve` and the cause is the thrown `code` or message. The log sink is called inside its own try/catch, as the engine's `log` does at `S/workspaceFs.cjs:293-300`. A throwing sink is swallowed.
- `createWorkspaceState(...).load()` never throws:
  - An unexpected throw while reading or classifying the file gives `unreadable`. It is logged once and never written.
  - `sweepTemps()` is best effort. A `readdirSync` or `unlinkSync` error is logged once and does not change the mode.
  - A failed load-time mint write keeps the rows without epochs, as in PLAN.md line 48, and logs one line (advisory, adopted): `Workspace state: could not save the start-up epochs (<code>); those switches have no epoch until the next turn-on or restart.`
- `server.cjs` wiring therefore needs no extra try/catch. A throw at module load stops the server, which breaks I15.

### A3. One realpath for the recheck and `realRoot` (E7)

Supersedes PLAN.md line 39 ("Check again on `realpath(root)` (seams re-resolved), then `realRoot = realpath(root)`"). The new step 2:

2. After `mkdirSync`, `realRoot = realpath(root)` is called **once**. Then `checkWorkspaceRoot({root: realRoot, ...})` runs. On a pass, the probe in step 3 and the engine both use that same `realRoot` value. A throw from the one realpath refuses (A2).

### A4. Serial chain survives a rejection (E8)

Supersedes the chaining in PLAN.md line 51. Each mutation runs as `const run = serial.then(() => fn()); serial = run.then(noop, noop);`. The caller gets `run`, converted so that an unexpected rejection answers `{ok:false, status:500, body:{ok:false, code:'workspace-io'}}` for that call only and logs one line. Memory stays as it was before the call, because memory is assigned only after a rename. The next queued mutation runs normally. The route maps a mutation's `status` straight to the HTTP status.

### A5. Directory fsync logged once when unsupported (P-2 amendment)

Supersedes "then dir fsync best effort (P-2)" in PLAN.md line 56.

After the rename, `openSync(saveDir,'r')`, `fsyncSync`, `closeSync`, with the close in a `finally`. The outcomes:
- An error whose code is in `['EISDIR','EPERM','EINVAL']` (the `DIR_SYNC_UNSUPPORTED` set, `S/scheduleState.cjs:22-24`, `:317-331`) is logged once per process: `Workspace state: the save directory cannot be synced on this platform (<code>); switch writes are committed at the rename.`
- Any other code is logged on each occurrence.
- In both cases the mutation still answers ok, and memory has already advanced (commit at the rename, P-2 as accepted).

### A6. Bounded state read (advisory, adopted)

Amends `load()` in PLAN.md line 46. `STATE_LIMIT_BYTES = 4 MiB`, the same value as `S/scheduleState.cjs:17`.
- `statSync().size` over the limit gives `unreadable`, and `readFileSync` is not called.
- A read that returns more bytes than the limit also gives `unreadable` (same two checks as `S/scheduleState.cjs:65-76`).
- The file is kept and never written (MC-350).

### D1. Readme wording (E6, P-4 amendment; plus the advisory probe note)

Supersedes the sentence "Docker keeps the server root (MC-14699). Bind-mount ownership: `read-only` answers are the symptom." in PLAN.md line 96. The new text:
- "Docker keeps the server root (MC-14699). Bind-mount ownership shows up two ways. A root the server cannot write at all is refused at start: one log line names the cause, and the server runs without the workspace. A folder under a working root that the server cannot write answers `read-only`."
- Added under Layout: "A `.rt-probe-<hex>` file left at the root by a crash during the start-up probe is listed as `unknown` and can be deleted by hand."
- Added under the switch file: "A switch file larger than 4 MiB is treated as unreadable."

## Required tests: replaced and added rows

Classes, host notes and the red-before-green procedure are as in PLAN.md lines 124-126. Every NR row remains DESIGNED, NOT DEMONSTRATED. The kill claims for the W1-T15 rows below were executed on a scratch model of the planned function (Evidence), not on repository code.

**W1-T15: replaces PLAN.md line 130 in full.** File: Root. Class NR. Host: any. Win32 rows use `path.win32`, an injected `realpath` that answers a map lookup on the lowercased, separator-trimmed key with the on-disk value, and an `lstat` that answers `ENOENT` except where a row says otherwise. Base map: `savePath='c:\risu\save'`, `distPath='c:\risu\dist'`, `codeDir='c:\risu\server\node'`, with on-disk `C:\Risu`, `C:\Risu\save`, `C:\Risu\server\node`, and `dist` missing. Each row asserts `ok` and, for a refusal, the exact `rule`.

| Sub-row | Seam change from base | Root → expected |
|---|---|---|
| Design rows (kept) | none | `c:\RISU\save\__exports` → `inside-save`; `C:\risu\SAVE` → `inside-save`; `c:\risu` → `save`; `C:\Risu\DIST\x` → `dist`; `c:\risu\save\__workspaces\sub` → `inside-save`; `c:\risu\save\__workspaces` → pass; `c:\risu\save2\ws` → pass; `D:\` → `save` (filesystem-root ancestor) |
| Missing `dist` through its parent | none | `c:\risu\dist\x` → `dist` |
| **L-S save link (S1)** | `c:\risu\save` → `E:\data\save`; `E:\data`, `E:\data\save` exist | `E:\data\save\__exports` → `inside-save`; `c:\risu\save\__exports` (typed through the link) → `inside-save`; `E:\data` → `save`; `E:\data\save\__workspaces` → pass |
| **L-D dist link (S1)** | `c:\risu\dist` → `E:\build\dist`; `E:\build`, `E:\build\dist` exist | `E:\build\dist\x` → `dist`; `E:\build\dist` → `dist`; `E:\build` → `dist`; `E:\build2` → pass (boundary) |
| **L-C code link (S1)** | `c:\risu\server\node` → `E:\code\node`; `E:\code`, `E:\code\node` exist | `E:\code` → `code` (ancestor); `E:\code\node\x` → `code` (inside); `E:\code\node` → `code`; `E:\codex` → pass (boundary) |
| **Trailing separator (E2)** | `c:\risu\save\__workspaces` **exists**, and its realpath answers `C:\Risu\save\__workspaces\` (echoes the separator) | `c:\risu\save\__workspaces\` → pass |
| **Errors on one component (E3)** | `E:\locked` exists; realpath(`E:\locked\ws`) throws `EACCES`; realpath(`E:\locked\isdir`) throws `EISDIR`; `lstat` of both answers `ENOENT` | `E:\locked\ws` → `resolve`; `E:\locked\isdir` → `resolve`; neither throws; `E:\locked\free` → pass (control: the ancestor resolves outside S/D/C) |
| **Dangling link (E3)** | realpath of `E:\locked\dang` answers `ENOENT`, and `lstat(E:\locked\dang)` returns an entry; `E:\lnk` is the same (realpath `ENOENT`, lstat entry) | `E:\locked\dang` → `resolve` (the root itself dangles); `E:\lnk\ws` → `resolve` (an intermediate component dangles) |
| Thrown seam | realpath throws a plain `Error` with no `code` for the root | `resolve`, not thrown |
| Linux (`path.posix`, `platform:'linux'`) | save `/Risu/save` | `/Risu/SAVE/x` → pass; `/Risu/save/__exports` → `inside-save`; `/` → `save` |

**W1-T8d: new row, added after PLAN.md line 132.** File: Root. Class NR (security). Host: any (junction on win32, dir symlink on POSIX). Fixture: a prepared `workDir` (`T/nodeServerFixture.ts:121`, `:192`) and a second `mkdtemp` directory `T2`. `<workDir>/dist` is a directory link to `T2`, made the same way as W1-T8's symlinked `save`.
- Start with `RISU_WORKSPACE_ROOT=<T2>/x`. Assert: `/api/caps` has no `workspace`; GET `/api/workspace` `root:false`; `<T2>/x` does not exist; exactly one refusal line in `fx.output()` naming `dist`.
- Control in the same file: start with root `<T3>/ws`, where `T3` is another unrelated temp directory. Caps include `workspace:1`.

**W1-T8w: new row, added after W1-T8u.** File: Root. Class NR. Host: win32 only (`it.skipIf(process.platform !== 'win32')`). Adopted from the advisory: it executes W-D1's native-realpath-case premise. Fresh `workDir`; `CWDU` = the work directory in upper case.
- `RISU_WORKSPACE_ROOT=<CWDU>\SAVE\__EXPORTS` → no `workspace`, one refusal line.
- `RISU_WORKSPACE_ROOT=<CWDU>\SAVE\__WORKSPACES` → `workspace:1`.

**W1b-P: amended (PLAN.md line 131 stays; these assertions are added).**
- (A3) A realpath seam that answers `A` (an allowed path) on its first call for `root` after mkdir and `B` (`S/__exports`) on any later call. Assert that it is called exactly once for `root` after mkdir, and that the result is `{ok:true, realRoot:A}`. The probe opens a path under `A`.
- (A2) A log seam that throws → the call returns `{ok:false}` and does not throw. A `mkdirSync` that throws a non-`Error` value → `{ok:false}`, not thrown. A probe `unlinkSync` that throws → `{ok:false}`, not thrown.
- The "flip" row in PLAN.md line 131 is restated for A3: the realpath seam answers `S/__exports` for `root` on the first call after mkdir → refused.

**W1b-S1: amended (PLAN.md line 134 stays; these are added).**
- (E1) Load `{"v":1,"on":{"<X>":true,"<X-uppercase>":{"at":1},"note":"k","__proto__":{"a":1}},"z":2}`, written as raw text. Assert:
  - `isOn(X)` is false and `bound()` is empty.
  - After `switchOn(X)`, the written file parsed has `on[X]` deep-equal to the memory row: an object with `at` and the minted `epoch` that `bound().epochs[X]` answers.
  - `on` still holds the uppercase key, `note` and an own `__proto__` member (`Object.hasOwn`) with unchanged values; `z` is kept.
  - No key appears twice in the written text.
  - A fresh state over the same fs reads X on with the same epoch.
- (A6) Stat size `4 MiB + 1` → `unreadable`, `readFileSync` not called, every mutation 409 except `dropRow`. A `readFileSync` returning `limit + 1` bytes → `unreadable`.
- (A2) `readFileSync` throws a plain `Error` with no code → `load()` returns, `unreadable`.

**W1b-S2: amended (PLAN.md line 135 stays; these are added).**
- (E9) Before each failure case (open, write, fsync, rename), the state file holds a valid v1 document. After the failure, its bytes are equal to that document, and no `__workspace-state.json.tmp-*` remains.
- (A5) Dir open throws `EPERM` on two successive switch writes → both answer ok and exactly one log line. Dir fsync throws `EIO` on two writes → both answer ok and two log lines.

**W1b-S3: amended (PLAN.md line 137 stays; this is added).**
- (A4) `switchOn(X, ensure)`, where `ensure` rejects with a `TypeError` → that call answers 500 `{ok:false,code:'workspace-io'}`, `isOn(X)` stays false, and one log line. A following `switchOn(Y, okEnsure)` answers ok and writes.

**W1b-S5: amended (PLAN.md line 139 stays; these are added).**
- (E9) Simulated crash between temp and rename: the fs holds a valid old file (X on) and `__workspace-state.json.tmp-<16hex>` with different valid content (Y on). A fresh `createWorkspaceState(...).load()` gives `isOn(X)` true and `isOn(Y)` false, and the temp is gone.
- (A2) `readdirSync` throws `EACCES` during the sweep → `load()` returns, the mode is `ok`, rows are loaded, and one log line.

**W1-T17u: amended (PLAN.md line 136 stays; this is added).**
- (A2) When the load mint write fails, exactly one log line contains "epochs".

**W1-T16: replaces PLAN.md line 150 in full.** File: Routes. Class NR. Host: any.
1. X and Y on (default root), each with files.
2. Halt. Plant the orphan directory `<cwd>/save/<Z>/` (a UUID with no row) holding a file.
3. Restart with `RISU_WORKSPACE_ROOT=<cwd>/save` (refused).
4. GET `/api/workspace` → the body, with `folders` sorted by id, `toEqual({root:false, folders:[{id:X,on:true},{id:Y,on:true}]})`. That is exact: no `unknown`, `maxBytes`, `maxFiles`, `files` or `bytes`, and Z is absent.
5. PUT X off → 200. PUT X on → 409 `root-refused`. `fs/check` and `fs/bound` → 404 `workspace-unavailable`.
6. DELETE Y → `{folder:'kept'}`, and the row is gone. `restore-clear` → `{off:n}`.
7. Restart with the default root → all off, files byte-equal.

The test does not call `clearKeys()` after planting Z: it removes non-`__` names without `recursive` (`T/nodeServerFixture.ts:360-366`).

**W1b-L: replaces PLAN.md line 152 in full.** File: Routes. Class NR. Host: any.
- `RISU_WORKSPACE_RATE_LIMIT_MAX=3`. Spend the bucket with three authenticated `fs/bound` calls.
- Then send each of the 14 routes once without `risu-auth`, each answering 429: POST `fs/check`, `fs/bound`, `fs/list`, `fs/walk`, `fs/hash`, `fs/read-many`, `fs/write`, `fs/move`, `fs/delete`, `fs/remove-temp`, `restore-clear`; GET `/api/workspace`; PUT `/api/workspace/<uuid>/switch`; DELETE `/api/workspace/<uuid>`. A route whose limiter is missing, or sits after auth, answers 401/403/404 instead.
- Authenticated `/api/read` → 200.

## Mutants to kill: corrected map

Supersedes PLAN.md items 1, 2, 3, 13, 15, 16, 26 and 39 (lines 162-164, 173, 176, 177, 189, 206). Items 4-12, 14, 17-25, 27-38 and 40-60 stay as in PLAN.md. Items 61-69 are new. Executed kills are marked (model); all others are DESIGNED, NOT DEMONSTRATED.

1. Literal `savePath` compared → W1-T15 L-S (`E:\data\save\__exports`, `c:\risu\save\__exports`, `E:\data`: model) and W1-T8's symlinked-save rows. The r1 "W1-T15 (case seam)" attribution is withdrawn.
2. Literal `distPath` → W1-T15 L-D (`E:\build\dist\x`, `E:\build\dist`, `E:\build`: model) and W1-T8d.
3. Literal `codeDir` → W1-T15 L-C (`E:\code`, `E:\code\node\x`, `E:\code\node`: model).
13. No trailing-separator trim → W1-T15 trailing row with the existing, echoing seam (model: `inside-save` instead of pass).
15. Non-`ENOENT` treated as missing → W1-T15 one-component `EACCES` and `EISDIR` rows (model: pass instead of `resolve`).
16. Dangling link joined literally → W1-T15 dangling rows, the root itself and an intermediate component (model: pass instead of `resolve`).
26. Limiter missing on any one of the 14 routes, placed after auth, or `storageRouteLimiter` used → W1b-L.
39. Refused GET scans the root, or adds members to the refused body → W1-T16 (exact body, orphan Z).
61. A row write leaves `junk[id]`, or encodes rows before junk with the junk key kept → W1b-S1 E1 row (`on[X]` is not the memory row, or a key appears twice).
62. Serial chain without rejection handling (`serial = serial.then(fn)`) → W1b-S3 A4 row (the `Y` call never runs or rejects).
63. Recheck and `realRoot` from two realpath calls → W1b-P A3 row (`realRoot` is `B`, or the call count is 2).
64. `prepareWorkspaceRoot` lets a seam throw (log sink, non-`Error` mkdir throw, unlink) → W1b-P A2 rows.
65. `load()` lets a sweep error or an unexpected read error escape → W1b-S5 A2 row, W1b-S1 A2 row.
66. Unsupported directory fsync logged per write, or an unsupported code turned into a failure → W1b-S2 A5 rows.
67. State read unbounded (size check dropped) → W1b-S1 A6 rows.
68. Load mint failure not logged → W1-T17u A2 row.
69. The case fold, or the native realpath, dropped from the server wiring on Windows (`fs.realpathSync` instead of `.native`, which keeps the typed case) → W1-T8w (win32 only; W1-T15 still kills the fold mutant on every host).

## Invariants and compatibility (amendment)

PLAN.md lines 108-116 stay. Added:
- (i) No function the module-load wiring calls throws (A2).
- (j) A key under `on` is a row or junk, never both, and junk is never on (A1).
- (k) One failed mutation never stops later ones (A4).

## Risks and trade-offs (amendment)

PLAN.md lines 239-243 stay. Added:
- Size grows by about 60-90 test lines (the W1-T15 seam sub-tables, W1-T8d, W1-T8w and the W1b-S* additions) and about 15-25 prod lines (A1-A6).
- W1-T8w runs only on Windows. Linux CI skips it. W1-T15 carries the platform-independent fold rows.

## Advisory items (Gate 1 r1 "Simpler path" and "Non-blocking")

| Item | Decision | Reason |
|---|---|---|
| Simpler path: a non-UUID key or non-object value under `on` makes the file unreadable | NOT ADOPTED | The brief keeps the mechanism unless a finding requires a change. E1 closes with one rule (A1), and Gate 1 named that rule as an acceptable fix. Treating a hand-edited stray key as unreadable would disable every switch write until the file is fixed by hand. That is a behaviour change, though not a product question, and the gate called the simpler path advisory |
| Bound the state read | ADOPTED (A6) | Same limit and checks as `scheduleState` |
| Log the load-mint failure | ADOPTED (A2, W1-T17u) | One line |
| Windows server case row | ADOPTED (W1-T8w) | Executes the W-D1 premise |
| Docs: leftover `.rt-probe-*` | ADOPTED (D1) | One sentence. No sweep change, because `workspaceFs.cjs` stays unchanged |
| D and C checks after the allow rule passes | NOT ADOPTED | The design's allow rule passes `<S>/__workspaces` without them (`DESIGN.md:145`). Adding them would refuse the default root whenever `save` lies inside the code directory, for example a server started with cwd = `server/node`, where `savePath` = `server/node/save`. That is a behaviour change the design did not make |
| P-1 advisory: engine `io` → 500 | NOT ADOPTED | P-1 was accepted as written. No route-level row can provoke `io` without a fault seam in `server.cjs`, so the mapping would ship untested. W2a reads `code` from the body under any non-2xx status (Open items) |

## Premises (additions)

| Premise | Status |
|---|---|
| `DIR_SYNC_UNSUPPORTED = ['EISDIR','EPERM','EINVAL']`, warned once; `STATE_LIMIT_BYTES` 4 MiB with stat and read checks; `encodeStateFile` text build | REOPENED (`S/scheduleState.cjs:17`, `:22-24`, `:39-48`, `:52-94`, `:317-331`) |
| Engine log sink swallows a throwing sink | REOPENED (`S/workspaceFs.cjs:293-300`) |
| Engine codes include `io` | REOPENED (`S/workspaceFs.cjs:40-54`, `:307-316`) |
| Existing limiters count every request (no `skip` option) | REOPENED (`S/server.cjs:716-727`; grep `skip` finds no limiter option) |
| Fixture `clearKeys` removes non-`__` names without `recursive`; a provided `workDir` is not deleted | REOPENED (`T/nodeServerFixture.ts:192`, `:235-236`, `:360-366`) |
| Design text for Root, State and the allow rule | REOPENED (`Agents/stages/2457/DESIGN.md:145`, `:147`) |
| Windows realpath, junction and trailing-separator facts | INHERITED FROM Gate 1 r1 probe1 (`g1scratch/probe1.cjs`, executed by the reviewer) |

## Evidence

All scratch models ran in the designer's shell as `node -` on stdin, with Node v24.19.0 on Windows. No file was written. Each model reimplements PLAN.md's `checkWorkspaceRoot` (real-through-parent with the `lstat` dangling check, normalize, trim, win32 fold, separator `inside`, the allow rule, S/D/C deny), with one switch per mutant.

- **Run 1: link seams.**
  - Plan: L-S `inside-save`/`inside-save`/`save`/pass/pass/`inside-save`; L-D `dist`×3 and `E:\build2` pass; L-C `code`×3 and `E:\codex` pass. All as expected.
  - m1 (literal S): every L-S refusal row → PASS (RED). L-D and L-C unchanged.
  - m2 (literal D): every L-D refusal row → PASS (RED). Others unchanged.
  - m3 (literal C): every L-C refusal row → PASS (RED). Others unchanged.
- **Run 2: E2 and E3 seams.**
  - Plan: `E:\locked\ws`, `E:\locked\isdir`, `E:\locked\dang` and `E:\lnk\ws` → `resolve`; the trailing root and `E:\locked\free` pass.
  - m13: trailing root → `inside-save` (RED).
  - m15: `EACCES` and `EISDIR` rows → PASS (RED).
  - m16: both dangling rows → PASS (RED).
- Not executed (reasoning only): mutants 26, 39 and 61-69, W1-T8d, W1-T8w, and every route row. They are DESIGNED, NOT DEMONSTRATED, until the coder's red-before-green run.

## Open items

- No product questions.
- For W2a (carried forward from the Gate 1 r1 P-1 note): a malformed JSON body or an oversize PUT on a workspace route reaches the global error handler (`S/server.cjs:3611` per Gate 1), not `{ok:false,code:'invalid'}`. A failed mutation answers 500 `{ok:false,code:'workspace-io'}` (A4) or `workspace-state-write-failed`. The W2a page adapter should read `code` from the body under any non-2xx status, and treat a body with no `code` as a generic failure.
- No location survey needed.

Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\nodew1b\PLAN-r2.md`). No repository file, index or scratch file was written.
