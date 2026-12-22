STATUS: PLAN READY

# W1a (#2615, stage of #2457): Node workspace engine, implementation plan

Designer, by reference to `Agents/stages/2457/DESIGN.md` r7 ("DESIGN"), section 2 "W1a". Base: worktree `claude/nodew1a` at `c19202b52` (DESIGN read 8262c0059; `server/node` has no `workspaceFs.cjs` at either). Rulings: MC-14760, MC-14761, MC-14764 (caps), MC-14243 (advisor fixes 1 and 3: switch checked at dequeue; read-many buffered in the queue). Critical contract: security boundary (containment, links) and durability (rename commit). Tier 2, opus-reviewer.

Intended path: `C:\Projects\RisuAI\.claude\worktrees\nodew1a\Agents\stages\2457\W1a\PLAN.md`. The designer's Write there was denied by the ownership hook (the role gets no repository grant), so this copy sits in scratch for the Orchestrator to place.

## Summary

- One new module `server/node/workspaceFs.cjs` (factory over an injected `fs`, no `server.cjs` edit) and one new test file. W1b (#2616) wires routes, state, root rules.
- Every op: pure argument checks first (zero fs calls), then one serial queue per workspace; at dequeue `isOn(id)`, then `lstat` walk, `realpath` equality, `O_NOFOLLOW` open with bigint `fstat` identity, then the op. Every reply is `{ok:true,...}` or `{ok:false, code}`; the engine never rejects.
- Uses `fs.promises` (async), so a gated walk can hold the queue (W1-T6) and big hashes do not block the server.
- Rows W1-T1..T5, T13, T14 plus the engine halves of T6, T7, T9 (their code lives here). All NR, proven by 36 mutants; none is an RR (module absent at base).
- No product questions. Ten ambiguity resolutions, including the r3 non-blocking NFC item (adopted), are in Open items.

## Requirements and scope

In: DESIGN section 2 W1a bullets (Id, Grammar, Resolution, Queue, Ops, Caps, Start sweep, Accepted); the code table rows the engine answers (DESIGN section 1 "Codes"); I1, I3, I4 and the sweep clause of I15. Out: routes, HTTP status mapping, body parser limits, auth, limiter, state file, epochs, root rules (`checkWorkspaceRoot`), env parsing (all W1b); page backend (W2a).

## Approach and stages

One stage. Order: tests and engine together; then the mutant pass (below); then `pnpm check` (the `.cjs` is not type-checked; the test is).

### Exported API (what W1b calls)

`module.exports = { createWorkspaceEngine, isWorkspaceId, parseWriteArgs, CODES, LIMITS }`

- `isWorkspaceId(s)`: `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`. W1b answers 400 on false before calling the engine; every engine method re-checks and answers `invalid` with zero fs calls.
- `parseWriteArgs(headerValue, bodyLength)` -> `{ok:true, args:{root, rel, expectPreHash, tmp, mode?}} | {ok:false, code:'invalid'}`: `decodeURIComponent` + `JSON.parse` of `x-risu-folder-args` (`folderBackend.ts:73`, `:357-363`); `size` must equal `bodyLength`; pure.
- `createWorkspaceEngine({fs, realRoot, caps:{maxBytes, maxFiles}, isOn, platform = process.platform, path = require('path'), randomBytes = crypto.randomBytes, now = Date.now, log = () => {}})`. `isOn(id)` is synchronous (W1b's in-memory state). `realRoot` is W1b's `realpathSync.native(root)`.

Methods (all async, all resolve, never reject; G = gated by `isOn` at dequeue, Q = queued ungated):

| Method | Queue | Success shape (mirrors `folderBackend.ts` parsers) |
|---|---|---|
| `check(id)` | G | `{ok:true}` |
| `list(id, dir, cap)` | G | `{ok:true, entries:[{name, kind:'file'\|'dir', size, link?, large?, unaddressable?}], truncated}`; sorted by name; temp-shaped names hidden; link or `nlink>1` file = `kind:'file', size:0, link:true`; other types skipped |
| `walk(id, prefix, {maxFiles, maxBytes, ms})` | G | `{ok:true, files:[{rel, size, large?}], truncated}`; skips links, `nlink>1`, other, temp-shaped and unaddressable names, `.git`/`node_modules` dirs, depth 32 |
| `hash(id, rel)` | G | `{ok:true, hash, size, mode}`; `mode` = `Number(st.mode & 0o777n)` off win32, `null` on win32 |
| `readMany(id, rels, {perFile, total})` | G | `{ok:true, frame: Buffer}`: `[u32 LE len][JSON {v:1, files, truncated}][bytes]`, entries as Rust `encode_frame` (`walk.rs:739-769`); per-entry codes as `read_many_fenced` (`walk.rs:645-712`); buffered fully inside the queue, returned after the slot is released |
| `write(id, {rel, expectPreHash, tmp, mode?}, body)` | G | `{ok:true, flushed}` |
| `move(id, {from, to, expectPreHash, token})` | G | `{ok:true, flushed}` |
| `delete(id, {rel, expectPreHash, token})` | G | `{ok:true, flushed}` |
| `removeTemp(id, {dir, tmp, token})` | G | `{ok:true, removed, flushed}`; missing dir or temp = `{removed:false, flushed:true}` |
| `ensureFolder(id)` | Q | `{ok:true, created}`; `mkdir <realRoot>/<id>` (not recursive), an existing real dir accepted, a link `link` |
| `usage(id)` | Q | `{ok:true, files, bytes}` from the tally (walk on first use) |
| `removeWorkspace(id)` | Q | `{ok:true, folder:'removed'\|'absent', cleanup: Promise<void>}`; resolves after the trash rename |
| `scanRoot()` | none | `{ok:true, folders:[uuid], unknown:[name]}`; top level only, `lstat`; links and files `unknown`; trash names neither |
| `sweepAtStart()` | none | `{ok:true, trash:n, temps:n}` |

Failure shape everywhere: `{ok:false, code}`. W1b decides the HTTP status; `code` is what W2a's `failure()` reads.

### Error code vocabulary (`CODES`, 13)

`invalid`, `not-consented`, `root-missing`, `link`, `not-exact`, `not-found`, `changed`, `in-use`, `read-only`, `unsupported-fs`, `too-large`, `io`, `workspace-full` (new; W2a adds it page-side). One `codeOf(error, phase)`: `EACCES`/`EROFS` -> `read-only`; `EPERM`/`EBUSY` -> `in-use`; `ENOSPC`/`EDQUOT` -> `io` (temp removed); `EXDEV`/`ENOTSUP`/`EOPNOTSUPP` at a rename -> `unsupported-fs`; `ELOOP` at an `O_NOFOLLOW` open -> `link`; `ENOENT` -> `not-found` on reads, `changed` on writes (Rust `changed_if_missing`, `write.rs:187`); `EEXIST` on the temp open -> `io`, and that name is never removed (`write.rs:272-274`); anything else -> `io`, logged.

### Module structure (named so each mutant cites one line)

Constants `LIMITS = {SEGMENT:255, PATH:1024, DEPTH:32, WRITE_MAX:5 MiB, PER_FILE_MAX:5 MiB, TOTAL_MAX:16 MiB, MAX_RELS:256, LIST_CAP:5000, WALK_FILES:10000, WALK_BYTES:32 MiB, WALK_MS:5000, LARGE:1 MiB}`; `TOKEN_RE`, `TEMP_RE = /^\.rt-[0-9a-f]{16}\.tmp$/`, `HASH_RE`, `TRASH_RE = /^\.trash-<uuid>-[0-9a-f]{16}$/`, `isWriteTemp(name)` (loose `.rt-`...`.tmp`, as `walk.rs:75`). Pure: `validSegment`, `isReservedStem`, `parseRel`, `parseDir` (mirror `grammar.rs:16-90`, plus NFC, `isWellFormed`, UTF-8 byte lengths). Resolution: `classify(st)` -> `'dir'|'file'|'link'` (`isSymbolicLink`, non-file non-dir, file with `st.nlink > 1n`; dirs never judged by `nlink`); `expected(segments)` = `path.join(realRoot, id, ...segments)` (correct for a filesystem-root `realRoot`); `checkReal(actual, expected)` -> ok | `not-exact` (equal after `normalize('NFC').toLowerCase()`) | `link`; `sameIdentity(a, b)` = `a.dev === b.dev && a.ino === b.ino` on bigint stats; `walkParents(id, segments, {create})`; `openVerified(full, walked)`. Queue: `enqueue(id, gated, task)` (tail-promise map, entry deleted when idle; `if (gated && !isOn(id)) return NOT_CONSENTED` is the runner's first line; task errors -> `codeOf`). Caps: `tally` map, `checkCap(id, dFiles, dBytes)`, `recount(id)`. Durability: `stage(parentFull, tmp, bytes, mode)`, `syncDir(full)` (`EISDIR`/`EPERM`/`EINVAL` -> `false`, as `scheduleState.cjs:24`, `:317-331`). Removal: `removeTree(full)` (`lstat`; links and files `unlink`, dirs recurse then `rmdir`; never follows). Sweep.

### Order of checks per op

Pure phase (no fs call, no `isOn` call): id; op args (`expectPreHash` `absent` or 64 hex; `mode` only with `absent`, integer 0..0o777; `tmp` `TEMP_RE`; `token` `TOKEN_RE`; `rel`/`from`/`to` `parseRel`, leaf not `isWriteTemp`, `from !== to`; `dir`/`prefix` `parseDir`; `cap` integer, clamped to 1..5000; walk caps clamped to `WALK_*`; `rels.length <= 256` else `invalid`; `perFile`, `total` clamped); body length <= `WRITE_MAX` else `too-large`.

Queue phase, common prefix: (1) `isOn(id)` -> `not-consented` (G only); (2) `lstat <realRoot>/<id>`: `ENOENT` -> `root-missing`, not `dir` -> `link`; (3) `walkParents`: per segment `lstat`; `link` -> `link`; a file in a dir slot -> `not-found` (read) / `changed` (write); missing -> `not-found` (read) / `changed` (replace, delete, move source) / `mkdir` then `lstat` must be `dir` (create, move destination; else `changed`).

- *hash / readMany entry*: target `lstat`: missing `not-found`; `dir` -> `invalid`; `link` -> `link`; `realpath(full)` -> `checkReal`; open `O_RDONLY|O_NOFOLLOW`; `fstat({bigint:true})` `sameIdentity` else `changed`; size > `perFile` -> `too-large`; stream sha256; fd closed. readMany: total exhausted -> this and later entries `too-large`, `truncated:true`; `root-missing` fails the whole call.
- *list / walk*: `realpath(dir)` -> `checkReal`; `readdir`; `lstat` each name (a name whose UTF-8 round trip is lossy is `unaddressable`, typed from the dirent, size 0); walk deadline from `now()`.
- *create* (`absent`): after the parent walk (with `mkdir`), `realpath(parent)` -> `checkReal` on the deepest existing parent, which is now the parent; `lstat(target)` must be `ENOENT` else `changed`; `checkCap(+1, +len)`; `stage` (`O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW`, mode `mode ?? 0o666`, `fchmod` exact bits off win32 when `mode` given, write all, `sync`, close); `lstat(target)` must be `ENOENT` else remove temp, `changed`; `rename(temp, target)` (the commit); tally update; `syncDir` of the parent and each made level; reply.
- *replace*: target precheck as hash, plus `read-only` when `(mode & 0o200n) === 0n` (mirror `write.rs:247`); `checkCap(0, len - size)`; `stage` (mode = the target's bits off win32); fresh `openVerified` + hash `=== expectPreHash` else remove temp, `changed`; close every fd; `rename`; tally; `syncDir`; reply.
- *move*: source precheck (no read-only test, `write.rs:212`); destination parents walked with `mkdir`; `realpath(destParent)` -> `checkReal`; `lstat(dest)` `ENOENT` else `changed`; fresh source hash else `changed`; `rename`; `syncDir` both parents. Node has no no-replace rename; the destination check is in the queue (host race accepted, DESIGN "Accepted").
- *delete*: precheck with the read-only test; fresh hash else `changed`; `unlink`; tally; `syncDir`.
- *removeTemp*: dir walk (missing -> `{removed:false}`); `lstat(tmp)`: missing -> `{removed:false}`, `link` -> `link`, dir/other -> `invalid`; `realpath(dir)` -> `checkReal`; `unlink`.
- *removeWorkspace*: (queued behind every earlier op, so no engine fd is open) `lstat <root>/<id>`: missing -> `absent`; `rename` to `.trash-<id>-<randomBytes(8) hex>` (a link at `<id>` is renamed and unlinked, never followed); tally dropped; resolve; `cleanup = removeTree(trash)` (failures logged; the next start's sweep finishes it).
- After `rename` succeeds a write op always answers `ok` (a failed `syncDir` only sets `flushed:false`), as `commands.rs:78-79`.

Caps (MC-14764, I4): tally `{files, bytes}` per id from one `recount` on first use (regular files of any `nlink`, links not followed, temp-shaped names not counted, lossy names counted with size 0); `checkCap` refuses only when the op grows a dimension (`d > 0`) past its cap, and only after one `recount` still says so -> `workspace-full`; it runs inside the queue.

Sweep (`sweepAtStart`, DESIGN bullet, Gate 1 r2 E1): top level of `realRoot`: real directories matching `TRASH_RE` -> `removeTree`; real directories matching `isWorkspaceId` -> recurse through real directories only, `unlink` regular files matching `TEMP_RE`; nothing else is entered or removed; no age test.

## Expected files

`server/node/workspaceFs.cjs` (new, about 420-520 lines: DESIGN 300-430 plus `ensureFolder`, `usage`, `scanRoot`, `parseWriteArgs`); `src/ts/storage/tests/nodeWorkspaceEngine.test.ts` (new, about 650-850 lines, including its own recording/fault fs wrapper; no shared harness edit). Nothing else.

## Invariants and compatibility

I1 (no path outside `<realRoot>/<id>/`; links and hard links never followed or written through, removal included); I3 (rename is the commit, reply after it, a crash leaves old or new plus a swept temp); I4 (as above); I15 sweep clause. Page compatibility: reply shapes pass `parseList`, `parseWalk`, `parseReadMany`, the hash parser and `parseFlushed` in `folderBackend.ts:182-385` unchanged; `not-found` is answered only for a true `ENOENT` (Undo reads it as "absent", `folderUndo.ts:346-352`, `:818-827`). No persisted format, no `server.cjs`, no MC-175/223/350 surface (the workspace is outside `.bin`/`.rtb`).

## Acceptance scenarios

A2 and A3 (DESIGN) at engine level; A4 at engine level; A5 at engine level (queued ops `not-consented`, the running op completes); WF2 and WF3 at engine level.

## Required tests

All in `nodeWorkspaceEngine.test.ts`; temp dirs under `os.tmpdir()`; module via `createRequire(import.meta.url)('../../../../server/node/workspaceFs.cjs')` (as `envSecretRef.test.ts:20`). The wrapper wraps real `fs` (sync and `promises`) to log `op relpath`, run before/after hooks, inject faults and override results (shape of `scheduleTestHarness.ts:344-359`). Symlink rows probe `symlinkSync` once and `skipIf` with the reason "unprivileged Windows cannot create symlinks" on `EPERM`; junction rows `skipIf(platform !== 'win32')`; on Linux CI the dir-symlink rows cover the same rule. Pre-fix base for every row: none (module absent at `c19202b52`; an import failure does not qualify), so each row is NR and is meaningful only through the mutants it must kill.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| W1-T1 | Grammar table (`..`, `/abs`, `a/`, `a//b`, `C:x`, `a\b`, NUL, `con.txt`, `COM1`, `com¹.log`, `conin$`, trailing dot, trailing space, non-NFC, lone surrogate, 256-byte segment, 1025 bytes, depth 33), bad id, bad token, bad tmp (`.rt-zz.tmp`), bad hash, `mode` with a hash, `from === to`, temp-named leaf: `invalid`, zero fs calls, zero `isOn` calls; `parseWriteArgs` size mismatch `invalid`; valid boundary rows (255 bytes, 1024, depth 32) pass | NR | none; mutants M1-M6 | recording fs |
| W1-T2 | File symlink, dir symlink, junction (win32), `nlink 2` file: `link` for hash, readMany entry, replace, delete, move; listing marks them `link:true`; walk skips them and never lists the outside file; nested dirs walk (injected `lstat` reporting `nlink:2n` on a dir passes); swap after walk: (a) hook before `realpath` swaps an intermediate dir for a link to an outside twin -> exactly `link`; (b) hook before `open` renames another file over the target -> `changed` for hash; (c) injected `lstat`/`fstat` with ino `2n**60n` vs `2n**60n+1n` -> `changed`; `removeWorkspace` with a junction/symlink inside: outside sentinel intact | NR (security) | none; M7-M13, M26 | temp dir + wrapper hooks/fakes |
| W1-T3 | win32: `a.txt` asked, `A.txt` on disk -> `not-exact` (hash, replace); any host: injected `realpath` returning a case variant, then an NFD spelling -> `not-exact`, a different name -> `link`; linux: `A.txt` and `a.txt` coexist and hash separately | NR | none; M10, M14 | temp dir; injected realpath |
| W1-T4 | Create log order: `lstat` ws, parents, `mkdir`+`lstat` each missing, `realpath` parent, `lstat` target, temp open/write/sync/close, `lstat` target, `rename`, dir sync; reply unsettled while `rename` is gated; create over existing -> `changed`; target planted by a hook before `rename` -> `changed`, planted bytes intact, temp gone; replace with a wrong `expectPreHash` -> `changed`, bytes unchanged; fault on `rename` -> old bytes intact, temp gone; a temp-shaped file left beside the target (crash) leaves the target's hash unchanged and is swept (T9) | NR (durability) | none; M15-M18 | recording fs, gates |
| W1-T5 | Caps 3 files / 100 bytes: 4th create `workspace-full`; replace growing past 100 refused, shrinking passes; host-added files push over the cap: delete and shrink pass; 20 concurrent creates at cap-1: exactly one `ok`; tally at cap, host deletes 2 files: next create passes (re-walk); `usage` counts host files, not temps | NR | none; M19-M22 | temp dir, low caps |
| W1-T6e | Walk gated on `readdir`; 3 ops queued; `isOn` turned false; release: walk `ok`, three `not-consented`, no fs call from them; files kept | NR (security) | none; M23 | gated wrapper |
| W1-T7e | `removeWorkspace` queued behind a gated write: the write's `rename` logged before the trash `rename`; trash name matches `TRASH_RE`; `cleanup` removes it; absent folder -> `absent` | NR | none; M24, M25 | gated wrapper |
| W1-T9 | Sweep removes top-level `.trash-<uuid>-<16hex>` dirs and `.rt-<16hex>.tmp` inside `<uuid>/` trees at any depth, created just now; keeps top-level `.trash-x`, a trash-shaped file, a top-level temp-shaped file, temps in an `unknown` dir, `.rt-abc.tmp`, every other file; a link inside `<uuid>/` to an outside dir holding a temp-shaped file: the outside file kept | NR | none; M27-M31 | temp dir |
| W1-T13 | Create `d/x` with `d` a link (dangling, and to an outside dir): exactly `link`, outside tree byte-equal; hook before `realpath(parent)` swaps the just-walked parent for a link outside: `link`, nothing written outside | NR (security) | none; M32, M33 | temp dir + hook |
| W1-T14 | Faults: `rename` `EACCES` and `EROFS` -> `read-only`; temp write `ENOSPC` -> `io`, temp gone; `rename` `EPERM`, `EBUSY` -> `in-use`; `EXDEV` -> `unsupported-fs`; temp `EEXIST` -> `io`, the pre-existing name kept | NR | none; M34-M36 | fault-injecting wrapper |

W1-T13's third clause (`read-many` to a stalled client) is a route property: the engine returns a finished `Buffer` after releasing the slot, and W1b's test covers sending. W-D1 (DG, local PC) adds the Windows junction and case rows by running this file on the host.

Red-before-green recipe per row: write the row, run it against the finished engine (green), then run it with its mutant(s) applied through a load hook (red). Hook: a scratch `%TEMP%\w1a-mut\hook.cjs` that patches `Module.prototype._compile` to apply one find/replace when the filename ends in `workspaceFs.cjs`; run `$env:NODE_OPTIONS='--require <hook>'; $env:W1A_MUTANT='M7'; node node_modules/vitest/vitest.mjs run src/ts/storage/tests/nodeWorkspaceEngine.test.ts`. Each mutant's find string must occur exactly once in the source (the hook fails loudly otherwise, and reports that it applied). No repository file is edited for a mutant (gates.md, ownership.md).

## Mutants to kill

| # | One-line edit | Must fail |
|---|---|---|
| M1 | `validSegment`: drop the `seg === '..'` test | W1-T1 |
| M2 | `parseRel`: drop the `normalize('NFC') !== rel` test | W1-T1 |
| M3 | `validSegment`: `return !isReservedStem(stem)` -> `return true` | W1-T1 |
| M4 | `move`/`delete`/`removeTemp`: delete the `TOKEN_RE.test(token)` line | W1-T1 |
| M5 | `TEMP_RE` -> `/^\.rt-.*\.tmp$/` | W1-T1 (and T9) |
| M6 | delete the `isWorkspaceId(id)` line in the shared pure prefix | W1-T1 |
| M7 | `classify`: delete the `isSymbolicLink()` branch | W1-T2 |
| M8 | `classify`: delete the `nlink > 1n` file test | W1-T2 |
| M9 | `classify`: apply `nlink > 1n` before the dir branch | W1-T2 |
| M10 | `checkReal`: `return OK` as its first line | W1-T2 (a), W1-T3 |
| M11 | `sameIdentity`: `return true` | W1-T2 (b) |
| M12 | `sameIdentity`: compare `Number(a.ino) === Number(b.ino)` | W1-T2 (c) |
| M13 | list/walk: `lstat` -> `stat` | W1-T2 |
| M14 | `checkReal`: fold-equal returns `OK` instead of `not-exact` | W1-T3 |
| M15 | create: delete the pre-rename `lstat(target)` ENOENT check | W1-T4 |
| M16 | replace: move the fresh-hash check after `rename` | W1-T4 |
| M17 | write: resolve the reply before awaiting `rename` | W1-T4 |
| M18 | create: delete the precheck `lstat(target)` before staging | W1-T4 |
| M19 | write: call `checkCap` before `enqueue` | W1-T5 |
| M20 | `checkCap`: refuse when `d <= 0` too (shrink refused) | W1-T5 |
| M21 | `checkCap`: drop the files dimension | W1-T5 |
| M22 | `checkCap`: refuse without `recount` | W1-T5 |
| M23 | `enqueue`: test `isOn` at enqueue instead of in the runner | W1-T6e |
| M24 | `removeWorkspace`: run outside `enqueue` | W1-T7e |
| M25 | `removeWorkspace`: `removeTree(folder)` without the trash rename | W1-T7e |
| M26 | `removeTree`: `lstat` -> `stat` | W1-T2 |
| M27 | sweep: remove `TEMP_RE` files at the top level too | W1-T9 |
| M28 | sweep: `TRASH_RE` -> `startsWith('.trash-')` | W1-T9 |
| M29 | sweep: recurse into every top-level dir, not only `isWorkspaceId` ones | W1-T9 |
| M30 | sweep: an `mtime` age gate (older than 1 h) | W1-T9 |
| M31 | sweep: recurse through links (`stat`) | W1-T9 |
| M32 | create: `mkdir(parent, {recursive:true})` instead of `walkParents` | W1-T13 |
| M33 | create: skip `checkReal` on the parent | W1-T13 |
| M34 | `codeOf`: `EACCES` -> `io` | W1-T14 |
| M35 | `stage`: do not remove the temp on a write error | W1-T14 |
| M36 | `codeOf`: drop `EROFS` from read-only | W1-T14 |

DESIGN mutant rows covered: W1-T1 row = M1-M4 (+M5, M6); W1-T2 row = M7-M12 (+M13, M26); W1-T3 = M14; W1-T4 = M15-M17 (+M18); W1-T5 = M19-M22; W1-T6 "switch checked at enqueue only" = M23 (its state halves are W1b's); W1-T7 "outside the queue; no trash" = M24, M25 (restore-clear is W1b's); W1-T9 = M27-M31; W1-T13 = M32, M33 ("read-many sends in the queue" is W1b's); W1-T14 = M34.

## Risks and trade-offs

- Layered checks mask some single mutants: an op-path `lstat` -> `stat` swap is caught by `checkReal`; M13 and M26 pin `lstat` where no second layer exists (listing, walk, removal), and W1-T2 (a) pins `checkReal` before `open` by asserting `link`, not `changed`.
- Windows: directories cannot be opened for `fsync` (`EPERM`, host probe), so every Windows write answers `flushed:false`; NTFS 8.3 short names reach `checkReal` as a mismatch -> `link`; a case-only move -> `changed`. Directory `nlink` reads 1 on Windows, so M9 is killed through the injected `nlink:2n` row on every host.
- Node renames replace: create and move rely on the in-queue `ENOENT` check (host race accepted, MC-874, DESIGN "Accepted").
- CI is ubuntu only (`ci.yml:34`); Windows rows run only at W-D1; injected seams keep every mutant killable on Linux.
- Async `fs.promises` per component costs syscalls on 10,000-file walks; bounded by `WALK_MS`.
- Bigint stats make `mode`, `nlink`, `size` and `ino` bigint (probe); every comparison and reply must convert or use `n` literals, or replies carry bigints that `JSON.stringify` throws on (W1-T4/T5 replies would fail).

## Premises

| Premise | Status |
|---|---|
| Grammar, list/walk/read/hash/write semantics and limits as `grammar.rs:11-90`, `walk.rs:23-30`, `:377-452`, `:497-598`, `:645-769`, `write.rs:187-629`, `commands.rs:1-80` | REOPENED |
| Page parsers and token minting (`folderBackend.ts:73`, `:127-137`, `:182-385`; `folderUndo.ts:346-352`, `:477`, `:553`, `:593-594`, `:818-827`, `:1156`) | REOPENED |
| Search sends `total` up to 32 MiB in 256-rel batches (`folderclient.ts:22-28`, `:389-396`) | REOPENED |
| `scheduleState.cjs` style: injected `fs`/`randomBytes`, temp+fsync+rename, dir-sync fallback (`:24`, `:167`, `:317-331`, `:501-527`) | REOPENED |
| `.cjs` loaded in vitest via `createRequire` (`envSecretRef.test.ts:20`) | REOPENED |
| Host (Win 11, Node v24.19.0, `%TEMP%` NTFS): unprivileged file/dir symlinks and junctions created; junction `lstat().isSymbolicLink()` true; hard link `nlink 2`; `realpathSync.native` and `fs.promises.realpath` (native binding, source printed) return on-disk case; bigint stats make `mode`, `nlink`, `size`, `ino` bigint; opening a dir -> `EPERM`; `unlinkSync` of a junction and `rmSync` of a tree holding one leave the target; `renameSync` replaces; `O_NOFOLLOW` undefined | CONFIRMED by a scratch probe (`%TEMP%\w1a-probe`, deleted); unprivileged symlinks may be refused on other Windows hosts (hence `skipIf`) |
| MC-14764 caps, MC-14243 revocation at the next call | REOPENED (`Maintainer-Context.md` entries) |
| Ids lowercase UUID, never reissued | INHERITED FROM SIZING |

## Open items

No product questions. Ambiguity resolutions for Gate 1 (non-product):
1. Bounds: DESIGN says "clamps" with `maxFiles <= 10000`, `total <= 16 MiB`; desktop refuses beyond 5000 / 32 MiB. Plan clamps to DESIGN numbers (walk bytes 32 MiB, list cap 5000, perFile 5 MiB as desktop); only `rels > 256` is `invalid`. Search on Node therefore truncates at 16 MiB.
2. Write body > 5 MiB -> `too-large` (desktop `WRITE_MAX`); W1b's raw parser limit stays as DESIGN says.
3. `read-only` precheck for replace/delete of a file without owner write, as desktop.
4. No desktop floor in the workspace (a server-owned folder; DESIGN names none). Walk skips `.git`/`node_modules` as desktop.
5. Gate 1 r3 non-blocking "NFC compare before `not-exact`": adopted in `checkReal`.
6. The engine adds `ensureFolder`, `usage`, `scanRoot`, `parseWriteArgs` so W1b holds no path logic.
7. DELETE: W1b drops the switch row before calling `removeWorkspace`; ops still queued then answer `not-consented` (MC-14243); the running op finishes first (WF2).
8. `removeWorkspace` with a link at `<root>/<id>`: renamed and unlinked, its target untouched (not refused, so a delete never blocks, I14).
9. Engine halves of W1-T6, T7, T9 are tested here; their route halves stay in W1b.
10. `isOn` is synchronous; a W1b that needs it async must say so at its Gate 1.

Artifacts: this file (scratch copy); `%TEMP%\w1a-probe` created and deleted. Repository: no writes (the one Write attempt to the brief's path was denied by the hook).
