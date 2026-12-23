STATUS: PARTIAL (every row of part d3 is green; `pnpm check` has 1 error in a file outside this part's ownership, amendment requested below)

# S4a-1 part d3: the TS native layer, the push gate, the fake and the vectors

Branch claude/sync4a, base ab25a6f20, uncommitted, nothing staged. All files LF (CR count 0 in every file touched).

## Files (git diff --numstat; new file wc -l)

| file | added | removed |
|---|---|---|
| src/ts/drive/sync/syncNative.ts | 334 | 0 |
| src/ts/drive/sync/baseRecord.ts | 135 | 2 |
| src/ts/drive/sync/syncPush.ts | 7 | 2 |
| src/ts/drive/sync/tests/syncNativeFake.ts | 349 | 23 |
| src/ts/drive/sync/tests/baseRecord.test.ts | 101 | 2 |
| src/ts/drive/sync/tests/syncPushRows.test.ts | 78 | 3 |
| src/ts/drive/sync/tests/syncVectors.test.ts | 452 | 0 |
| src/ts/drive/sync/tests/syncVectors.json (diff total 3,313: d2's rust.s4a 2,668 + my ts.s4a 645) | 645 | 0 |
| src/ts/drive/sync/tests/syncNativePull.test.ts (new) | 469 | - |

Production about 476 lines (syncNative 334, baseRecord 133 net, syncPush 5 net), tests about 1,170 plus the JSON section.

## What was built

- syncNative.ts: types (`PullBeginBody`, `PullPre`, `PullReplacing`, `LocateReply`, `StageReply`, `StageReadReply`, `ProbeAnswer`, `PullFree`), `RecoverReply.stagesRemoved`, constants `PULL_OID_BATCH` 512, `KEY_CAP` 4096, `PROBE_BODY_CAP` 4 MiB, `PROBE_MAX_KEYS` 65,536; pure encoders `encodeSnapOids`, `encodeStageRead`, `encodePullBegin`, `encodePullReplacing`, `encodeProbeKeys`; position-and-oid-checked decoders `decodeLocates`, `decodeStaged`, `decodeHeads`, `decodeStageRead(bytes, plainLen)`, `decodeProbe`, `pullFreeOf`, every malformed or out-of-place reply `SyncNativeError('internal')`; `probeKeyViolation(key, platform)` (assets/ prefix, `KEY_CAP`, `tauriAddressableViolation ?? tauriCreatableViolation`); nine wrappers on `SyncSessionNative` and `tauriSyncSessionNative` (`locate`, `leafHead`, `stageObjects` split at 512 and joined in order; `stageRead`, `pullBegin`, `pullAddReplacing`, `pullDrop`, `pullFree`, `pullProbeKeys` split at 65,536 keys and `PROBE_BODY_CAP`, a native `bad-request` or a key over `KEY_CAP` answered `internal`). `readObjects` is not split (N15: the pull batches at its own calls, S4a-2).
- baseRecord.ts: `PendingSummary` carries `target`, `pre`, `replacing`, `committing`, `landed`, `sideStarted` (null, [] and false for a push pending); strict parsing, a malformed member makes the record `damaged`; `baseReadOf(reply)` factored out of `readBase`; `pullBeginRefusal(read, {newer, rootIds})` in Rust's N1 order: damaged record, newer view, pull pending, push with choice, present not verify-failed push root.
- syncPush.ts: `pull-pending` in `PushStopCode` and `STOP_CODES`; the pending-state gate (`pending.kind === 'pull'` stops `pull-pending`) after the reread block and before precondition 2.
- syncNativeFake.ts (the mirrors N1-N5, N7-N12 name, nothing else): `FakePending` carries the pull members; `pullBegin` (stale stop, `pullBeginRefusal`, N9 over its stage-dir set, hand-on of a push pending's packs), `pullAddReplacing`, `pullDrop`, `recover` (view `newer` after the record checks, N9 and `stagesRemoved`, `kind === 'push'` filter), `pushBegin` refuses a pull pending after its record and view checks; `locate` (bad-only from a `bad` set, damaged located good), `leafHead`, `stageObjects`, `stageRead` (stage map, `stageDamaged`, `stageChunk`), `pullFree`, `pullProbeKeys` over `FolderModel` (N12); `failAt(command, code)` limited to the codes a seam line lists plus `busy` and `session-gone`; `oidCounts` per-request oid count log (also for `readObjects`).

## Tests added

- baseRecord.test.ts: S4a-RECORD page half (round trip through the fake, push pending has no pull member, 12 malformed members `damaged`), T1 `pullBeginRefusal` arms (a) to (e), order of damaged before newer, no record/no pending.
- syncNativePull.test.ts (new, 33 tests): S4a-REPLY wrapper half over a recording `invoke` mock: constants, byte layout of every encoder, 1,025 oids sent as 512/512/1 for `locate`, `leafHead`, `stageObjects` (token and snapId in every request), empty list sends nothing, swapped/repeated/short/long/cut replies, unknown status bytes, second-batch misplacement, `stage_read` empty/overlong/unknown, `pull_begin` reply, `pull_free` mapping, probe splitting (65,537 keys; 1,100 keys of about 4,000 bytes within the body cap), probe reply length/byte, `bad-request` to `internal`, `io`/`session-gone` pass through, `probeKeyViolation` including 4,096 admitted and 4,097 refused; fake mirror tests (locate bad-only/damaged, leafHead, stage map and chunks, `failAt`, folder model probe).
- syncPushRows.test.ts: S4a-PUSHSTOP: reachable device state (real S3 pushes of R and T, A's record put back, fake `pullBegin`): `pull-pending` not `not-fast-forward`, no `listSized`, `recover` once, no begin/put/prepare/publish/verify/advance in the log, record deep-equal, ordinary close; the join arm; a control without the pending (`not-fast-forward`); the wire arm (`stopOf` of a native `pull-pending`).
- syncVectors.test.ts + syncVectors.json: `ts.s4a` producer (bodies for locate, leafHead, stageObjects, stageRead, addReplacing, pullBegin, probe; keyCases for `posix` and `windows` over the whole parity table plus the 4,096/4,097-byte, temp-like, NFD and `assets/` keys, 2 x 108 cases; limits); `rust.s4a` consumer: DS1-DS13 (page reader over the `base_read` bytes, `pullBeginRefusal` against Rust's `pullBegin` answer, the fake loaded with each case run through `pullBegin`, `pushBegin` with and without choice, `recover`, `addReplacing` x3, `pullDrop`: answer, record without `startedAt`/`table`, stage dirs equal Rust's), replies (locate, leafHead, stageObjects, stageRead, probe, free), `folderCases` replayed on `FolderModel`, `limits`. S4a-PACKS TS half (DS7 and DS9).

## Red evidence (before any production change; outputs in the session scratch dir)

Test rows and the fake were written first; production files were the ab25a6f20 text (saved copies). `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/{baseRecord,syncNativePull,syncPushRows,syncVectors}.test.ts`: `Tests  86 failed | 70 passed (156)`, 4 files failed. Excerpts: `TypeError: pullBeginRefusal is not a function` (fake `pullBegin`, S4a-PUSHSTOP x3), `TypeError: pullFreeOf is not a function`, `TypeError: actual value must be number or bigint, received "undefined"` (limits), and the one behavioural red: `AssertionError: expected { code: 'internal', ... } to deeply equal { code: 'pull-pending', ... }` (the wire arm: `stopOf` mapped the code to `internal` before `STOP_CODES` listed it). The rest are the compile-level absence of the new exports, not behavioural reds; the behavioural reds are the scratch mutants below.

## Green

- The same four files: 156 passed. After writing `ts.s4a` (`SYNC_VECTORS_WRITE=1`, only the `ts.s4a` section changed: every other `ts` member and all of `rust` compared equal before and after).
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 19 files, 390 passed (S3: 293 before this part).
- `cd src-tauri && cargo test --lib --locked sync_folder::tests_vectors`: 14 passed; the `ts.s4a` consumer ran on the real section (no "no ts.s4a section" note). `cargo test --lib --locked sync_folder`: 360 passed, 0 failed, 1 ignored.
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: 1 ERROR, 9 WARNINGS (the warnings are existing svelte and tsconfig warnings in files this part does not touch). The one error: `src/ts/drive/sync/syncSession.ts 34:7 "Type ... is missing the following properties from type 'Record<keyof SyncSessionNative, true>': locate, leafHead, stageObjects, stageRead, and 5 more"`. See the amendment request.

## Mutants (scratch copies of the production and fake files, each restored and `cmp`-checked; script in the session scratch dir)

KILLED, with the failing row: MA21a (decodeLocates position/oid unchecked), b/c (probe length, unknown byte), d (free negative kept), e/f (stage_read empty, overlong), g (probe bad-request not mapped), h (locate unknown status), i (leafHead deferred status), j (pullBegin reply unchecked): S4a-REPLY; MA39a (`pull-pending` out of `STOP_CODES`): S4a-PUSHSTOP wire arm; MA39b (gate absent; gate after precondition 2): S4a-PUSHSTOP both stop arms; MA82 (no `KEY_CAP` bound): the committed `ts.s4a` keyCases and `probeKeyViolation` rows; MA83a-e and two extras (verify-failed root counted present; newer before damaged): S4a-VEC decisions DS8, DS10, DS11, DS12, DS4, DS7/DS9 and the T1 unit rows; MA86a-e (stage_read chunk big-endian, probe length big-endian, pull_begin member renamed, stage request order, replacing member renamed): the encoder rows and the vectors; MA100a-e (batch 513, no split, join reversed, probe body cap and key count ignored): S4a-REPLY and `ts.s4a` limits; fake mirrors MAF1 (packs dropped), MAF2 (recover resumes a pull), MAF3 (orphan stage kept at `pullBegin`), MAF4 (no pull refusal in `pushBegin`), MAF5, MAF6 (drop keeps the stage), MAF7 (recover ignores a newer view), MAF8 (locate answers a bad oid good): S4a-VEC, S4a-PUSHSTOP, the fake-mirror rows.
First pass survivors: MAF8 (no TS row read the fake's bad-only arm): fixed by the fake-mirror test, killed on rerun. A "batch reply length unchecked" variant in `inOidBatches` survived because each decoder already checks its own length (equivalent): the dead check was removed.

## Rows

S4a-PUSHSTOP, S4a-VEC (TS producer and Rust consumer, both suites agree on `syncVectors.json`), S4a-REPLY (wrapper half), S4a-PACKS (TS half), S4a-RECORD (page half), T1 classifier units, ALL-1 (S3 suites unchanged and green).

## Deviations and reasons

1. `leafHead` returns `ObjRead[]` (the `read_objects` frame type; ok carries the head in `plain`), not a new type. `decodeHeads` refuses `deferred` and `tooLarge`.
2. `stageRead(token, snapId, oid, chunk, plainLen)` takes the object's size so the wrapper can refuse a chunk longer than the object (plan N8: "runs past plainLen"); the plan names no signature.
3. `pullProbeKeys` answers `internal` for a native `bad-request` inside the wrapper, so T11's row is testable at the wrapper; the stop map in S4a-2 would also map it.
4. `pullBeginRefusal` checks the damaged record before the newer view (N1's own order); T1's table lists newer first, the states are disjoint so no row differs.
5. The fake's view `newer` for a decision case: Rust's `newer` is its envelope-level judgement (DS11's root still opens `ok`), so `loadDecision` sets the fake's `newerIndex` from the case's `newer`.
6. The `FolderModel` class (N12 mirror) sits in `syncNativeFake.ts`; the S4a-2 store wrapper is not built here (not in this part).
7. `syncVectors.json`: the producer test writes the whole `ts` object, so `ts.s4a` came from the existing S2 producer test, as `rust.s4a` did.

## AMENDMENT REQUEST (blocks `pnpm check` 0 errors)

- Concrete failure: `pnpm check` reports 1 error, `src/ts/drive/sync/syncSession.ts` 34:7: the `COMMANDS` record is typed `Record<keyof SyncSessionNative, true>` and does not list the nine new commands.
- Causal link: S4a-1 adds `locate`, `leafHead`, `stageObjects`, `stageRead`, `pullBegin`, `pullAddReplacing`, `pullDrop`, `pullFree`, `pullProbeKeys` to `SyncSessionNative` (plan: the pull runs through `withSyncSession` and `session.native`). `serialNative` builds its wrapper only from the keys of `COMMANDS`, so without them the page's `session.native.locate(...)` is undefined at run time as well as a type error. No vitest row sees this (rows call the fake directly or `tauriSyncSessionNative`, not `serialNative`).
- Smallest coherent correction: in `src/ts/drive/sync/syncSession.ts` add `locate: true, leafHead: true, stageObjects: true, stageRead: true, pullBegin: true, pullAddReplacing: true, pullDrop: true, pullFree: true, pullProbeKeys: true` to `COMMANDS` (one line), plus one row in `syncSession.test.ts` that `serialNative` serializes a pull command (it does for the S3 ones). The file is outside this part's write ownership, so it is not edited.

## Open issues

1. Commit 1's Gate 2 needs the amendment above applied before `pnpm check` is clean.
2. `syncVectors.test.ts` reads `rust.s4a.decisions` for the DS cases; the Rust producer's `startedAt`/`table` exclusion is why `recordAfter` strips both. No other open item.
