[EDITORIAL]

# Gate 2 round 2 (opus-reviewer, fresh): #1033 stage A, Rust engine, URI arm

## Summary

Verdict: [EDITORIAL]. No SUBSTANTIVE finding. F1 and F2 are closed in code, and F1's guard now bites. Every critical contract I traced still holds after the remediation.

Five EDITORIAL items remain:
- **R2-1** (fix-in-this-PR recommended): the T13 bound assertion is written in terms of `PLAN_ENTRY_BYTES`. A refactor that drops the reserve from that constant survives: the session's MF2a, which I re-ran.
- **R2-2:** the over-long-reason assertion is masked by the table cap (GR5 survives).
- **R2-3:** reset keeps the previous job's record capacity, so one comment overclaims (GR7 survives).
- **R2-4** (plan-level note, no regression): the per-entry byte constants are a model, not RSS.
- **R2-5** (process): one session mutant label is wrong.

Round count: this is round 2. Round 1 was [REJECT]. An [EDITORIAL] round neither counts toward nor breaks the streak.

### Snapshot reviewed
- Worktree `C:\Projects\RisuAI\.claude\worktrees\1033-a`, branch `claude/1033-a`, HEAD `0123ba5ff`.
- `origin/main` is now `b8774f137`, so I compared against HEAD, which is the brief's base.
- Uncommitted changes: `src-tauri/src/{app_fs,asset_batch,durable_write,lib}.rs` and `src/ts/bootstrap.ts`.
- Untracked: `src-tauri/src/native_import.rs` (sha256 `45D85CE2FC6D73E51BC7428F33A0C7BDF8A700234F0F6F7036AF3123BA27FEA8`; the hash was the same at the start and the end of the review) and `Agents/mc/1033-a.md`.

### How I isolated the remediation
- I diffed the current files against the round-1 reviewer's scratch copy (`...\risu-1033a\g2\wt`). Its `native_import.rs` hash `7658...7b86` equals the hash the round-1 report recorded.
- Only `native_import.rs` (302-line unified diff) and `app_fs.rs` (one doc comment) changed. `asset_batch.rs`, `durable_write.rs` and `lib.rs` are byte-identical to round 1.
- Diffs: `g2r2\r1-to-r2-native.diff` and `g2r2\r1-to-r2-appfs.diff`.

## Findings

### R2-1. EDITORIAL: the T13 reserve assertion does not pin the reserve inside the charge
- Follow-up class: fix-in-this-PR (one literal in the test).
- **Evidence:**
  - `t13_the_memory_bound_refuses_a_list_and_a_plan_that_pass_it` (native_import.rs:1677-1688) computes `entry = 1 + PLAN_ENTRY_BYTES`, then `tight = 96 + entry - INVALID_RECORD_RESERVE_BYTES`.
  - Under `const PLAN_ENTRY_BYTES: u64 = 20;` (the reserve dropped from the charge), `entry` becomes 21 and `tight` becomes 101. The plan charge of 21 exceeds 101 - 96, so the assertion still holds.
  - The session's MF2a row says SURVIVED. My own re-run (g2r2mut3) gives `test result: ok. 35 passed; 0 failed`.
  - What the test does catch: GR1 (reserve set to 0) and GR2 (`plan` charging a literal 20) are both killed by this test.
- **Failure scenario:** a later edit "simplifies" `PLAN_ENTRY_BYTES` back to 20. The invalid records (8 B, up to 16 B with growth slack) are then unaccounted again, and no test fails.
- **Why EDITORIAL and not SUBSTANTIVE:**
  - The code is correct. `plan` charges `key.len() + PLAN_ENTRY_BYTES` (native_import.rs:486), and that constant includes the 16 B reserve (native_import.rs:60-61).
  - The part of F2 that carried the large failure, the heap `String` per record, is fixed by interning. That part is guarded: GR3, GR4 and GR6 are killed.
  - The unguarded regression would be at most 16 B per plan entry, about 45 MiB at the 192 MiB bound. That is smaller than the accepted model gap in R2-4, and D5 keeps the profile intact.
- **Fix:** write the tight case with a literal, for example `Slot::with_bound(96 + 1 + 20)` refused `overBound`. Or add `assert_eq!(PLAN_ENTRY_BYTES, 20 + INVALID_RECORD_RESERVE_BYTES)` with `INVALID_RECORD_RESERVE_BYTES >= 2 * size_of::<(u32, u32)>()`. Then confirm MF2a is killed.

### R2-2. EDITORIAL: the over-long-reason case is masked by the table cap
- Follow-up class: fix-in-this-PR (move one push into a fresh list) or known-limitation.
- **Evidence:**
  - In `t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason` (1715-1725), `"x".repeat(MAX_REASON_BYTES + 1)` is pushed after the table already holds `MAX_REASONS` entries. It therefore lands on `OTHER_REASON` through the cap branch, whatever the length check does.
  - My GR5 (`let index = if false {`, length cap removed): `35 passed`, SURVIVED.
- **Consequence:** none reachable today. Every refusal reason is a static string of at most about 60 B. I traced each source:
  - `prepare_put`'s `"a key starts with assets/"`;
  - `resolve_key`'s `format!("refused key: {}", key_violation)`, where `key_violation` returns only `&'static str` (durable_write.rs:43-81);
  - `store_keys::require_inside`'s `OUTSIDE_MESSAGE`;
  - the three static `guarded_asset_path` strings (asset_batch.rs:140-157);
  - `ungated_write_refusal -> Option<&'static str>`.

  The length cap is defence in depth, and the comment beside the push overclaims what the test proves.
- **Fix:** push the long reason into a new `InvalidList` and assert it maps to `OTHER_REASON` while the table stays empty.

### R2-3. EDITORIAL: reset keeps the previous job's record capacity; "can never outgrow" overclaims slightly
- Follow-up class: known-limitation, or fix-in-this-PR (one line).
- **Evidence:**
  - `InvalidList::clear` (223-226) calls `Vec::clear`, which keeps the allocation. My scratch measurement (`g2r2\sz\sz.rs`): after 5M pushes, `after clear cap=8388608`.
  - `Progress::reset` runs at `install` (363). A new job therefore starts with the old job's record capacity allocated but not accounted.
  - Worst case: a hostile first job at the bound has about 2.96M records (192 MiB / (24 + 36 + 8)), leaving about 4.19M x 8 B = about 32 MiB retained.
  - While a `Vec` grows, the old and the new buffers coexist for a moment: about 24 B per record, against the 16 B reserved.
  - The `PLAN_ENTRY_BYTES` comment says "the invalid list can never outgrow what the plan already accounted". Across jobs, and during reallocation, that is not strictly true.
  - The list is also not freed on `close`. This behavior predates the remediation: the round-1 `Vec<(u32, String)>` was cleared the same way.
- **Also untested:** my GR7 (reset no longer clears `records`) survives, `35 passed`. No test reopens a slot after a job with refused entries. If that regressed, a second job's `status.invalid` would list the first job's records, while `counts.invalid` was reset.
- **Fix:** make `clear` replace the list with `InvalidList::new()`, optionally also on `close`. Soften the comment to "within one job". Optionally add a T12/T13 case: refused entries, reopen, `status.invalid` empty.

### R2-4. EDITORIAL (plan-level note; not a regression): the accounted bytes are a model, not RSS
- Follow-up class: known-limitation (for D3).
- **Evidence (measured on this host with the same field layouts, `g2r2\sz`):**
  - `PlanItem=40`, `Listed=24`, `rec=8`.
  - Vec capacity reaches 2x length (`max cap/len after len>=4: 1.9999995`).
- **Comparison with the accounting:**
  - The plan (PLAN.md:103) and the code account 24 B per listed entry and key + 20 B per plan entry, plus the new 16 B reserve.
  - In memory, a plan entry is 40 B plus its key's heap allocation (rounded up, plus allocator overhead).
  - Neither the `listed` nor the `plan` vector's growth slack is accounted.
- **Consequence (reasoning only):** on a hostile listing of minimum-length keys (`assets/x`, 8 B), the real heap can be roughly 2 to 2.6 times the accounted bytes, up to about 400 to 500 MB at the 192 MiB bound.
  - For the real census (mean key about 90 B), the factor is about 1.3 to 1.5.
  - No data loss (D5): the outcome is an OOM kill and the JS route was never reached.
  - This is the Gate-1-accepted model; the round-1 reviewer judged F2 against this same model text.
- **Suggestion:** D3's RSS row should include a worst-case small-key listing. Or raise the constants to real sizes (for example 48 / 40 + 32 + key) if the maintainer wants the 192 MiB figure to be a ceiling.

### R2-5. EDITORIAL (process): session mutant MF2c is mislabelled
- **Evidence:** `mutants.cjs` defines MF2c as "invalid records keep full strings (no interning)". Its substitution is `self.reasons.len() < MAX_REASONS` -> `< usize::MAX`, which is the table-cap removal, the same rule as MF2b. It does not remove interning.
- **Covered elsewhere:** the interning rule is covered by my GR3 (`position(...)` replaced with `None::<usize>`), killed by the T13 refused-entries test.
- **Fix:** relabel or replace the row before quoting it in the PR.

## Round-1 findings and the remediation

Round 1 had no rebuttals: the session applied every fix the remediation brief listed.

### F1 (SUBSTANTIVE): closed
- `MemOps` records `created` (in `create_synced` and `create_empty`) and `rename_froms` (in `rename`, recorded before the fault injection).
- `t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps` (2024-2035) asserts:
  - two creates;
  - `froms == created`;
  - every file name passes `is_temp_name`;
  - every parent equals `base/assets`, for the multi-piece and the single-piece entry.
- **Executed:**
  - G10 (`format!("x{}", ...)` in `write_one_streamed`, anchored): killed by that T10 test.
  - G10b (temp in the target's grandparent): killed by T10 and `ts1_a_job_paused_in_a_write_survives_a_fresh_walk_and_ends_done`.
  - The session's M10 row: KILLED, which agrees.

### F2 (SUBSTANTIVE): closed in code; guard partly weak (R2-1, R2-2)
- Records are a fixed `Vec<(u32, u32)>` (8 B, asserted with `size_of_val`) indexing an interned table. The table holds at most 64 strings of at most 256 B; anything else maps to `OTHER_REASON`.
- `record_invalid` has a single call site in `process_entry` (861). Each plan entry is processed at most once: either sequentially in plan order, or through `group_queues`, which partitions the indices. So the number of records is at most the number of planned entries.
- The 16 B reserve is charged in `plan`, through `PLAN_ENTRY_BYTES = 20 + 16`.
- The `MEMORY_BOUND_BYTES` comment (67-70) now states accurately what is and is not accounted.
- `status` output shape: unchanged (`{ordinal, reason}` per page entry, `invalidNext`). Its reason text is unchanged, because there are fewer than 64 distinct reasons and all are under 256 B (R2-2 trace).
- The 16 B deviation from the brief's 8 B is acceptable and justified: capacity can reach 2x length (measured).

### Other round-1 findings
- **F3: closed.** TG2 now asserts that each group id is held by exactly one queue (2273-2278). MG2 is killed by TG2 and TG1 in both my run and the session's.
- **F4: closed.** The app_fs.rs `take_or_walk_holding` doc and MC-5614 now give the cutoff as the reason. This matches the round-1 trace (cutoff is the process start minus the margin).
- **F5: disposition acceptable as a one-line known-limitation.**
  - `lib.rs` is byte-identical to round 1.
  - A regression there would let a live sweep remove a running job's temp only when the temp predates the arrival minus the margin. The job's next `append`/`rename` then fails, so the job ends `failed` with the target untouched (I3/D5).
  - The result is a failed import, not data loss. The stage B TS tests T18/T19 cover the page side.
- **F6: closed.** `Vectors::body` (1478-1494) now parses frames itself (u32 LE name length, name, u32 LE data length, body). T5 and TG1 no longer depend on `list_all_in`. T7 still uses the listing, which is the code under test there, as intended.
- **F7: closed.** `random_token` takes bytes 0-3 of two v4 UUIDs. In a v4 UUID the version nibble is in byte 6 and the variant bits are in byte 8, so all 64 bits are random. The doc says so.
- **F8: process satisfied.** The session's current `mutants-result.md` run has `BASE | PASS ... 35 passed`.

## Critical contracts after the remediation

The remediation touched no write, rename, flush, ordering or open path. `asset_batch.rs`, `durable_write.rs` and `lib.rs` are byte-identical to round 1. The `native_import.rs` changes are confined to:
- the `InvalidList` type and its use in `record_invalid` and `status`;
- the constants;
- `random_token`;
- test-only code.

I re-read the changed regions and the copy path around them in full: 1-560, 560-960, 1660-1730, 1990-2093 and 2255-2283.

### Asset lifecycle (I2, I3, I7, I11, I13): HOLDS
- **I2:** unchanged. `prepare_put`, then `ungated_write_refusal`, then a refused key goes to `record_invalid`, and the job continues (855-863). The session's M3 is killed.
- **I3:** unchanged in code, and now guarded (F1).
- **I7/I11:** unchanged. Both TS1 tests pass, and the session's MS1 is killed.
- **I13:** `group_queues` is unchanged. MG1, MG2 and MG3 are killed (session rows; my MG2).

### Durability and commit order (I3, I10, D5): HOLDS
- No change to `run_copy`, `flush_directories` or the closing `len()`, and none to where `done` is set.
- The session's M7a/b, M8, M9, M16a/b and M14 are killed.
- **Lock order is unchanged:**
  - `status`: `inner` then `invalid`.
  - `install`/`reset`: `inner` then `invalid`.
  - `record_invalid`: `invalid` alone.

  `InvalidList` adds no lock and does no I/O under the lock. Its `position` scan is bounded by 64.

### Security boundary: HOLDS
- `check_target` runs before the opener (569-573), and the session's MU1 is killed.
- The source is opened read-only, no path command is registered, and the key rules are the same as the JS route's. None of this changed.
- Memory on hostile listing input:
  - the invalid list is now bounded per job by the plan charge;
  - the reason table is a fixed size;
  - residual items are R2-3 (capacity carried across jobs, about 32 MiB at most) and R2-4 (the model factor).
- `u32::MAX` as the "other" index is safe: `reasons.get` returns `None`, which maps to `OTHER_REASON`.

## Evidence

### Executed

All runs were on the Windows host, in a scratch copy at `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2r2\wt`:
- I copied it from the round-1 scratch, then copied the five changed `.rs` files over from the worktree.
- I verified it with `cmp`: all 217 non-target `src-tauri` files and the 6 fixture files are byte-identical to the worktree.
- Target dir: `...\risu-1033a\g2r2-target`, seeded by a copy of `g2-target`.

1. `cargo test --lib --locked native_import`: `test result: ok. 35 passed; 0 failed; 0 ignored; 0 measured; 540 filtered out`. The log (`build1.log`) has no warning lines.
2. The test binary filtered to `native_import`, run 15 times: 15/15 `35 passed`.
3. `cargo test --lib --locked -- app_fs asset_batch durable_write export_append store2_gate fs_boundary native_import` (T21 Rust guard subset): `test result: ok. 276 passed; 0 failed`. That is round 1's 275 plus the one new T13 test.
4. Reviewer mutants (in-memory substitution in the scratch copy, reset from the worktree after each). After the last run, `cmp` showed the scratch `native_import.rs` equal to the worktree.

   | id | rule | result | killing tests |
   |---|---|---|---|
   | G0 | unmutated | 35 passed | |
   | G10 | temp name off-pattern in `write_one_streamed` (M10; anchored run g2r2mut2) | killed | t10_the_steps_... |
   | G10b | temp outside the target directory in `write_one_streamed` | killed | t10_the_steps_..., ts1_a_job_paused_... |
   | GR1 | `INVALID_RECORD_RESERVE_BYTES = 0` | killed | t13_the_memory_bound_... |
   | GR2 | `plan` charges key + 20 | killed | t13_the_memory_bound_... |
   | GR3 | reasons not interned | killed | t13_refused_entries_... |
   | GR4 | table cap removed | killed | t13_refused_entries_... |
   | GR5 | reason length cap removed | **SURVIVED** (R2-2) | |
   | GR6 | `status` ignores the reason index | killed | t13_refused_entries_... |
   | GR7 | reset keeps old records | **SURVIVED** (R2-3) | |
   | MG2 | queues keyed by `route_key` | killed | tg2_..., tg1_... |
   | MF2a | reserve dropped from `PLAN_ENTRY_BYTES` (re-run of the session's row, g2r2mut3) | **SURVIVED** (R2-1) | |

   Correction to my own first run: the unanchored G10 and G10b rows in `g2r2mut-result.txt` (both "35 passed") mutated the first `let temp = directory.join(ops.temp_name());`, which is in `write_one` (asset_batch.rs:268, the JS batch route), not `write_one_streamed` (311). Those rows are invalid. The anchored g2r2mut2 run replaces them.
5. A size and growth probe (`g2r2\sz\sz.rs`, rustc -O), giving the R2-3 and R2-4 figures quoted there.
6. Line endings: `native_import.rs` LF=CR=2462, `app_fs.rs` LF=CR=1371, `asset_batch.rs` LF=CR=2600, so CRLF is preserved. No leftover mutant text in the worktree (grep for `if false`, `.rev()`, `None::<usize>` and `format!("x{}"`: 0 matches).

### Session mutant rows I relied on
These come from `...\risu-1033a\mutants-result.md`, current run, `BASE | PASS 35 passed`. I read 32 rows: BASE plus 31 mutants (COMPLETE as of my last read).
- As corroboration only: M10 (agrees with my G10), MG2 (agrees with mine), M3, MS1, MU1, M7a/b, M8, M9, M16a/b, M14.
- MF2a SURVIVED: I re-ran it myself.
- MF2c: mislabelled (R2-5).

None of these session rows is the sole basis of a contract verdict above.

### Reasoning only (not executed)
- The R2-4 memory factors.
- F5's consequence.
- That Android `cfg(unix)` is unaffected: the remediation uses only std types, and the `cfg(unix)` `read_at` is unchanged. I did not re-run `cargo check --target aarch64-linux-android` (no NDK on my PATH). The fix report says it finished.
- `pnpm check`: not run. The remediation changed no TS file, and `bootstrap.ts` is identical to round 1's two-line comment change.

## Open items
- R2-1 and R2-2: one-line test fixes, recommended in this PR. After R2-1, MF2a should be killed.
- R2-3: one-line `clear` change plus a comment wording fix, or a one-line known-limitation in the PR body.
- R2-4: carry forward to D3 (RSS on a small-key hostile listing), or raise the constants. This is the maintainer's call if a hard ceiling is wanted.
- R2-5: fix the mutant label before quoting the row.
- F5: one-line known-limitation in the PR body.

## Artifacts (scratch, outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2r2\wt\`: scratch copy, reset to the worktree content.
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2r2-target\`: cargo target dir.
- `...\g2r2\r1-to-r2-native.diff`, `r1-to-r2-appfs.diff`.
- `...\g2r2\build1.log`, `t21.log`.
- `...\g2r2\g2r2mut.cjs`, `g2r2mut2.cjs`, `g2r2mut3.cjs`, with matching `-result.txt` and `.log` files.
- `...\g2r2\sz\sz.rs`, `sz.exe`.
- No repository file was written. The only git commands were reads (`status`, `rev-parse`, `diff --stat`). The session's `...\risu-1033a\mut` directory was not touched.
