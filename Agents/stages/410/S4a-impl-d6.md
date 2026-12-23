# S4a-2 part d6 implementation report (the TS pull, step 1 to 3)

Status: DONE with deviations (below). Worktree RisuTanium-sync4a, HEAD 3efe3952e, S4a-2 uncommitted. No git writes. LF, ASCII (file(1), grep CR = 0 on every file I touched).

## Files
New: `src/ts/drive/sync/syncPull.ts` (949 lines), `src/ts/drive/sync/tests/syncPullRows.test.ts` (1,722 lines, 124 tests).
Edited by d6 (S4a-1 leftovers and S3 leftover): `src-tauri/src/sync_folder/pull.rs` (1/1, probe doc), `tests_pull.rs` (2/2, doc and test name), `tests_vectors.rs` (new consumer asserts and three should_panic tests), `src/ts/drive/sync/tests/syncNativePull.test.ts` (3/3, comment and two titles), `tests/syncVectors.test.ts` (`family()` helper), `tests/syncPushRows.test.ts` (E-2 row, E-3 wording).
`syncPull.test.ts` (d4's file) is NOT edited: every `pullRun`-level row shares one harness (two PCs on one fake folder, real S3 push, N12 store wrapper) and sits in `syncPullRows.test.ts` (deviation 7).
Pre-existing edits (d1-d5) preserved: `inlayPlain.ts`, `syncPush.ts`, `tests/inlayPlain.test.ts`, `frame.ts`, pullClasses/pullTree and their tests untouched.
`git diff --numstat` (tracked, whole S4a-2 working tree): pull.rs 1/1; tests_pull.rs 2/2; tests_vectors.rs 54/13; inlayPlain.ts 32/17; syncPush.ts 57/15; tests/inlayPlain.test.ts 42/1; syncNativePull.test.ts 3/3; syncPushRows.test.ts 40/2; syncVectors.test.ts 12/10; frame.ts 26/9.
New files (wc -l): pullClasses.ts 417, pullTree.ts 344, syncPull.ts 949, tests: pullClasses 550, pullTree 286, syncPull 219, syncPullRows 1,722. Added lines of S4a-2 so far: about 4,760 (269 tracked + 4,487 new) against the ruled 5,150 (trigger 7,725). No size ask.

## API (for S4b)
`pullRun({slots, session, password, deps, snapId, slotOptions})` -> `{kind: 'unlock'|'stopped'|'declined'|'prepared'}`; `pullPrepare(session, deps, snapId)`; `targetRootOf(view, snapId)`; `pageLegacyInlayIds()`. `PullDeps extends PushDeps` plus `store` (ByteStore with `openWriter`), `legacyInlayIds`, `platform`, `noteAndSettle`, required `onLowSpace`, optional `readObjectCap`. `PullPrepared`: snapId, root, device, tree (TargetTree), items (asset/inlay/side/omit with cls, targetOid, preOid, staged, written), leaves (oid, local tail or null, staged), decision `base`, `pre`, `packs`, `ignored`. `PullStop {code, detail?, ref?, device?, createdAt?, count?, keys?}`; discard close for `newer`, `damaged/key` and `declined` (decided in `pullRun`).

## Red / green
Red (behaviour absent): scratch copy of the tree with `syncPull.ts` deleted, `vitest run src/ts/drive/sync/tests/syncPullRows.test.ts`: suite fails to import `../syncPull` ("Tests no tests", 1 failed file). I wrote production code before the rows were complete (process deviation: the red run is the scratch-without-module run, the per-row red evidence is the mutant table).
Green: `vitest run src/ts/drive/sync` -> 23 files, 607 tests passed. Plus store2 rtb/frame suites (`rtbClosureVerify`, `rtbExportClosure`, `rtbReferencedSet`, `rtbRestoreBuild(.property)`, `rtbUnitAlone`, `rtbUnitCheck`, `formatFrame`, `formatGoldenVectors`, `formatRefCodec`): 33 files, 1,049 passed, 9 skipped (with the sync folder in one run). `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: COMPLETED 12385 FILES 0 ERRORS 9 WARNINGS (all pre-existing: svelte `state_referenced_locally` in fixtures, tsconfig overwrite notes). `cargo test --lib --locked sync_folder` (from src-tauri): 369 passed, 0 failed, 1 ignored.
S4-RESTORE guards (`restoreClears*.test.ts` x6, `rtbRestoreInstall.svelte.test.ts`): on this host (node v26.15.1) a plain run FAILS (4 suite loads with `localStorage` undefined, 47 + 4 test failures: "the preparation ended ended"); the same failures occur on a `git archive` of ab25a6f20 in scratch (pre-existing, not S4a). With `NODE_OPTIONS=--localstorage-file=<scratch file> vitest run --no-file-parallelism`: 7 files, 119 tests passed. A parallel run with that flag races on the one sqlite file ("database is locked"). CI is the arbiter.

## Mutants (scratch copy of the tree under the session scratchpad, never the worktree; each edit applied to `syncPull.ts` or `syncPush.ts`, run against syncPullRows + syncPull tests; `mut-results.txt` kept in the scratchpad)
KILLED: MA3, MA6, MA7, MA8, MA11, MA12, MA13, MA14, MA16, MA25, MA26 (stage bytes dropped), MA26b (additive bytes dropped), MA28a (declined without discard), MA28b (ask after pull_begin), MA30a, MA30b, MA32a (larger of two), MA32b (null as 0), MA33, MA42, MA73, MA74, MA36a, MA36b, MA61 (asset route and inlay route), MA37, MA38, MA35 (key stop never raised), MA48a/b/c, MA45a, MA45b, MA45b2, MA45c, MA50, MA62, MA63, MA64, MA67, MA70, MA71, MA84, MA85, MA87, MA89 (re-check), MA90a, MA90b, MA91a, MA91b, MA93, MA94, MA94b, MA96, MA97, MA98a, MA98b, MA99a, MA99b, MA102, MA105, M26, M51, M95, M96, and S3 M15 (E-2 row: killed by the new test in syncPushRows).
First run survivors, then fixed by tests: MA45a/MA45b (the build re-read the same bad commit key and stopped alike: `commitWith` now answers only the decision read), MA89 (new T12 re-check row with a key the store reports present and Rust cannot read).
SURVIVED, equivalent: MA46 (T2 `checkReqTokens` `damaged` mapped to ok): `classifyRoot` already makes a root whose manifest `req` is not a list of strings `damaged`, so `targetRootOf` answers null and the stop is `order` first; the arm is unreachable through the view (see deviation 2). MA22 call-site net (`oneClassEach` in syncPull): not run as a mutant; every class source gives one class per ref and no row can make a bucket repeat a key (`parseBucketBody` refuses it), the function itself is killed by pullClasses.test.ts (d5).
Not mutated in this part (killed by earlier parts or Rust): MA17, MA18, MA41, MA44, MA51-MA59, MA65 (pullClasses.ts, d5), MA34, MA47, MA75, MA92 (pullTree/inlayPlain, d4), MA21, MA100 (wrapper, S4a-1), MA48 stop shape is here (killed above).
Vector consumers (S4a-1 leftover): TS consumer: scratch JSON with `rust.s4a.replies.locate` and `.probe` emptied -> 2 failed ("rust.s4a.replies.locate holds at least one case"). Rust consumer: scratch copy with the asserts removed (compiled in `$scratch/mut/src-tauri`, shared target dir) -> the three new should_panic tests FAIL (3 failed, 1 passed); with the asserts: pass.

## MC-329 table per row
| Row | Met | Where |
|---|---|---|
| S4a-EARLY (P20, T1, MA84, MA85) | met | five record states + view newer + damaged record + snapId with no/damaged root: code, close, `readRequests` equal readView's own, no listing/probe/begin/ask, record bytes equal |
| S4a-LOWSPACE (T13, MA25, MA26, MA28, MA32, MA50) | met | exact estimate computed from the fixture's staged objects + additive bytes; Cancel declined with discard and nothing written; equal/unknown/one-unknown/smaller-of-two; ask after refusals |
| S4-MISS (T3, T6, T7, T8) | met | bucket, asset, leaf (count 1 and 2), leaf above cap dropped at the head read |
| S4-DAMAGED (T3, T6, T7, T8) | met | bucket, leaf, leaf above cap, bad-only (no read of it) |
| S4-TOONEW | met | root max, unknown req, too-new parent, leaf at/below cap, leaf above cap (head), newer wins over damaged; discard close, nothing written |
| S4a-FRAME (a)-(d) | met | bad CRC/magic leaf, header CRC/magic/fmt 0 above cap, parent bad CRC, parent body not parsing |
| S4a-REQ | partly: see deviation 2 | non-list/non-string req = damaged root = `order` |
| S4a-BASEREAD (T4) | met | too-new (discard), absent, damaged, no current manifest; only the decision read answers wrong |
| S4a-DECIDE (MA3) | met | later reads bump seq; `pre.baseSeq` is the first read's |
| S4a-BUILDSTOP (T5) | partly: see deviation 3 | local newer unit (discard), damaged chat chunk (store-damaged), base table newer (discard); the second `RebuildSignal` -> `unstable` arm is not reachable |
| S4a-KEYS / KEYSET / KEYFOLDER (T10, T11) | met | five-key stop sorted count 5 not probed; fold, folder-case, NFC/NFD, group of three, file/folder both origins, colon pair, omitted+bucket pair, posix and windows; not-stopped arms; empty/temps-only folder, each alone, key under empty folder written, probe set exact, rule-4 + rule-5 one stop, probe io/session-gone/bad-request, cannot-hold; discard close and nothing written asserted |
| S4a-HASHBIND, S4a-BIND, S4a-SIZEKIND | met | lying hash-named entry, bucket size, inlay at asset position, inlay meta id |
| S4a-SIDEIDS, S4a-A1C6 | met | three ids ignored and counted; omitted asset/inlay recorded at local oids, unit not recorded, synced side in neither map recorded |
| S4a-LEGACY (T12) | met | production `pageLegacyInlayIds` over the mocked LocalForage: replacing with null preOid, not written; failed listing io before any write |
| S4-NOTE, S4a-ORDER | met | note < has < open < finish per key; pull_begin < first stage < first write |
| S4-INLAY | met | blob, string, string16 read back at the target oid; the write waits for `withInlayLock` |
| S4a-BIG (T9, T15) | met | stage_read chunks (stageChunk 8, cap 10), non-canonical head above and below the cap, three stage-failure arms for an asset and an inlay (io naming the ref, writer aborted, no finish, pending kept, later key not written) |
| S4a-NESTED | met | writer opened in `assets/sub/` |
| S4-LITERAL, S4-SPLIT, S4-NOMIX (pre-commit) | met | other-bytes literal, hash-named other size, existing inlay, unreadable local value; moved inlay (stage then append) and own-bytes inlay (skipped); replacing set names all |
| S4a-MOVEASSET (MA13, MA36, MA62) | met | (a) other bytes, own bytes, hash-named same/other size, T12 unreadable; (b) between has and finish |
| S4a-INVREF | met | K1 equal / K2 additive, both additive, K2 other bytes, side differing |
| S4a-UNREF / HASHRULE | met | |
| S4-PRECHECK (T15) | met | damaged replacing envelope; missing after pull_begin at stage and at read |
| S4a-WRITEFAIL (B7) | met | folder made at the key |
| S4-GRANTS (pre-commit) | met | every store op under assets/ or inlays/, whole writes only inlays/, side stores byte-equal |
| S4a-CRASH (K2, K3, K6, K9) | met | named crash points; K6 rerun after `pullDrop` finds the first key equal; K9 crash in the moved stage call and an append refused |
| S4a-PUSHAFTERPULL | met | A pushes R, B pushes T on R, A's record put back, A pulls (prepared), A's push stops `pull-pending`; no verify/advance/hash; pending equal |
| S4a-NET (MA102) | partly | 1,025 additive assets: no `readObjects` above 512 oids; the "ref without an outcome -> internal" arm is unreachable (see MA22 note) |
| S4-LOCATIONS TS arm | not built, by plan | Rust only |
| S4a-E2 (S3 M15), E-3 | met | held RETURNED for the inlay inside the drain's asset put; M15 killed; wording of the not-read test |
| S4-RESTORE / ALL-2 | met with a host caveat | see Red / green |
| Leftovers: `cannot` -> `cannot-hold` renames; vector consumers fail on an empty/missing family | met | pull.rs, tests_pull.rs, syncNativePull.test.ts; syncVectors.test.ts `family()`; tests_vectors.rs asserts + 3 should_panic tests; cargo 369 passed |

## Deviations and amendment requests
1. `PullDeps extends PushDeps` (device, writer, now, newSnapId stay required). `LocalRun.deps` is typed `PushDeps` in syncPush.ts (read-only for me); loosening that type to the four members the build reads would let `PullDeps` drop them (amendment request, small).
2. T2 `damaged` and S4a-REQ: `classifyRoot` rejects a manifest `req` that is not a list of strings, so the view reports the root damaged and the pull stops `order` before step 1.2. The `checkReqTokens` `damaged` arm stays in the code (defence in depth) and is unreachable; MA46 is equivalent. The plan's S4a-REQ premise ("patched root: damaged/invalid") is wrong against source.
3. T5 `unstable`: `RebuildSignal` is thrown only by the sealer; `buildLocal` seals nothing, so the pull cannot raise it. No arm, no row; the plan's "second RebuildSignal -> unstable" (S4a-BUILDSTOP, MA87 second half) has no reachable producer.
4. The decision read is a local `decisionBaseOf` (same rule as `baseOfRead`, built on `classifyCommitRead`) with `import type { BaseRead }` from rtbRestoreHold: importing `baseOfRead` pulls `alert`/`platform`/`globalApi.svelte` and fails under node (`window is not defined`). Drift risk against `baseOfRead` has no parity test (that module cannot load in node).
5. `noteAndSettleAssetWrite` is injected as `deps.noteAndSettle` (importing `globalApi.svelte` into the pull would load the app); the page binds it at S7. `platform` is a dep (d5 deviation 1 resolved this way).
6. `count` of `missing`/`damaged` stops: the number of objects of that finding (walk stops: 1; locate: the number of oids missing/bad-only/lying; leaves: findings of the chosen code; stage: same). Priority when several kinds meet: locate missing > bad-only > invalid; `newer` over everything among leaves.
7. Rows live in `syncPullRows.test.ts` only; `syncPull.test.ts` is unchanged.
8. Process: production code was written before the rows were finished; red is shown by the scratch copy without the module and by the mutants, not by a per-row pre-fix run.
9. Cargo run for the Rust mutant used the worktree's `src-tauri/target` as `CARGO_TARGET_DIR` from a scratch crate path (untracked build output only).

## Assumptions
Moved-asset hash-named re-check uses a fresh `deps.assets.listSized()` for the present key's size (a key missing from that listing is moved with preOid = the name oid). A legacy-only inlay at the re-check is moved with a null preOid without reading it. The window read for additive objects at or below the cap holds at most 512 oids / 32 MiB of planned plaintext, so Rust's reply cap never defers one.
