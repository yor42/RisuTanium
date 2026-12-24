STATUS: PARTIAL-DONE: A1 fixed with a native length request; items 1, 2, 3, 5 done; item 4 (required commit deps) NOT done, amendment request A2 below

# S4b-2 part c1 hand-back (sync4b-coder2c1)

## A1: which mechanism, evidence
Chosen: the stage file already holds the length (stage.rs `StageHead.plain_len`, bytes 12..20 of the 32-byte stage header,
checked by `decode_stage_header`), so no persisted format changes. `stage_read` with the chunk number `u32::MAX`
(`STAGE_LEN_CHUNK`) is the length request: reply `status 0 | plainLen u64le`, status 1 for no stage file or no v1 header,
status 2 never produced by Rust for it but decoded. Every existing `stage_read` request and reply is byte-identical
(`u32::MAX` was past the last chunk of every object, so no earlier request changes meaning except that one index).
I did not add a new Tauri command because lib.rs (the command list) is outside my write list.
- Rust: stage.rs `stage_plain_len` (header only, no chunk opened); pull.rs `STAGE_LEN_CHUNK`, `run_stage_read` branch.
- TS: syncNative.ts `StageLenReply`, `STAGE_LEN_CHUNK`, `decodeStageLen`, `SyncSessionNative.stageLen`, tauri wrapper;
  syncSession.ts COMMANDS entry; pullRecovery.ts `lengthsOf` now calls `stageLen` per oid (no `locate`); fake `stageLen`
  (+ FAILABLE `stageLen: ['io']`).
- Vectors: shared `rust.s4a.replies.stageLen` (2 cases: staged length 300, removed file) and a third `ts.s4a.bodies.stageRead`
  body with the length chunk; regenerated only through SYNC_VECTORS_WRITE=1 (TS test, then Rust `s2_vec_rust_producer_regenerates_the_committed_section`),
  CRLF restored, then plain runs. json diff: +14/-1 lines.
- Regression reproducer: pullRecovery.test.ts "A1: recovery finishes from the stage when the folder index no longer lists
  any object, and asks no locate" (target has a replacing asset, a hash-named asset and an omitted unit; `native.objects.clear()`
  after the kill). RED on the part-b code (captured: scratch2c1\red1.txt, `stopped io ... state failed cause io` for both assets,
  1 failed / 31 passed); GREEN now.

## Rows (red first)
- Rust red: tests_stage.rs row referencing `stage_plain_len` failed to compile before production code (E0432).
- Rust: tests_stage `s4b_stage_plain_len_is_the_header_length_and_needs_no_chunk_to_open`; tests_pull
  `s4b_stage_read_length_request_answers_the_plain_length_from_the_stage_file` (ok per object, `u32::MAX-1` stays damaged,
  flipped chunk keeps length, v2 header and removed file are missing); tests_vectors `stage_replies` returns the stageLen family.
- TS: syncVectors.test.ts stageLen row (request bytes, decode, fake bound to Rust's reply) and `decodeStageLen` shape row;
  syncNativePull.test.ts wrapper row (request is `encodeStageRead(..., 0xffffffff)`, ok/missing/damaged/internal).

## The other items
1. S4-INTERRUPT(l) / K21c: pullRecovery.test.ts "S4-INTERRUPT(l)". The real committer writes its own bulk marker
   (`openHeldBulk`) and the run is killed (an `unconfirmed` stop leaves the same durable state: committing, `current` = pre,
   marker standing). Recovery: r3 sees manifest == pre -> N17 -> r2 resume -> the resumed ordinary commit lands OVER the
   standing marker, which stays (as over an interrupted restore): pulled, base advanced, asset replaced, marker unchanged,
   `current` moved. This matches the plan's "resume completes over the standing marker". Deviation from my first guess:
   it is not refused with `marker-present`. The row uses 1 marker rather than 60 real units: the bulk threshold only decides
   which path writes the marker; the standing state is the same.
2. In-run b8 PortableError: pullCommit.test.ts S4b-PORTABLEMAP "b8 in the run" (store-damaged, no pullAdvance, pending landed,
   page keeps landed flag). Mutant MB64 now fails 2 (was 1).
3. MB79 and MB84 as two mutants (pre half only: 4 failed; post half only: 2 failed), plus the combined one (6).
4. Commit deps required: NOT DONE, see A2.
5. N24 backslash: tests_pull `s4bd_flush_a_key_outside_...` now lists four backslash keys (asset, asset mid-key, inlay, vector
   tree). Mutant removing `key.contains('\\') ||` fails it (R1).

## Amendment request A2 (required commit deps)
Failure: `PullDeps extends PushDeps, Partial<PullCommitDeps>`; making the members required also changes two files outside my write
list that build `PullDeps` from the push world's deps (`...a.deps`) and expect `pullRun` to end at `prepared`:
tests/syncPullRows.test.ts (the `world.deps` at world setup and the deps around the fast-forward row) and tests/pullWriteSet.test.ts
(the S4b-WSET real-writer guard). With required members they stop type-checking, and with the commit side wired `pullRun` would
commit instead of returning `prepared`. Smallest correction: grant those two files; build their deps from the fake's commit-capable
deps (`pullWorld(...).deps`) or give them a prepare-only entry (`pullPrepare` inside `withSyncSession`) and then drop `commitDepsOf`
(syncPull.ts/pullCommit.ts), keep `CommitCapableDeps = PullDeps`. I did not widen scope. Nothing else in my files depends on it.

## Verification (worktree C:\Projects\RisuAI\.claude\worktrees\sync4b; nothing staged or committed)
- `cargo test --lib --locked s4b`: 55 passed, 0 failed.
- `cargo test --lib --locked sync_folder`: 434 passed, 1 failed (the known pre-existing
  `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`), 1 ignored.
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 28 files, 877 passed.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12996 FILES 0 ERRORS 9 WARNINGS (existing ones).

## Mutants (scratch mirror scratch2c1\m, runner scratch2c1\mutants.ps1 and rmut.ps1, CARGO_TARGET_DIR scratch2c1\target; worktree never mutated)
TS, tests run: pullRecovery, pullDurability, pullCommit, syncPush, syncPushRows, pullWriteSet, syncVectors, syncNativePull (and the
hold row file via the earlier list): the 41 part-b mutants all still killed (results.txt, 1 to 15 failures each; MB64 2), plus:
| mutant | failed |
|---|---|
| MB79 body key out of pre only | 4 |
| MB84 body key out of post only | 2 |
| A1 recovery lengths from locate again | 1 |
| STAGE_LEN_CHUNK value (TS) | 3 |
| MAP stageLen ok -> missing | 6 |
| stageLen length offset | 2 |
| stageLen accepts a longer ok reply | 1 |
| MAP stageLen missing/damaged swapped | 2 |
| stageLen wire sends chunk 0 | 1 |
| fake stageLen length +1 | 11 |
| fake stageLen missing -> ok | 2 |
| A1 recovery length ignores the status | 0 (survives, equivalent: an unreadable stage file then fails the read itself as missing, same stop/list result) |
Rust (filter on the new rows, rresults.txt): R1 backslash check removed (killed), R2 wrong header field, R3 STAGE_LEN_CHUNK value,
R4 length missing mapped damaged, R5 big-endian, R6 length request answered as a chunk, R7 short file mapped damaged,
R8 header not validated: all 8 killed (1 failed each).

## Files and size
Changed this part (line endings kept: Rust and the TS tracked files CRLF, pullRecovery.ts and its test LF): src-tauri stage.rs (+14),
pull.rs (+21), tests_stage.rs (+22), tests_pull.rs (+37), tests_vectors.rs (+7); syncVectors.json (+14/-1);
syncNative.ts, syncSession.ts, pullRecovery.ts (about -13/+13), pullRecovery.test.ts (+64), pullCommit.test.ts (+19),
syncVectors.test.ts (+37), syncNativePull.test.ts (+13), syncNativeFake.ts (+8). About 270 lines this part; S4b-2 total
stays far under 5,000 (git diff --stat: 734 insertions tracked plus the new files).

## Omissions / observations
- Item 4 (A2). devSyncSandbox, syncPullRows E2E/TABLE/GS, S4-RESTORE/ALL guards, S4b-SHAREDUNIT remain for part c2.
- Observation: a failure of `stageLen` itself (`io`) propagates as a native stop in recovery (`stopFromError`), like the old `locate`.
- The plan row text for K21c says "r3 uncommits, resume completes"; implemented and asserted as such.
- No file outside the write list was written; scratch only under scratch2c1.
