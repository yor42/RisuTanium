STATUS: DONE (TS part 6, push through publish). Nothing committed.

## Summary
- vitest src/ts/drive/sync: 17 files, 246 tests pass (203 before). `pnpm check` (8 GB heap): 0 errors, 9 warnings (pre-existing).
- 17 scratch mutants, all killed, files restored (script: %TEMP%\sync3-d6\mutants.py; portable.ts and syncSides.ts verified unmodified by git status).

## Files
- NEW src/ts/drive/sync/syncPush.ts: `pushSnapshot` (withBusy 'sync' + flush + withSyncSession + `finish` hook run inside the session), `pushInSession`, `recoverPending` seam (stub returning {stop:null, reread:false}; part 7 fills the body, `reread:true` makes the page re-read base and view), `stopOf`, `PushError`, `randomSnapId`, `plainOf`, `rootOfPlain`, typed results `Unchanged`/`Published` (Published carries snapId, root, closure oids, baseState, view, build with `held` objects for the repair step).
- src/ts/drive/sync/localState.ts: `PermanentOmissions.sides?` (optional map): a side left out `too-large` counts at its own oid in baseState.
- tests/syncNativeFake.ts: hash check on put (kinds 1,3,4,5 mismatch; tree kinds internal) using the session K_id, class-ordered packs, `packObjects`, persisted `pendingOids`, asset read hook `assetRead`, Rust's literal/hash-named asset re-seal rule, `abandon()` (RETURNED), re-put clears `damaged`; push harness (`pushWorld`, `plainWorld`, `profileWith`, `sideFakes`, `verifyAndAdvance`, ...). Loads the push modules by dynamic import so existing tests that only need the fake do not pull them.
- NEW tests/syncPush.test.ts (16 tests), NEW tests/syncPushRows.test.ts (24), syncDet.test.ts (+3 end-to-end rows).
- syncNative.ts, syncView.ts, syncSession.ts, baseRecord.ts, portable.ts, syncVectors.*: unchanged (no need).

## Rows and mutants (red = scratch mutant fails a repository test)
S3-ORDER M7, M52 (both also break ~40 harness tests since the fake enforces `order`); S3-DEDUPE-R M27, M66 (+ M-s3c2 for S3-RESUME); S3-LOCAL M10; S3-SIDE M30; S3-HASH M36; S3-HASHALL M64 (side and inlay re-read at seal); S3-CARRY M78, M79; S3-OMITLOOP M98 (permanent hash-named), M81 (sentinel side); S3-RESEAL1 M-s3y; S3-PRECOND M-s3k, M-s3l; S3-RESTORESIG M48; S3-DET M8 (end-to-end .rtb round trip and the existing portable one). S3-UNIT: damaged task preset, conversation chunk (entry dropped, named by id), chat chunk -> store-damaged nothing written, damaged committed manifest -> store-damaged, no commit -> stopped; guard tests, no separate mutants run (the omission rules live in S3a portable/exportClosure, whose mutants M-s3m/n/rt belong to S3a). Leaf rule (rebuild once, then `unstable`) and abandoned-pack resend have tests but no named mutant.

## Deviations and decisions
1. Preconditions order follows the plan literally: precondition 1 before recovery (so recovery never writes over a newer view), 2 and 4 before the build, then the no-change check, then precondition 3 (only when something is to be published). A restore of identical content is therefore `unchanged`, not `restore`; S3-RESTORESIG restores other content.
2. `PushDeps` is injected (backend, asset listing, inlay ids/open, side backends, flush, device, now, snap id, freeSpace/onLowSpace); no live binding to page stores (globalApi, rtbExport deps) was written: S4/S7 wires it. Inlays are sealed in memory (no streaming path for huge inlay bodies); Rust still answers `too-large` above its cap, mapped to `too-large`.
3. Verify, advance, own-tip repair, real recovery: not here. `finish` is the in-session seam (`verifyAndAdvance` in the fake harness stands in for part 7 in tests).
4. Dedupe `need` runs in two passes: first-phase objects before `push_begin`, buckets and omittedList after the final entries are known; parents seal with the tree class.
5. Divergence cases for `not-fast-forward`: join, base-gone, ahead, rollback, unrelated, multiple (C3-C6 names are mine; S5 may rename). `needs-choice` cases: table, restore, choice.
6. The harness avoids importing `inlayBackupExport` (its page imports need a browser); the fake's inlay `open` reads the record via `readAppInlayRecord` and the body whole. Test files mock `appStore` and `localforage`; the real writeAppInlay is used.
7. CRLF restored on all my files; LF used while editing.

## Rows left for part 7
S3-VFKEEP, S3-VFNULL, S3-VFNOADOPT (recovery with `verifyFailed`; the skip lives in `ignoredRoots`, already used by precondition 2 and the view; `supersedes` already includes `verifyFailed` in publishBuild), S3-OWNTIP (repair), S3-RESUME verify half (E-d is Rust). Not tested: the tauri invoke wrappers; carry of an unreadable side with a `verifyFailed` parent.

## Open items for review
- `Sealer.assets` aligns put answers to requests by order; a RETURNED group requeues the current request and any earlier sealed asset it names. Rust's exact RETURNED contents were read from push.rs `settle`, not run against Rust.
- `rehashedSize` issues an extra `hash_assets` for a literal asset whose oid changed at its second seal.
