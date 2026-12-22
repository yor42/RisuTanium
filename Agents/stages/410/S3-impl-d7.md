STATUS: DONE (TS part 7: recovery, verify, advance, own-tip repair). Nothing committed.

## Summary
- vitest src/ts/drive/sync: 18 files, 267 tests pass (246 before). `pnpm check` (8 GB heap): 0 errors, 9 warnings (pre-existing).
- 14 scratch mutants, all killed, files restored byte for byte (script %TEMP%\sync3-d7\mutants.py asserts the restore; portable.ts and tips.ts show no git change).
- The earlier blocked report is superseded. Its incident (sed line-ending round trip) left the bytes as found; no shell writes to repository files since the grant.

## Files
- src/ts/drive/sync/syncPush.ts: `recoverPending` real; `finishPush` (default `finish`); `repairOwnTip`; `RepairReport`; `Sealer` repair mode (`rotted` set; a leaf that does not seal under its hash is noted, not rebuilt around); `runOf`, `holdableOf` helpers. `Unchanged.repair?`.
- tests/syncNativeFake.ts: `recover` no longer creates a record and answers newer/base-damaged like Rust; `pushVerify` fails for a root that is not ok and records `verifiedClosures` (snapId + closure oids); repair flush no longer marks oids as pending; `verifyAndAdvance` removed (the harness default is now the real `finishPush`).
- tests/syncPush.test.ts: removed the `verifyAndAdvance` use. NEW tests/syncRecovery.test.ts (21 tests).
- syncNative, syncView, syncSession, baseRecord, tips, syncPushRows: unchanged.

## Design as built
- Recovery (D4.12): `native.recover` every run, after precondition 1 (a `newer` stop issues no recover: E3-1). Rust does the cleanups and classification. The page acts only on `present` and a snapId not in this PC's `verifyFailed` (page-side guard besides Rust's `verify-failed` action): `pushVerify(view closure of the root)`; pass -> `pushAdvance` with `pending.baseState` whatever the local state; `verify-failed` -> nothing more, the record then names it and the run supersedes it. Either way `reread: true`. `absent`/`verify-failed`/`none` do nothing (`push_begin` carries the packs).
- Finish: published -> `pushVerify(closure)` (reused oids included), `verify-failed` -> `stopped('verify-failed')`, base unmoved, nothing else runs; pass -> `pushAdvance`. Unchanged -> own-tip repair.
- Own-tip (D4.13): closure of the base root from the view, `need` per oid; missing/damaged ones the build holds (held objects plus buckets and omitted list rebuilt from the build) are sealed in repair mode in class order, `repair_end`; the rest counted gone. A trusted local leaf that fails its hash: counted gone, tail dropped from `build.portable.table`, committed through `repair_end` bytes (E-f). Report {repaired, gone, rotted}.

## Rows and mutants (red = scratch mutant fails a repository test)
- S3-CRASH (a): M-d7a; (b): M33; (c): M34 and M-d7e (adopt a verify-failed root), M-d7c (failed verify not mapped to a stop); (d): M81.
- S3-VFKEEP: M-s3v1 (tips.ts, subtract after tips; also kills existing tips tests). It also asserts `verifyFailed` survives `push_begin` (TS half of M-s3o; that mutant itself is Rust).
- S3-VFNULL: M-s3v2. S3-VFNOADOPT: M34/M-d7e (no pushVerify/pushAdvance for the failed root, seen through `verifiedClosures`).
- S3-VERIFYALL TS half: M69 (closure omits reused oids). S3-OWNTIP: M28, M-d7d (rotted tail not dropped from the table).
- S3-MAXV: M-s3x (portable.ts, table hits skip `note`). S3-CARRY full: M79 (first attempt survived because the drift never gave the build hash the value that stays; test fixed so the first read is the stable one, then killed).
- S3-TABLEKEEP, S3-OWNTEMP, S3-KEYS, E3-1: mutant E3-1 (precondition 1 removed before recovery) killed. M-s3v3 (Rust advance) and M-s3q (Rust own temps) are Rust rows, not run here.

## E3 editorial notes
- E3-1 done (test above). E3-2 (fresh table gen) is Rust/fake allocation, nothing page-side; TABLEKEEP asserts a named table exists at each crash point. E3-3: `supersedes` is read from the base root in the view, not stored; VFKEEP asserts it travels to the next root. E3-4: every `unreadable` site maps to `io` through `portableCodeOf`; no extra test for the non-binary-key site (needs a backend fault outside my files).

## Deviations and open items
1. Own-tip repair runs for `unchanged` runs only. A published run just verified its whole closure; stopped runs and pull-only runs do not reach `finish`. `repairOwnTip` is exported for S4/S5 to call on those paths.
2. A root whose closure walk was partial passes its known oids to verify; Rust fails it through `bad`/missing, so no page-side special case.
3. Line endings: edited files keep CRLF. The new tests/syncRecovery.test.ts is LF (Write tool); repo has autocrlf=true, convert at commit if wanted.
4. The repair path against real Rust `repair_begin`/`repair_end` is untested (fake only), as for the other native commands.
5. Not covered here: S3-RESUME verify half (Rust, E-d), S3-VERIFYALL Rust half and M-s3p, S3-VFNOADOPT Rust half, S3-TABLEKEEP Rust parts, S3-OWNTEMP Rust part.
