[EDITORIAL]

# Gate 2, #1920 S1b (SAF write half): opus-reviewer, 2026-12-21

## Summary

- No SUBSTANTIVE finding. I read every mutating path end to end against I-13, I-16, I-17 and I-18, plus the Kotlin verbs, the selftest and the tests. Five EDITORIAL findings (F1-F5). They are wording, diagnostic-value or recorded plan deviations, and none affects a definite answer or the selftest `ok`.
- **May commit: yes.** The editorial corrections can go in before the commit and be checked against the diff alone, or be carried as one-line known limitations in the PR body. **May go to D-8 and the PR: yes.** I recommend fixing F3 before D-8, so that S11-diag records the measurement the plan asks for.
- **Merge condition (a pending required claim, not a finding):** the plan requires Gate 2 to see the Linux `rust-check` run green for the `cfg(unix)` rows. That run does not exist yet because the change is uncommitted. Before merge, the session must confirm that the PR's `rust-check` job passed and listed these rows: `saf_create_exact_name_compare_match_opens_once`, `saf_wt_open_applies_a_truncate_before_it_fails`, `saf_write_round_trip_through_a_descriptor`, and the unix arm of `saf_free_bytes`. I traced each one against `fake_provider.rs` (unix `open`/`truncate_for`/`scratch_of`) and expect them to pass. That is reasoning, not execution. D-8 (`ok` true) still gates the merge, as the plan says.
- Snapshot reviewed: worktree `saf1b`, base d22716f68, uncommitted. The SHA-256 prefix of `git diff -- src-tauri` is 5A2EB3BEEFBE5911. Untracked files: tree_write.rs 0FDAB547E5B67D8E, selftest.rs 57547F86300EC430, fake_provider.rs 1FE91B4F92B1A246, tests_write.rs 9C935C3E9FCBFA71, names.txt F6DC4943B7C0B276. `Agents/mc/saf1b.md` and `Agents/stages/1920/S1B_*.md` appeared untracked during the review. I did not write them, and they are outside this review.

## Findings

### F1. EDITORIAL: the Settler comment is stale for the mutating verbs
- `SafTreePolicy.kt` (the comment above `class Settler`) still says an unanswered invoke means "the bounded verbs end at Rust's CALL_WAIT as Io".
- For the mutating verbs, a timeout is now `Unknown` (`tree_write.rs` `settle_mutation`, `CallError::Timeout | CallError::Malformed => TreeErr::Unknown`). Only the read verbs still end as `Io` (`wire.rs` `CallError::to_tree_err`).
- Smallest fix: "... end at Rust's CALL_WAIT (Io for a read verb, Unknown for a mutating verb)".
- Follow-up: known-limitation unless corrected in this PR.

### F2. EDITORIAL: fake_provider's header overstates fidelity to externalstorage for move
- `fake_provider.rs:4-6` says the fake "behaves like `com.android.externalstorage.documents`" and that "a create, rename or move onto a taken name makes a suffixed document instead of failing".
- AOSP `FileSystemProvider.moveDocument` does not suffix. It throws `IllegalStateException("Already exists")` before `renameTo`. The plan's N5 note depends on exactly that behaviour (plan r3, Risks, "N5, move `to_dir` leg"; INHERITED Gate 1 r2). This is from my recollection of AOSP source, not re-opened here.
- The move-suffix rows (`saf_move_into_suffixed_variant_is_moved_back_and_renamed`) are therefore a model of a generic provider, not of externalstorage.
- Smallest fix: one sentence in the header saying that move suffixing models a generic provider, and that externalstorage throws on a taken name.
- Follow-up: known-limitation unless corrected.

### F3. EDITORIAL: S11-diag records a second create, not the measurement the plan names
- `selftest.rs` `s05_to_s11_creates`, the S11 and S11-diag records.
- The plan's S11 row asks for the outcome of creating `p-CASE.dat` after `p-Case.dat` to be recorded ("Ok or `Exists`").
- The code drops that outcome (`drop(s.io.create_exact(&s.root, &upper))`) and S11-diag records a third create of `p-CASE.dat`.
  - On a case-insensitive volume, the first create is `Exists` and so is the third.
  - On a case-sensitive volume, the first create is `Ok` (a run-named file that cleanup removes) and the third is `Exists`.
  - So S11-diag always reads `second:exists` and cannot show which behaviour the volume has.
- Safety is unaffected: the non-diag S11 `no_stray`, the census and S25 still cover a stray.
- The R2 report discloses the split ("S11-diag (second create outcome)"), so this is a loss of diagnostic value, not a hidden claim.
- Smallest fix: keep the first `create_exact(&upper)` result in a local and record `outcome(&first)` in S11-diag. The extra create is then unnecessary.
- Recommended before D-8. Otherwise, known-limitation.

### F4. EDITORIAL: the plan deviation in S05/S12 (no fstat comparison) is not yet recorded for the PR
- The plan's S05 says "fstat = listing = 11", and S12 says "5 and 0 by fstat and listing".
- The code checks the listing length plus a read-back (`check_file`), not fstat (`selftest.rs` S05 and S12 bodies). R2 disclosed this in its report.
- The listing plus read-back is the stronger provider-visible check, and S24 records fstat/pread as P-8 diag. No acceptance row is lost.
- Follow-up: known-limitation. Name the deviation in the PR body or STAGE_HANDOFF.

### F5. EDITORIAL: the host selftest rows check provider-call counts vacuously
- In the host rows, `FakeRaw::count` returns 0 (`tests_write.rs` `selftest_rows::FakeRaw`). The "0 provider calls" checks inside S04, S18 and S20 therefore hold trivially on the host. R2 disclosed this.
- These checks are real only through `CountingTransport` on the device (D-8).
- The Rust-level guards are separately host-tested and killed:
  - S04's 0 `deleteFile` by `saf_delete_refuses_directory_without_call` (M25);
  - S18's 0 calls by `saf_rename_exact_same_name_and_directory_make_no_call`;
  - S20's 0 `move` by `saf_move_into_name_compare_and_move_back` (M67).
- Follow-up: known-limitation (one line).

## Contract trace (what I checked, against source)

### `create_exact` (`tree_write.rs` `write_create_exact`)

Flow:
- The leaf is validated through `uris(child(dir,name))` before any call. A name outside the grammar gives `NotFound`, with 0 calls (my G11 and the existing grammar row).
- On a `createFile` error, `settle_mutation(error, None)`. Timeout/Malformed and every non-refusal kind give `Unknown` with 0 listings. `Refused` gives `NotFound`, and `Security` gives `Revoked`/`Denied` (accepted INF).
- `{unrepresentable}`, or an id outside `<dir>/<leaf>`, gives `Unknown` with no further call.
- If L != name, the stray is deleted through `write_delete(dir, &leaf, Some(0))`. `write_delete` runs `row_of`, which needs the exact listed name and id and is not a directory, then `expect_len`, then a rebuilt URI. Ok gives `Exists`. Any error gives `Unknown`.
- If L == name, the open uses `wt` on the rebuilt URI. Timeout/Malformed give `Unknown` with no cleanup. Any Kotlin kind deletes the exact name with `Some(0)`: Ok gives `Io`, and anything else gives `Unknown`.

No definite code while the state may have changed:
- `Exists` and the open-failure `Io` are each claimed only after a confirmed `{}` delete of the document this call made.
- Rust has no name-equality model (I-19 holds).

### `open_write`
- `row_of` refuses a directory with 0 opens.
- `wt` uses `settle_mutation(None)`, so every post-call failure is `Unknown`.
- `wa`/`rw` give `Security` -> fail, `Refused` -> `NotFound`, anything else -> `Io`. The create-on-open residual for `wa`/`rw` is the accepted external-actor limitation (plan r3 I-13).
- No `w` anywhere: `WriteMode` has no such variant, and Kotlin's `isWriteMode` rejects `w` and `r`.

### `rename_exact`
- `from == to` gives `Exists` with 0 calls.
- `to` is grammar-checked before any call.
- A directory source gives `IsDir`.
- On error, the state check is "`from` still listed as a File". A failed listing gives `Unknown`.
- `{id}` equal to `from` gives a confirm listing and no rename back (M85 / my G3).
- On a suffixed L, the variant is rebuilt from L and renamed back once. The result must be exactly `<dir>/<from>` to answer `Exists`; otherwise `Unknown`. There is no second rename back.

### `move_into`
- A directory source gives `IsDir`. The flag check gives `Unsupported`. The `to_dir` exact precheck gives `Exists`. Each makes 0 moves.
- Every URI (doc, from_parent, to_parent) is rebuilt.
- The state check requires the source still listed **and** `to_dir` lacking the name, so a copy-then-fail answers `Unknown` (M83 / my G5).
- On a suffix, one move back is checked against `<from_dir>/<L>`, then one rename is checked against `<from_dir>/<name>`, giving `Exists`. Any mismatch gives `Unknown`.
- The N5 residual stays the accepted, documented risk (plan r3 Risks). Its trigger, a non-externalstorage authority, has not fired: `refuse.rs` `check_pick` admits only `EXTERNAL_STORAGE_AUTHORITY` and refuses a drive root.

### `delete_file`
- A directory gives `IsDir` with 0 deletes, in Rust (`row_of`) and again in Kotlin (`deleteChecked` MIME, before the delete).
- An `expect_len` mismatch gives `Changed` with 0 deletes.
- On error, the state check is "still listed", giving `Io`; anything else gives `Unknown`.
- `is-directory` gives `IsDir` without a listing, because it is raised pre-call.
- A directory is never deleted on any Rust path. The only deliberate `deleteFile` on a directory is selftest S03, which depends on the Kotlin refusal and runs before any create.

### `leaf_of`
- It needs the exact `<parent id>/` prefix, no `/`, and `valid_segment`.
- M71b is equivalent: `document_uri` re-applies `valid_segment` plus the no-`/` rule before any call (`uri.rs` `document_uri`). I agree with the fix1 analysis.
- `parent_id` uses the same id form as S1a `row_of` (the `<treeDocId>/<segments>` rule). A drive-root tree, where ids would lack the `/`, is refused at pick (`refuse.rs` `PickRefusal::DriveRoot`).

### Kotlin
- Every mutating verb runs `refuseUnless` on the URI shape (and on the mode, or on `refuseName`) before the provider call.
- `afterCall` wraps only the provider call and what depends on its result. Any non-Security Throwable or a `null` becomes `Uncertain`. `deleteChecked` adapts `false` to `null`.
- `changedReply` catches every Throwable and returns `{unrepresentable:true}`.
- `fdReply`'s output is printable ASCII. `changedReply` escapes `\` and `"` over the `asciiEscape` output, so the JSON text is printable ASCII.
- `kindFor` matches `Refused`, `IsDirectory` and `Uncertain` before IAE/ISE/IOException.
- Exactly-once settlement:
  - `complete` catches Throwable from the task.
  - `settle` catches a throw from `worker.execute`.
  - `Settler` is CAS-guarded.
  - `openWrite` passes `lost = closeDetached`.
- So I-17 and I-18 hold for the five verbs. The read verbs are unchanged (`openFd` still uses `require`).

### Selftest
- The only input is `canon`, which reaches only `plugin::check`.
- Names are built from a 16-lower-hex uuid prefix, and the bytes are constants.
- The guard runs read verbs only: the tree-name leaf `RisuSafSelftest`; `a`/`b` as Dir, seen once each; everything else must be a run-named File, in the root and in `a`/`b`.
- Cleanup deletes only this run's prefixed names, through `delete_file`, which refuses directories.
- Order: S01, then S02 census, then S03 (raw delete on `a`), then S04, then the creates.
- `verdict` requires every non-diag step to match, the census to be equal and no `w` mode.
- Registration is `cfg(feature="measure")` for the module and `cfg(all(feature="measure", target_os="android"))` for the handler (`lib.rs`). `measure = []` is not a default feature (`Cargo.toml` `[features]`).

### S1a untouched
- `to_tree_err` still maps Timeout/Malformed to `Io` for the reads (`saf_read_list_timeout_stays_io`).
- `map_kotlin_error` gains arms only for kinds the read verbs never send.
- `tree_err_code`'s new mappings (`Exists`/`Changed` -> `Changed`, `Unsupported` -> `UnsupportedFs`) have no S1a producer. The authority's callers map only grant-verb errors.
- In `plugin.rs`, only the visibility changed, plus the new `caps` field.

## Tests: five or more picked and falsified (executed)

Using a scratch copy of the worktree's `src-tauri/src` and test resources (hash-verified equal, 0 of 94 files differing), I ran my own mutants with `cargo test --lib --features measure saf_tree`. The baseline was 135 passed. **All 11 mutants were killed:**

| Id | Mutation | Killed by |
|---|---|---|
| G1 | create rejection given a listing state check (M92 variant) | `saf_create_exact_failure_after_the_call_is_unknown_without_a_listing` |
| G2 | `settle_mutation` Timeout/Malformed -> `Io` (M65) | 6 tests (create, delete, move, lost-reply, rename, `wt`) |
| G3 | rename `leaf == from` branch disabled (M85) | `saf_rename_exact_id_equal_to_from_is_confirmed_by_a_listing_and_never_renamed_back` |
| G4 | `wt` open failure -> `Io` (M84) | `saf_wt_open_failure_is_unknown_without_a_check` |
| G5 | move check drops the `to_dir` leg (M83) | `saf_move_into_failure_after_the_call_uses_the_state_check` |
| G6 | stray delete aimed at the requested name (M81) | 3 create-stray tests |
| G7 | verdict ignores a `w` mode | `saf_selftest_verdict_is_pure_and_strict` |
| G9 | `IsDirectory` arm removed from `settle_mutation` | `saf_delete_failure_after_the_call_uses_the_state_check` |
| G11 | rename `to` grammar precheck removed | `saf_write_names_outside_the_grammar_make_no_call` |
| G12 | create compare skipped (M22) | 3 create-stray tests |
| G13 | S03/S04 moved after the creates | `saf_selftest_happy_run_passes_and_orders_the_raw_delete_first`, `..._accepts_leftovers_...` |

Other test-quality checks:
- **Circularity:** `names.txt` is produced by `encode_component`, so the Rust half is partly self-referential. Its rows are independently correct by Android `Uri.encode` rules, which I checked by hand: `%`->%25, `#`->%23, space->%20, `é`->%C3%A9, `日`->%E6%97%A5, `本`->%E6%9C%AC, `😀`->%F0%9F%98%80, `+`->%2B, `&`->%26, `=`->%3D, and `'()~!` stay raw. The fixture's real purpose is the cross-language decode in `decodeNameInvertsEncode`. No circular expectation was found elsewhere: the fake's suffix model is independent of the code under test.
- **T-B10's label is honest:** `saf_tree_err_code_write_codes` states the mapping only and claims no regression. On the base it cannot compile (`TreeErr::Changed` is absent there), which is how the plan labels it ("NC: fails on base, no reachable defect").
- **The compatibility-guard label is honest:** `saf_returned_id_with_a_leaf_outside_the_grammar_is_unknown_with_no_cleanup_call` says it holds with or without `leaf_of`'s own check. That matches M71b being equivalent.
- **M90a is killed** by the call-log assertion (no `child_dir`) in `saf_selftest_guard_refuses_a_file_named_like_a_scratch_directory_from_the_listing_alone`. `FakeTree::child_dir` records `child_dir:<name>` through `enter`, so the assertion observes the guard's extra lookup.

## Report claims checked against the code

- R1 to R2: verbs, keys and reply shapes match the code and the Kotlin. MATCH.
- R2 says the P-8 helpers are `cfg(measure)` and the non-measure build has no new warnings. MATCH: my no-feature test build shows only the pre-existing `key.rs` Digest/Sha256 warning.
- R2's S05/S12 and S11 deviations and the vacuous FakeRaw counts are disclosed. Recorded here as F3, F4 and F5.
- K-report "nothing compiled" is superseded by the orchestrator's Gradle run. `gradle-run.log` was written 00:54:26, after the last Kotlin edit at 00:51:26. It ends in `:app:testUniversalDebugUnitTest` and `BUILD SUCCESSFUL`, with no warning on any SafTree* file. I did not re-run Gradle.
- mut-rust-report M90a "SURVIVED" was later killed by the fix1 row. CONFIRMED by source.
- The 124 and 135 test counts were RE-EXECUTED by me (see Evidence).
- The R2 Android `cargo check --target aarch64-linux-android --features measure` was not re-run by me. It is accepted as the implementer's log (`r2-android3.txt`: 12 warnings, none in saf_tree, all in other modules).

## D-8 watch items (no finding; for the device session)

- S17 (rename onto a taken name -> `exists`) relies on externalstorage `renameDocument` suffixing (via `buildUniqueFile`, from my recollection of AOSP, not re-opened). Only the create suffix was measured (N-5). If rename throws instead, Rust answers a definite `io`. That is safe (nothing changed), but S17 then mismatches and `ok` is false.
- S11 on the Note 9: with F3 fixed, S11-diag shows the first variant's outcome, expected `exists` on its case-insensitive storage.

## Maintainer questions

None.

## Non-blocking improvements

- `SafTreeOps.openWrite`: if `detachFd()` throws after `openFileDescriptor` succeeded, the `ParcelFileDescriptor` is left to its finalizer (CloseGuard). Closing it in a `finally` would make the release explicit. Benefit: a bounded fd leak goes away. Cost: about 3 lines.

## Rebuttals from the previous round

None. This is the first Gate 2 round.

## Evidence

Commands I executed:
1. `cargo test --manifest-path <worktree>/src-tauri/Cargo.toml --lib saf_tree`, with `CARGO_TARGET_DIR=C:/Users/yor42/AppData/Local/Temp/risu-b715/cargo-target-saf1b-g2`, on the Windows 11 host.
   - Result: `test result: ok. 124 passed; 0 failed`, exit 0.
   - Warnings: one, pre-existing (`key.rs:17`, unused `Digest`/`Sha256`).
2. The same command with `--features measure`.
   - Result: `ok. 135 passed; 0 failed`, exit 0, with the same single warning.
3. The mutant run: `g2/run-g2-mutants.ps1` over the scratch copy `g2/mut`.
   - Baseline: 135 passed. G1-G13: all FAILED as listed above. There was no SKIP and no RESTORE MISMATCH line.
4. `git -C <worktree> status --short` before and after my runs: tracked files unchanged, so the cargo runs did not touch the worktree.

Read, not executed:
- the whole diff and every new file;
- `uri.rs`, `refuse.rs` `check_pick`, `grammar.rs` `valid_segment`, `plugin.rs` (the Link, `row_of`, the Transport and `map_invoke_error`);
- the plan r3, and the R1/R2/K/fix1/mutant reports, `run1/result.md` and `gradle-run.log`.

Statements about AOSP behaviour are from memory and are labelled as such:
- `FileSystemProvider.createDocument`/`renameDocument` use `buildUniqueFile`, and `moveDocument` throws on exists;
- `DocumentsContract.*` rethrows or returns null;
- `splitFileName` keeps the name under octet-stream.

None of them is load-bearing for a verdict. They bear only on F2 and the S17 watch item.

Not executed:
- the unix rows (this host is Windows; they need the Linux `rust-check` job);
- Gradle and the Kotlin mutants (the orchestrator's run is accepted as above);
- any device row.

## Artifacts (all outside the repository)

- `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/gate2-s1b.md` (this file)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/g2/test-nofeat.txt`, `g2/test-measure.txt`
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/g2/run-g2-mutants.ps1`; `g2/mout/summary.txt`, `g2/mout/baseline.log`, `g2/mout/G*.log`
- Deleted after use (my own scratch): `cargo-target-saf1b-g2` and `saf1b/g2/mut`.
