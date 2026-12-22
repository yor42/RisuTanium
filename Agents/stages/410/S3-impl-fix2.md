DONE (no commit)

# S3b Gate 2 round 1 remediation (sync3-s3b-fix2)

## Summary
F1, F2 and the G-B test gap are fixed. Pack, index and envelope bytes are unchanged: the Sealer, `open_in_pack` and `open_self` were not touched, and the S2 vector tests plus syncVectors pass. `cargo test --lib --locked sync_folder` from the worktree src-tauri: 287 passed, 0 failed (was 278). No `unsafe` added; the one `unsafe` in sink_desktop.rs is S1's.

## Files changed (all under src-tauri/src/sync_folder/, all CRLF kept)
- envelope.rs: new `pack_chunk_span` and `open_pack_chunk` (pub(crate)).
- push.rs: `verify_chunks`, `WHOLE_OPEN_LIMIT`, `CHUNK_SAMPLE`, the sampled branch of `verify_run`, `stopped_by`, and its use in `run_begin`, `run_recover` and `run_repair_begin`.
- view.rs: `ViewData::newer()` also counts an ok root whose body is `rts > 1`.
- session.rs: `Session.stopped`, `stop_writes`, `close_with`, and a `flush_base` guard. The command `sync_folder_session_close` takes `discard: Option<bool>`. The comment typo is fixed (E3).
- tests_envelope.rs, tests_push.rs, tests_session.rs, tests_base.rs: new tests, listed below.
- mod.rs and lib.rs are unchanged.

## F1 (verify memory, D4.9)
- `pack_chunk_span(entry, i)` gives a chunk's offset inside the envelope and its sealed length.
- `open_pack_chunk(keys, entry, salt, i, sealed)` authenticates one chunk. It uses the same key derivation and nonce (index plus last flag) as `open_chunks`, and the opened bytes are wiped. The oid binding is not checked, because it needs the whole plaintext.
- In `verify_run`, only an envelope that is all of the following goes through `verify_chunks`:
  - the run is above `full_limit`,
  - it is a leaf, side or asset envelope (kinds other than 2, 6, 7),
  - `entry.len > WHOLE_OPEN_LIMIT` (16 MiB; 4096 under cfg(test)).
- `verify_chunks` reads the 16-byte salt, the first chunk, the last chunk and a spread of 8 chunks. Each read is its own `read_range` of at most one chunk plus its tag (a chunk is at most 16 MiB).
- Everything else opens whole as before: runs at or under the limit, tree objects, and envelopes at or under `WHOLE_OPEN_LIMIT`.
- Accepted bound: the largest envelope verify loads whole is 16 MiB, apart from tree objects (kinds 2, 6, 7), which are not chunk-sampled and stay whole as before. A chunk-sampled envelope gets authentication of the sampled chunks, not the oid binding.
- Tests:
  - tests_push `s3_verifyall_a_large_sampled_envelope_is_read_in_bounded_chunks_never_whole`: every read is at most 80 bytes and the total is under a quarter of the envelope.
  - tests_push `s3_verifyall_a_flipped_byte_in_a_sampled_chunk_fails_and_lands_in_bad`: chunks 0, 11, 23 and 93.
  - tests_push `s3_verifyall_an_unsampled_chunk_passes_above_the_limit_and_fails_under_it`.
  - tests_envelope `a_pack_chunk_opens_alone_by_its_span_and_only_with_its_own_index_and_last_flag`.

## F2 (E-a: a newer stop writes nothing, close included)
- Codes that skip the close write:
  - `newer` answered by `run_begin`, `run_recover` or `run_repair_begin` (Rust knows) sets `stopped`, and `flush_base` then drops the dirty edit;
  - `discard=true` on `sync_folder_session_close` (the stops only the page can decide: a snapshot max above the build, or a too-new local unit).
  - Every other stop code (not-fast-forward, needs-choice, verify-failed and so on) keeps the normal close flush.
- `ViewData::newer()` now also counts an ok root with an `rts > 1` body, so `persist_view_state` no longer marks seen/bad dirty for it. This fixes the x1 trigger of the report, which was a damaged root plus a newer body.
- TS side: it can pass `discard: true` in the session_close invoke args after a stop it decided itself. Omitting it keeps today's behaviour.
- Tests (tests_session.rs):
  - `a_newer_root_body_stop_then_close_creates_no_record` (x1)
  - `a_view_with_a_newer_root_body_persists_no_state_even_before_any_begin`
  - `a_newer_root_envelope_stop_then_close_keeps_a_dirty_record_unwritten`
  - `a_page_decided_stop_closes_with_discard_and_creates_no_record` (x2; it also asserts an ordinary close still writes)

## G-B
tests_base `s3_tablekeep_the_old_table_is_removed_only_after_the_advance_record_write` uses a new event log in `LogOps` (renames and removes in order): the record rename must precede `remove:<old table>`.

## Mutants (scratch copy outside the repository; log in mutants.txt; the repository was never mutated)
The copy is the reviewer's G2 copy at %TEMP%\sync3-g2b1\copy, refreshed with the fixed files. Its own tests_g2b1 scratch tests are excluded from the lists below.

| Mutant | Result | Failing repository tests |
|---|---|---|
| F1a: never chunk-sample (whole open) | killed | bounded_chunks, unsampled_chunk |
| F1b: skip the last chunk | killed | flipped_byte_in_a_sampled_chunk |
| F1c: skip the chunk authentication | killed | flipped_byte_in_a_sampled_chunk |
| F1d: ignore the last-chunk flag | killed | chunk envelope unit test, bounded_chunks, unsampled_chunk |
| F2a: newer() ignores a body | first survived (the begin flag covered it); killed after adding the no-begin test | a_view_with_a_newer_root_body_persists_no_state_even_before_any_begin |
| F2b: `stopped` ignored at flush | killed | page_decided, envelope_stop_keeps_dirty |
| F2c: `discard` ignored | killed | page_decided |
| F2d: begin does not set stopped | killed | envelope_stop_keeps_dirty |
| G-B: old table removed before the record write | killed | the new order test |

The F2a kill result was run in the copy: x2 of the scratch tests also failed there, as expected.
x1 and x2 from the report failed at HEAD per the reviewer's run. My repository versions were each shown failing under the matching mutant.

## Omissions and notes
- Editorial E1 and E5 (S5 assumptions about `choice` and `keep`) are not addressed here; they are notes for S5. E2: the decode_base doc order is not changed (outside the ask). E4: push.rs still ends without a trailing newline as at S3b start; not touched.
- `pnpm check` and TS were not run: Rust-only scope.
