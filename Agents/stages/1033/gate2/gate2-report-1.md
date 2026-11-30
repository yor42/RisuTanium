[REJECT]

# Gate 2 (opus-reviewer): #1033 stage A, Rust engine, URI arm

## Summary

Verdict: [REJECT]. Two SUBSTANTIVE findings, both fix-in-this-PR, neither plan-level. The engine itself holds every critical contract I traced (asset lifecycle, durability and commit order, security boundary). The rejection is about a guard and a bound:

- **F1.** The I3 rule "temps carry the sweep name" has no test that bites it. Required mutant M10 survives. I re-ran it myself as G10 and it survives there too.
- **F2.** The memory bound does not account the invalid list. The plan's Memory bound clause says it does, and a code comment says so too.

Everything else is EDITORIAL. The brief says `[PASS]`, but the role profile's token set is [APPROVE]/[EDITORIAL]/[REJECT]; with SUBSTANTIVE findings the token is [REJECT] either way.

Snapshot reviewed:
- Worktree `C:\Projects\RisuAI\.claude\worktrees\1033-a`, branch `claude/1033-a`, HEAD `0123ba5ff`.
- Uncommitted diff of `src-tauri/src/{app_fs,asset_batch,durable_write,lib}.rs` and `src/ts/bootstrap.ts`, plus the untracked `src-tauri/src/native_import.rs` (2,326 lines, sha256 `7658196986016b761e5be2873f5e45617616a9ca6ce41be44c47ffbc78217b86`) and `Agents/mc/1033-a.md`.
- `origin/main` has moved to `2ee7e839a`. `git diff origin/main` shows 30 unrelated files from newer main commits, so I reviewed `git diff HEAD`, which matches the brief's base `0123ba5ff`.

## Findings

### F1. SUBSTANTIVE: T10 does not bite "temps carry the sweep name" (I3); M10 survives
- Follow-up class: fix-in-this-PR. Plan-level: no (Required tests T10, Mutants M10).
- **Evidence:**
  - `MemOps::temp_name` (native_import.rs:1254-1258) always returns a pattern-conforming name.
  - `t10_the_steps_..._with_sweepable_temps` (1887-1906) only asserts that `ops.temp_names` pass `is_temp_name`. That is a tautology about the fake.
  - `t10_real_temp_names_are_sweepable` (1959-1962) tests `RealOps::temp_name` alone.
  - No test checks that the path `write_one_streamed` actually creates and renames (asset_batch.rs, `let temp = directory.join(ops.temp_name());`) has a sweepable file name.
- **Execution:**
  - My mutant G10, the same substitution as the session's M10 (`directory.join(format!("x{}", ops.temp_name()))` in `write_one_streamed`): `test result: ok. 34 passed; 0 failed` (g2mut-result.txt).
  - The session's earlier mutant run shows `M10 | SURVIVED` too.
- **Failure scenario:** a later edit builds the temp path differently, for example with a prefix, a different directory or another helper. A crash then leaves `xrisu-write-*.tmp` files in `assets/` that no sweep removes (`is_temp_name` is the sweep's only selector, app_fs.rs:200). They are also listed as assets by `collect` (asset_batch.rs, `list_assets_sized`), because the temp-name filter there does not match them either. No test fails.
- **Smallest fix:** in the T10 order test (or a new T10 case), record the paths `MemOps` receives in `create_synced`/`create_empty` (the `temps` keys) and the `from` of `rename`. Assert that each file name passes `is_temp_name` and that each parent is the target's directory. Then confirm M10 is killed.

### F2. SUBSTANTIVE: the memory bound does not account the invalid list (plan "Memory bound"; code comment misstates it)
- Follow-up class: fix-in-this-PR. Plan-level: no (Header listing and plan, Memory bound, PLAN.md:103).
- **Evidence:**
  - PLAN.md:103: "the job accounts listed entries (24 B each), plan keys (bytes plus 20 B each) and the invalid list".
  - native_import.rs:56 says "The most listed entries, plan keys and invalid reasons a job accounts". That is false.
  - `Job::accounted` is charged only in `list` (373-380) and `plan` (432-439).
  - `record_invalid` (715-718) pushes a heap `String` reason into `Progress::invalid` with no accounting.
  - The session's draft handoff discloses this as `GATE2_NOTE`.
- **Failure scenario (reasoning, not executed):**
  - The entry names come from the file, and the page builds each key as `'assets/' + name`. A .bin of about 3.7M zero-length entries with refusable names (`""`, `.x`, a trailing dot, about 30 MB on disk) stays under the 192 MiB accounted bound: 24 B listed plus 27 B plan per entry is about 189 MB.
  - Each refused entry then adds a `(u32, String)` record, 32 B plus a reason of about 40 to 70 B plus allocator overhead. That is roughly 350 MB of Rust heap the bound never sees, on top of the 192 MiB it does see.
  - On the Note 9 floor this can get the app process killed mid-copy. D5 keeps the profile intact, so this is not data loss, but it is the hostile-listing memory guarantee the plan names under Security.
- **Smallest fix (either):**
  - Store each invalid record as an ordinal plus a small index into a per-job table of distinct reasons. The reasons come from a finite set in `prepare_put`/`resolve_key`/`ungated_write_refusal`, so each record is a fixed 8 B and fits inside `PLAN_ENTRY_BYTES`.
  - Or charge each plan entry a fixed reserve for its possible invalid record at `plan` time.
  - Either way, correct the comment at line 56 and add a T13 assertion. Waiving it instead needs a recorded maintainer acceptance, because it is SUBSTANTIVE.

### F3. EDITORIAL: TG2 does not assert "each fold group in one queue"; MG2 is killed by TG1, not TG2
- Follow-up class: fix-in-this-PR (one assertion) or known-limitation.
- **Evidence:** `tg2_group_queues_hold_each_fold_group_in_one_queue_in_plan_order` (2128-2147) asserts that each queue holds one group id, in ascending order, and that the counts add up. Under MG2 (queues keyed by `route_key`), the NFC/NFD pair splits into two queues that each still hold a single group id, so TG2 passes.
- **Execution:**
  - My MG2 run: `FAILED. 33 passed; 1 failed`, and only `tg1_fold_pairs_...` failed. TG2 passed.
  - MG3 is also killed only by TG1.
  - The coder report's line "MG2: FAILED tg2" is not reproduced on this snapshot.
- **Consequence:** I13 is still guarded, deterministically, by TG1's delayed-rename hook (Gate 1 editorial 3), so this is not a safety gap. But the test name overclaims, and the plan binds MG2 to TG2.
- **Fix:** assert that for each group id exactly one queue contains it.

### F4. EDITORIAL: the startup-walk wording gives the wrong reason
- Follow-up class: known-limitation (wording).
- **Evidence:**
  - The `take_or_walk_holding` doc (app_fs.rs:318-322) says "The report of the startup walk (it ran before any job could exist) is delivered as before".
  - MC-5614 says "(it runs before a job can exist)".
- **Why it matters:** the startup walk runs on a worker from setup and could in principle overlap a job opened by a page that did not await the sweep. Its safety comes from its cutoff (process start minus 2 s, app_fs.rs:276-284), which no temp of this process can predate. It does not come from ordering.
- **Fix:** reword to "its cutoff is the process start, so it never reaches a temp of this process".

### F5. EDITORIAL: the lib.rs wiring of the sweep flag is untested
- Follow-up class: known-limitation (one line; the coder already discloses it).
- **Evidence:** lib.rs `app_fs_sweep_write_temps` passes `native_import::slot_holds_job()`. TS1 drives `take_or_walk_holding` with a local slot's `holds_job()` (native_import.rs:2283, 2313). A mutant that passes `false` in lib.rs would survive; I reasoned this, I did not run it.
- I traced the expression by reading it: it is read on the blocking worker before `take_or_walk_with` waits. A job that opens after that read writes only temps newer than `arrival`, which `cutoff_for(arrival)` keeps. The lib.rs comment is accurate.

### F6. EDITORIAL: T5 and TG1 cut their expected bodies with Rust's own listing offsets; vectors sha256 not checked
- Follow-up class: known-limitation (the coder discloses it).
- **Evidence:** `Vectors::body` (1416-1421) uses `list_all_in`, which is the code under test. `vectors.json` carries `sha256` per entry, but no offsets.
- **Why it is mitigated:** a wrong offset would also fail the copy-time header check (name length, data length, digest) and t7's name and length equality. A test-local frame parser would remove the circularity cheaply.

### F7. EDITORIAL: the job token has 60 random bits, not 64
- Follow-up class: known-limitation (wording).
- **Evidence:** `random_token` (264-268) takes UUID v4 bytes 0..8. Byte 6 carries the version nibble.
- **Consequence:** none. The token only separates stale jobs within one process. Plan line 89 says "random 64-bit".

### F8. EDITORIAL (process): the session's first mutant run had a failing BASE; its t6 rows from that run are not evidence
- **Evidence:** in the earlier `mutants-result.md`/`mutants.log`, BASE came out KILLED by t6 x3, and M1 and M12 were "killed" by the same tests. At review time the session's re-run shows `BASE | PASS`.
- **My checks on this snapshot:**
  - 25 consecutive runs of the native_import tests in my scratch copy: 25/25 `34 passed`.
  - My G14 (digest compare dropped) is killed by `t6_a_changed_name...` and `t6_workers...`.
- **What the session needs to do:** report mutant rows only from the BASE-PASS re-run.

### Note (not a finding)
`Agents/mc/1033-a.md` is LF-only while sibling `Agents/mc/*.md` files are CRLF in the worktree. With `core.autocrlf=true` the committed blob is LF either way. The six edited code files are all CRLF in the worktree (CR count equals LF count; HEAD blobs are LF under autocrlf), so their endings are preserved.

## Critical contracts (named verdicts)

### 1. Asset lifecycle

**I2: HOLDS.**
- Every write target comes from `prepare_put(&job.base, &item.key)` followed by `ungated_write_refusal` (native_import.rs:800-809) before any directory create or write.
- `DirState::ensure` creates only the target's parent.
- A refused key is recorded `invalid` and the job continues.
- This matches the JS batch route's `write_entries` (prepare_put only; M4 equivalence accepted at Gate 1).
- G-series and M3 (session) are killed by T8.

**I3: HOLDS in code; guard missing (F1).**
- `write_one_streamed`:
  - writes to a temp in the target's directory with `create_new` (RealOps `create_synced`/`create_empty`);
  - appends 1 MiB pieces, then `sync_all`, then `rename_with_retry`;
  - on failure removes only its own temp (`foreign` guard);
  - flushes directories (touched plus parents of created ones) before `done`.
- My G6 (temp kept on failure) is killed by T10 and T11.
- T9 on a real directory target (Windows host): the rename fails after the retry budget, the target stays a directory, no temp is left, and the job ends `failed`. Executed, passing.

**I7/I11: HOLDS (traced).**
- While the slot holds a job, `take_or_walk_holding` drops `assets` and `assets/...` from a fresh walk.
- The AppData root walk is non-recursive (app_fs.rs:157, `sweep_directory(base, "", false, ...)`).
- The page's list holds only `"assets"` (writeTempDirectories.json).
- No other production temp sweep touches `assets/`: the `is_temp_name` callers are a filter in asset listing, chunked_io name construction, and reply_store's own directory.
- My G15 (filter keeps `"assets"`) is killed by both TS1 tests.

**I13: HOLDS.**
- The sequential path runs in plan order.
- The workers path pulls whole `group_queues` queues, keyed by the page's `group` and never by keys.
- My MG1 is killed by t5, tg1 and others. My MG2 and MG3 are killed by TG1 (see F3 for TG2).

### 2. Durability and commit order (I3, I10, D5)

**HOLDS.**
- `run_copy` returns early on any stop, skipping the flush, which is fine (D5: orphans). Otherwise it calls `flush_directories`, then the closing `source.len()` re-check, and only then can `done` be set.
- `done` is set by the thread under the `inner` lock, together with clearing `copying`.
- T10 records the state at each final `sync_dir` and at the closing `len()` (`copying`). My G11 (closing check ignored) is killed by t6.
- `close` refuses `busy` while the state is Copying. `install` refuses while `copying` is set. `copying` is set and cleared only under `inner`.
- Lock order is consistent:
  - `status`: inner, then invalid.
  - `install`: inner, then invalid via `reset`.
  - copy thread: invalid alone, or inner alone.
- No deadlock order exists.

### 3. Security boundary

**HOLDS except F2.**
- `open_with` calls `export_append::check_target(uri, own)` before the opener, with the same `app.config().identifier` as export_append.rs:125. TU1 covers 8 refusals and checks that the opener is never called.
- The open is read-only: plugin-fs is resolved at 2.6.0 per `src-tauri/Cargo.lock`. Its `OpenOptions::default` has every flag false, and `read(true).write(false)` gives `android_mode` `"r"` (lib.rs:370-381 in the registry source).
- On desktop, a non-`file` `FilePath::Url` returns InvalidInput (desktop.rs `path_or_err`), so the URI command opens nothing there.
- No path command is registered; lib.rs adds exactly the 7 `native_import_*` handlers.
- `build.rs` has no app manifest, and no capability grants remote IPC.
- Hostile listing input:
  - lengths use checked u64;
  - a header or body past `fstat` gives `truncated`;
  - a name over 64 KiB gives `overBound`, checked after the past-end test;
  - the read window is at most max(256 KiB, header);
  - copy buffers are fixed (1 MiB + 64 KiB + 8, plus 1 MiB for compare) and never sized by `data_len`;
  - samples are at most 8 x 4096;
  - the ordinal and u32 overflow are checked.
- Gap: the invalid list is not bounded by the accounting (F2).

### Also checked
- **State machine:** forward only (list from opened/listed, plan from listed/planned with a whole listing, copy from planned, terminal only from the thread). Stale tokens get `noJob`. T12 covers it.
- **Workers stop flag:** checked before each queue and each entry. After a halt, other workers finish only the entry in progress; this is the known limitation on `Shared::halt` (editorial 7).
- **Compare branch (`matches_existing`):** regular file (`is_file` follows links, matching the page's `has`), byte-equal, then EOF; the handle is dropped before return; the first piece is reused only while `first_valid`.
  - My G3 (reuse ignoring `first_valid`) is killed by T9 multi-piece.
  - My G4 (trailing bytes ignored) is killed by T9 "longer".
  - The test fake's `open_read`/`is_file` serve the compare branch rather than hiding it: TG1's preload run asserts `present >= 2`.
- **Gate 1 round 3 editorials:** 2 (T5 probes with the group's own keys), 3 (delayed-rename hook), 4 (`FileOps::open_read`) and 7 (comment on `Shared::halt`) are present in the source.
- **Leftover in-place mutation:** none. No `if false`, no `.rev()`, and `route_key` appears only in the TG2 precondition. My scratch copy is byte-identical to the worktree files (`cmp`).

## Rebuttals from the previous round
None. This is the first Gate 2 round.

## Evidence

### Executed

All runs were on the Windows host, in a scratch copy `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2\wt` (src-tauri, the native-copy vectors and three `include_str!` JSON fixtures copied from the worktree; the five changed .rs files are byte-identical). Target dir: `...\risu-1033a\g2-target`.

1. `cargo test --lib --locked native_import`: `test result: ok. 34 passed; 0 failed`. No compiler warning from the changed files.
2. 25 repeated runs of the test binary filtered to `native_import`: 25/25 `34 passed`.
3. Test binary with filters `app_fs asset_batch durable_write export_append store2_gate fs_boundary native_import`: `test result: ok. 275 passed; 0 failed`. This is the T21 Rust guard subset. The count is below the session's per-filter sum of 277 because filters overlap.
4. Reviewer mutants, runners `g2mut.cjs` and `g2mut2.cjs`, in-memory substitution in the scratch copy, which is reset after each:

   | id | rule | result | killing tests |
   |---|---|---|---|
   | G0 | unmutated | 34 passed | |
   | G10 | temp name off-pattern (M10) | SURVIVED (34 passed) | |
   | G3 | first piece reused after a multi-piece compare | killed | t9_an_entry_of_several_pieces... |
   | G4 | compare ignores trailing target bytes | killed | t9_a_difference_or_a_missing_judge_writes |
   | G6 | temp kept after a failed streamed write | killed | t10_a_sync_or_rename_fault..., t11_a_short_read... |
   | G11 | closing size check ignored | killed | t6_a_size_change... |
   | G14 | copy-time name digest not compared | killed | t6_a_changed_name..., t6_workers_stop... |
   | G15 | hold filter keeps `assets` | killed | ts1 (both) |
   | MG1 | sequential plan reversed | killed | t5, tg1, t6 x2, t8, t10 order |
   | MG2 | queues keyed by `route_key` | killed | tg1 only (TG2 passes) |
   | MG3 | worker loop bypasses `group_queues` | killed | tg1 only |

### Read from resolved dependency source
`tauri-plugin-fs-2.6.0` (version from `src-tauri/Cargo.lock`): `desktop.rs` `path_or_err` and `open`; `android.rs` `open` and `resolve_content_uri`; `lib.rs` `android_mode`, `From<OpenOptions>`, `OpenOptions::new`.

### Reasoning only (not executed)
- F2's memory figures.
- F5's lib.rs mutant.
- Windows `seek_read` safety under shared-handle workers (positioned reads).
- Android `cfg(unix)` `read_at`. The session reports `cargo check --target aarch64-linux-android` finished; I did not re-run it (no NDK on my PATH).
- `pnpm check` was not run: the only TS change is a two-line comment in `bootstrap.ts`.

### Session mutant rows I relied on
None as sole evidence. The session's `mutants-result.md` was being re-run during the review (BASE PASS row only at my last read). Its earlier M10 SURVIVED agrees with my G10. Its earlier t6-based rows come from a run whose BASE failed (F8).

## Open items
- F1 and F2 need fixes plus a targeted remediation review. After F1, M10 must be killed (re-run M10 or G10). After F2, add a T13 bound assertion.
- F3 to F7 are wording or one-assertion items, or one-line known limitations.
- Stage C note: `bytes` advances per finished entry (MC-5613). A single entry of several GiB therefore shows no progress across many 15 s polls. The plan's wake-lock rule only re-arms on progress and has a 60 min timeout, so this is fine unless one entry takes over an hour.

## Artifacts (scratch, outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2\wt\` (scratch copy of src-tauri and fixtures; files reset to the worktree content)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2\g2mut.cjs`, `g2mut2.cjs`, `m2list.txt` (runners)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2\g2mut-result.txt`, `g2mut2-result.txt`, `g2mut.log`, `g2mut2.log`
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2\build1.log` (first build, failed on missing fixtures), `build2.log`, `build3.log`, `diff.txt` (`git diff HEAD` of the changed tracked files)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033a\g2-target\` (cargo target dir)
- No repository file was written. No git or index operation other than reads (`status`, `diff`, `show`, `rev-parse`, `log`, `config`).
