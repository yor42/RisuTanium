IMPLEMENTED, NOT COMMITTED. All three required runs green.

# sync3-s3b-fix5: per-ref identity through seal -> outcome -> final entries

## Summary
- Spec: Agents/stages/410/S3-advisor-r1.md plus G2D-1. Per-ref identity (asset key / side id / inlay id) now runs build -> Sealer -> outcome -> final entries -> buckets / side map / root. oid is used only for need/presence, pack-level dedupe and answer matching.
- Runs (worktree C:\Projects\RisuAI\.claude\worktrees\sync3):
  - `cargo test --lib --locked sync_folder` (src-tauri): 290 passed, 0 failed (289 before + the new pinning test).
  - `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 18 files, 293 passed (281 before + 12 new).
  - `pnpm check`: 0 errors, 9 pre-existing warnings.
- No `any`, no `unsafe`, no wire/pack/index/root/envelope change; Rust production code untouched (push.rs only mutated and restored for a mutant; `git status` shows it as already staged by someone else: not mine).

## Files changed (all under the sync3 worktree)
- src/ts/drive/sync/syncPush.ts (CRLF kept): `PushBuild.refs` (new; `held` is tree objects only); `refOf`/`assetRef`/`inlayRef`/`sideRef`/`uniqueRefs`; Sealer rewritten (`outcomes` per ref with size, `holds`, `bind`, `memory` groups by verified claim and hashes sides/inlays on the page at seal, `settle` per group, `moved` replaces `mismatch`, `assets` = one request per oid group read from its first member with the rest requeued, round cap counts only handed-back rounds, `settleAsset` async, `sealedSize` replaces `rehashedSize`); `publishBuild` (distinct-by-oid need, per-ref `outcomeOf` that throws `internal` on a missing outcome, `nameSealed`, pre-publish net, `counts.bytes` from final-entry sizes); `holdableOf` / `repairOwnTip` (every ref claiming a missing oid is a candidate; repaired = an object under the missing oid itself is held).
- src/ts/drive/sync/tests/syncNativeFake.ts: `packHolds`; `store` and `putAsset` answer OK unread for an oid the open pack holds (matches pack.rs `begin_object` Duplicate + push.rs `settle` `AddErr::Duplicate => PUT_OK`).
- src/ts/drive/sync/tests/syncPushRows.test.ts: new `S3-REF` describe (11 tests) plus imports.
- src/ts/drive/sync/tests/syncRecovery.test.ts: D7 test in S3-OWNTIP plus imports.
- src-tauri/src/sync_folder/tests_push.rs: `s3_ref_a_second_request_for_an_oid_the_open_pack_holds_answers_ok_under_it_without_its_bytes_being_checked`.
- Not touched: portable.ts, buckets.ts, syncSides.ts, stateDigest.ts, syncNative.ts (no Rust size field: took the advisor's no-Rust-change fallback), lib.rs, syncPush.test.ts, buckets/syncSides tests.

## The 9 places to change (D1..D9)
D1 held per slot kind -> `refs`; D2 outcomes per ref; D3 final entry by ref; D4 missing outcome now `internal`; D5 claim collision binds instead of dropping (groups form at send time); D6 size travels with the outcome (inlay/side: length of bytes in hand; asset: planned size at claim, else size from a hash accepted only when its oid equals the sealed oid, otherwise `changed`); D7 repair per ref, counted only at the missing oid; D8 `uniqueRefs`/groups instead of oid-keyed queue dedupe (`unique` stays for tree objects); D9 bytes from final entries. The 9 judged-safe items (S1..S9) untouched; S1 holds by construction (one frame per distinct claim per put call, stated in a comment).

## Probe outcomes (each written first; run on the pre-fix code, %TEMP%\sync3-fix5\red1.txt)
- G2D-1 duplicate literal assets, read key changes (dup-a): RED. Green after.
- G2D-1 duplicate literal assets, unread key changes (dup-b): control variant passes on both bases; test rewritten to pin the accepted limitation (root carries the hashed value, next run pushes the change). Green after.
- G2D-1 7 empty sides, vectors record at pushBegin: RED (side.iris named the vectors body). Green after: exactly one side binds.
- A side that is not the last empty one changes during the push (iris): RED (iris stayed empty). Green.
- D5 two sides with different bodies converging to one body: REPRODUCES (`stopped verify-failed` pre-fix). Green: published, one oid, closure stored, base advances.
- D6 inlay re-sealed to a longer body (record and body rewritten, as a real rewrite is): REPRODUCES (bucket size 90 vs sealed length 104). Green. A body-only change cannot reach it: `deps.inlays.open` refuses a body whose length differs from the record.
- D7 repair, missing literal asset whose file changes before the repair seal: REPRODUCES (`{ repaired: 1, gone: 0 }` instead of `{ 0, 1 }`). Green.
- Tree-stage handback (script: the bucket put returns RETURNED for a sealed asset): pre-fix code PUBLISHED a root naming a handed-back object; now `internal`, no root.
- D4 on its own (missing outcome read as ok): not reproducible by itself; no path loses an outcome except through D5 (covered by the combined mutant). Reported as defensive.
- Shared-oid inlays: premise unreachable (inlay id is inside the hashed plaintext). Guard test only (passes before and after).
- Back-to-back abandoned packs: existing tests (two abandoned packs, abandonment in the inlay put, G2C-1, shared oid abandoned) stay green; added a 40-key group whose members all change (larger than batch 16 and round cap 32): RED pre-fix, green now.
- S2 fake vs native: pre-fix fake answered MISMATCH/re-hash for a repeated oid in an open pack; Rust answers OK under that oid. Fake aligned (guard test via the fake); Rust pinning test added (passes before and after: it pins existing native behaviour; killed by a mutant, below).

## Mutants (scratch copy %TEMP%\sync3-g2d\wt, restored by hash; script %TEMP%\sync3-fix5\mut.ps1, output mut-out.txt / mut-out2.txt)
- KILLED: diverged member's oid applied to its group; group not sealed again after its read member leaves; claim collision dropped; claim collision dropped + missing outcome read as ok; size from plan after re-seal; repaired counted on status; member rotation counted against the round cap; pre-publish check removed; page hash at seal removed; size accepted without the oid check; fake no longer answering a duplicate OK.
- Rust mutant `AddErr::Duplicate => PUT_MISMATCH` in push.rs: killed by the new Rust test (289 passed, 1 failed), then restored; 290 passed after.
- SURVIVED: missing outcome read as ok alone (unreachable once collisions bind; the combined mutant is killed); removing the bind-without-send for an already sealed claim (equivalent: the object is offered to the pack again, which answers OK for a duplicate). Outcomes keyed by planned oid: no longer expressible; the dup-a, 7-side and D5 tests are its reproducers and were red on the old keyed code.

## Accepted limitation (from the report)
A ref sharing its planned oid with the asset ref that Rust reads is not re-read at seal; the root carries its hashed value (consistent, object exists) and the next sync pushes a later change (a test pins it). Does not apply to sides and inlays (page hash at seal).

## Not addressed
- `rehashedSize` removed; its extra hash call survives as `sealedSize` (no Rust size field added).
- Round-3 editorial items E-1..E-3 are outside this brief.
