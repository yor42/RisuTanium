[EDITORIAL]

# Gate 2, commit S4b-D (power-cut safety layer), #2584 / #410 S4b, round 1

Reviewer: opus-reviewer (fresh, independent). Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, branch claude/sync4b,
HEAD 5633463fb plus the uncommitted diff (17 tracked files, 2074 insertions / 51 deletions) and two untracked files
(src/ts/drive/sync/pullWriteSet.ts 84 lines, src/ts/drive/sync/tests/pullWriteSet.test.ts 211 lines): about 2,369 added lines,
under the 2,400 trigger (MC-15736). Worktree status was identical before and after this review (no repository writes).

## Summary

No SUBSTANTIVE finding. The N24 command, the `flushOwed` record member, the base_read summary change, the TS wrapper/decoder,
the reader arm, `pullWriteSet`, the fake mirrors and the regenerated vectors match PLAN-S4b r3a (DR, N24 branches 1-7, N5/N21/N22
amendments, T28, DS22/DS22b/DS23, DS19 S4b-D rule) and the rulings MC-15730..15737. All four orchestrator readings (a)-(d) are
confirmed. Four EDITORIAL items (bookkeeping and one fixture wording) and one non-blocking improvement; none blocks commit.

## Findings

### E1 (EDITORIAL) DS19 S4b-D rule names three changed records; the regeneration changed five in rust.s4a (+2 in rust.s4b)
- Evidence (executed, decoded diff, scratch decode.cjs, HEAD vs worktree syncVectors.json, records resolved to text):
  rust.s4a decisions: exactly 5 changed paths, each only gaining `"flushOwed":true`: DS4/DS5/DS6 `pullDrop.record`,
  DS13 `state.record`, DS13 `pullBegin.record`. rust.s4a folderCases/limits/replies identical; `ts` section identical.
  rust.s4b decisions: DS15 and DS19 `pullDrop.record` gain only `"flushOwed":true`; DS14-DS21 otherwise identical; the other
  differences are the new DS22/DS22b/DS23 cases. `frozen` identical; `replies.baseRead` first 8 arms identical, 3 arms added.
- Judgement on reading (b): CONFIRMED. `ds(13)` is built by `file.drop_pull()` (tests_pull.rs:235-240, "pull_drop stopped
  between its record write and the stage delete"), so its state record is a post-`pullDrop` record; DS13 `pullBegin` runs
  `begin_pull`, which clones the record (pull.rs:129) and keeps `flush_owed` by design (base.rs begin_pull replaces only
  `pending`). Under DR ("drop_pull sets flushOwed, so the next W1 also lists the equal items"; PLAN-S4b.md:190-193) the flag MUST
  survive a pull begun after a drop; a DS13 pullBegin record without it would be the MB83c defect. DS15/DS19 are covered by the
  rule's last sentence ("any pullDrop answer S4b-1 put in rust.s4b").
- Correction: record in the Gate 2 disposition / stage handoff that the DS19 S4b-D rule's set is DS4/DS5/DS6 pullDrop, DS13 state
  and pullBegin (rust.s4a) and DS15/DS19 pullDrop (rust.s4b). No code change.

### E2 (EDITORIAL) S4b-WSET integration row's record comes from the fake, not "the real BaseFile writer"
- PLAN-S4b.md:441 says the row uses "records from the real `BaseFile` writer"; pullWriteSet.test.ts:194-202 reads `post` input
  and `flushOwed` from `readBase(native)` over FakeSyncNative.
- Coverage holds by composition: the Rust-written DS22b record (replacing entry, `flushOwed:true`) is decoded by the page in
  syncVectors.test.ts (S4b-VEC consumer compares `read.record.pending` and `read.record.flushOwed` per record), and
  `pullWriteSet` consumes the parsed `PullReplacing[]`/boolean only. Wording/bookkeeping; no change required (optionally feed
  one DS22b record through `baseReadOf` into `pullWriteSet` in S4b-2's WRITESET row).

### E3 (EDITORIAL) S4b-FLUSHBATCH length arm is in the wrapper test, not a fake "reply-length hook"
- impl-Db deviation 1 of "Not done as written". PLAN-S4b.md:284 places the length check "per batch in the `pullFlush` wrapper";
  syncNativePull.test.ts drives the real `tauriSyncSessionNative.pullFlush` through the invoke mock with short, long and
  short-second-batch replies, all `internal`. MB59f killed (below). Record the deviation; no change.

### E4 (EDITORIAL) reading (c), DS22 pushBegin guard row
- DS22's `pushBegin` answer `not-fast-forward` (only case in either section with that answer) is produced by the real Rust
  `run_begin` inside the producer and pinned by `s4b_vec_rust_producer_regenerates_the_committed_section_and_carries_every_case`
  (tests_vectors.rs:1410-1411: committed section must equal the rebuilt one). The rule itself is pinned by tests_push.rs:1644
  and :1662. The TS row (syncVectors.test.ts S4b-VEC consumer) asserts the state the rule refuses (more than one root, a base,
  no pending) and an unchanged record. CONFIRMED: no branch left unpinned. Record the deviation in the gate record.

## Orchestrator readings

- (a) CONFIRMED. push.rs `run_base_read` adds `flushOwed` only for `Some` (push.rs:1684-1687). Executed: rust.s4a replies
  and every non-drop record decode identically; `s4b_lenient_base_read_replies...` asserts `s4aFalse` and `committed` carry no
  member and `flushOwedFalse` shows `false`; push record files without the member are byte-identical
  (`s4bd_flushowed_a_push_after_a_drop_keeps_it_and_a_push_record_that_never_owed_has_no_member`, tests_base
  `...push_record_has_no_member` asserts the `"runSeq":0}` ending). My mutant `flush_owed.or(Some(false))` (always emit) is
  killed by `s4b_lenient_base_read_replies_decode_each_arm_as_the_plan_states`.
- (b) CONFIRMED (E1).
- (c) CONFIRMED (E4).
- (d) ACCEPTED as the commit map prescribes ("All G; evidence is the mutants at this commit's Gate 2"). The baseRead arms are
  produced live, so only mutants can show red; impl-Da2's two mutants (omit when Some; emit when None) plus mine above all kill.

## Contract checks (changed critical contracts)

1. Write set complete by construction (S4b-D part). `pullWriteSet` (pullWriteSet.ts) takes `pre` from plan items (additive;
   equal when `flushOwed`), `post` from the record's `pending.replacing` (asset key; inlay meta + current body; vector side ->
   `derived/chromemory-vectors/`; other sides none, MC-15734). Sides are never `additive` (pullClasses.ts:347 gives sides only
   `equal`/`replacing`) and a dropped run never wrote a side (drop requires `!committing`; side restores follow `landed`), so
   skipping sides in `pre` loses nothing. N24 file entries sync the file then every directory from its parent to the app data
   root (`ancestor_steps`), so folders created by a writer (`assets/p/q/...`) are durable through their parents. Deletions:
   inlay old body via `inlays/`, vector clear via the tree entry. Guard: pullWriteSet.test.ts runs the real S4a `pullRun` over a
   recording store and fails on any written, finished or deleted key outside `pre`; my mutant MB79 is killed there. The b7
   writers' half (S4b-WRITESET, MB90) is S4b-2's per the commit map.
2. A flush answer `failed`/`absent`/swapped never read as flushed: `decodeFlush` maps only byte 0 to `flushed`, length mismatch
   and bytes above 2 throw `internal`; Rust bytes 0/1/2 frozen in `rust.s4b.replies.flush.statuses`. Mutants (mine): length
   check removed, unknown byte -> failed, all killed; coder's 13 wrapper mutants reported killed.
3. Batching: `probeBatches` splits at `PROBE_MAX_KEYS` (65,536) and `PROBE_BODY_CAP`; Rust `parse_probe_keys` accepts exactly
   65,536 keys and bodies up to the cap (pull.rs:521-538), so every page batch is admissible; per-batch length check in
   `decodeFlush`; a short second batch throws before anything is returned (test). 70,000 keys -> 65,536 + 4,464 (test).
4. `flushOwed` lifecycle: set only in `drop_pull` (same change as the pending clear), cleared only in `advance_pull`; every other
   record writer mutates a loaded `BaseFile` (only struct literal is `fresh`, base.rs:398-410; `begin_pull` clones, pull.rs:129;
   push `begin_push`/advance keep it; session close keeps it). A push cannot overwrite a pull pending (`preconditions`,
   push.rs:1285-1286), so no pull run ends without drop or advance.
5. Older records read: S4a/S4b-1 records lack the member -> `None` (serde default) -> base_read omits it -> page reads `false`
   (`flag`, baseRecord.ts:197-199). `"flushOwed":"yes"` -> struct is `deny_unknown_fields` with a typed bool -> Damaged, kept
   (tests_base `..._a_false_is_read_as_the_member_it_is`; vectors `flushOwedBad`). A non-boolean on the page side -> `damaged`.
6. No store2/.bin/.rtb change: the diff touches only sync_folder Rust, lib.rs registration and src/ts/drive/sync (git diff
   --stat). MC-175/MC-223/MC-350 unaffected; the only persisted change is the optional record member, written only after a drop.
7. Windows directory flush: N24 calls `crate::durable_write::RealOps` `sync_dir` (durable_write.rs:271-280: write open with
   FILE_FLAG_BACKUP_SEMANTICS, then `sync_all`), the same primitive durable_write uses for its own commits. Executed on this
   NTFS host: FlushOps wraps RealOps, so every logged `d:` step (including `d:` = app data root) really succeeded. That shows the
   call succeeds on Windows, not that NTFS persists directory entries on power loss; that stays the plan's stated premise.
8. Path equivalence: N24 resolves with `asset_path`/`resolve_addressable` but syncs `key_path(base, key)`. Both join the same
   `/` segments under `base` once backslashes, empty/./.. segments and (Windows) `:` are refused (asset_batch.rs:108-158,
   chunked_io.rs:278-311), so the existence check and the sync name the same file.

## Non-blocking improvements (no label, no effect on the token)

- Rust has no row with a backslash key: my mutant removing `key.contains('\\') ||` from `flush_entry` survives all 22 `s4bd_`
  rows. The check is defense beyond PLAN branch 3; on Windows a backslash key is refused or names the same file as its `/` form,
  on POSIX it names a literal file under the prefix, so a survivor only syncs a file. The fake row
  (`'assets/a\\b.png'` in syncNativePull.test.ts) pins the page side. Benefit: pins the documented refusal; cost: one array
  entry in `s4bd_flush_a_key_outside_the_four_prefixes...`.
- For S4b-2 (not this commit): the fake's power-loss model (`FolderModel.lost`) drops unsynced data and entries but does not
  model a removed file reappearing; S4b-WRITESET's delete/rmdir coverage should therefore rest on its event log, as the plan
  already says.

## Maintainer questions

None.

## Rebuttals from the previous round

None (round 1 for S4b-D).

## Evidence (commands, results)

All in the worktree unless stated; Windows 11 host, Rust toolchain from the tracked Cargo.lock (`--locked`).
- `cargo test --lib --locked sync_folder` (cwd src-tauri, CARGO_TARGET_DIR=...\g2Dscratch\target): 432 passed, 1 failed,
  1 ignored. The failure is the known Windows-host `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`
  ("assets/a:b.png", tests_vectors.rs:1057), pre-existing per the plan. 22 `s4bd_` and 31 `s4b_` rows passed in that run (so the
  S4b-1 rows pass over the regenerated vectors).
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 24 files, 724 tests passed.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12990 FILES 0 ERRORS 9 WARNINGS (existing notices).
- Decoded vector diff: node g2Dscratch\decode.cjs over `git show HEAD:...syncVectors.json` vs worktree (E1).
- Rust mutants (scratch mirror g2Dscratch\mir, robocopy of worktree src-tauri and src; SYNC_VECTORS_WRITE unset; filter `s4bd_`
  unless stated; each file restored after): BASELINE 22/22 ok. Re-run of claimed kills: MB82 killed (4 rows), MB83a killed (3),
  MB11k killed (4, incl. the vector plan row), MB11p variant "failed directory read as ok on later entries" killed. Own:
  tree listing error treated as empty world killed; push pending accepted killed; link at the key accepted killed (this host
  creates symlinks, verified); file data sync skipped killed (5 rows); base_read always emits flushOwed killed (filter
  `s4b_lenient`); backslash refusal removed SURVIVED (non-blocking improvement above).
- TS mutants (same mirror, five S4b-D test files, baseline 225/225): MB59f length check removed killed; MB80 killed; MB79 killed
  (4 incl. the real-writer row); reader absent-as-owed killed (6); fake pullDrop not setting flushOwed killed (7); fake plan
  inner folders shallowest-first killed (flushPlan parity rows); fake absent answered flushed killed (3); unknown status byte
  read as failed killed (3).
- Static checks: CR count == LF count in all 19 changed/new files (CRLF preserved); no `any` added; no repository line numbers
  or history in new comments; pullWriteSet.ts imports only inlayKeys, sideStoreConfig and type-only modules (no platform.ts).
- Hand-back table vs diff: impl-Da/Da2/Db file lists match `git diff --stat` and the two untracked files; their size claim
  (2074 + 295) matches.

## Artifacts (outside the repository)

C:\Users\yor42\AppData\Local\Temp\sync4b\g2Dscratch\: cargo-sync_folder.log, vitest-sync.log, pnpm-check.log, decode.cjs,
vectors.head.json, vectors.diff, tests_pull.diff, tests_base_session.diff, tests_vectors.diff, ts1.diff, ts2.diff, mutant.ps1,
batch.ps1, mutants.log, tsmut.cjs, tsmutants.log, linkprobe\, mir\ (scratch mirror; its node_modules junction removed with
a non-recursive rmdir), target\ (cargo build dir).
