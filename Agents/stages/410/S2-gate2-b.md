[REJECT]

# Gate 2, #410 stage S2b (marker, slots, unlock, publish, prune, init, key holder)

Reviewer: opus-reviewer, fresh instance, 2026-12-22. I did not write to the repository. Scratch files are only under `%TEMP%\g2b-review` and this file.

## Summary

- **Verdict [REJECT].** Two SUBSTANTIVE findings, both small test gaps (fix-in-this-PR, classification verification-gap, plan-level: no). The production code is correct on both points; the gap is that nothing would catch a regression.
  - **F1:** the plan's S2-UNLOCK (a) "10 B read" is not asserted anywhere. My mutant R4 (read the whole listed size) survives all 128 Rust rows. Over the real `DesktopSink`, R4 turns a `<id26>.rtk` file larger than 64 MiB from a damaged slot into an `io` failure of every slots command.
  - **F2:** the TS mapping `tooMany -> slotsDamaged` is untested, because the TS fake's 257-slot reply is not the shape Rust sends. Mutant T1 (drop `|| reply.tooMany`) survives, and against the real Rust reply it would show G-t1 `slotsArriving` instead of G-t2 `slotsDamaged`.
- **Contracts that hold.** Everything else I checked matches PLAN-S2 r3 and MC-14740..14747:
  - slot v1 layout, the same in both languages;
  - classification order (F1 of Gate 1: v2 at any length is newer; v1 not 220 B is damaged; reserved non-zero is newer);
  - the marker parse table and its 4 KiB cap;
  - init: slot first, then the marker through `create_exclusive`; the race answers `joinExisting` and removes the loser's own slot; `leftoverData` at begin and at commit with zero writes;
  - publish refusals: marker not ok, a newer slot, too many slots, foreign or invalid, slotId present, `created <=` the replaced slot's;
  - the prune guard: the order rule, the `replaces` edge, the keep-named, newer and not-candidate refusals, and it never touches foreign, newer, damaged or stray files;
  - a wrong password writes nothing;
  - the key holder wipes, and no key reaches `Debug` or `Serialize`;
  - the commands are desktop-gated and act only on the bound folder.
- **Executed:**
  - `cargo test --lib --locked sync_folder`: 128/128 pass. Vitest: 54/54 pass. svelte-check: 0 errors.
  - The handler-scanning vitest files pass: 49/49.
  - 10 reviewer mutants: 6 killed (Rust R1, R3, R5; TS T3, T4; the baseline runs are clean), 4 survived (R2, R4, T1, T2).
  - A scratch `DesktopSink` row ran init, publish and prune with junk in `keys/`. It passes on the real code and fails under R4.
  - The control-byte scan of all 16 changed files is clean.

## Findings

### F1 SUBSTANTIVE, fix-in-this-PR, classification: verification-gap, plan-level: no (plan section "Required tests", S2-UNLOCK row (a))

- **Contract.** PLAN-S2 "Classification" says "Rust reads `read_range(0,220)` at 220 B, else `read_range(0, min(size,10))`". S2-UNLOCK (a) requires "only a 300 B v2 slot: `newer`, 0 KDF, 10 B read". `slots.rs` `scan_slots` implements this correctly (`let want = if size == SLOT_LEN ... else size.min(HEAD_LEN)`).
- **Input or state.** `keys/` holds a file whose name is a valid `<id26>.rtk` and whose size is not 220 B. Examples: a 300 B v2 slot (the plan row), or any file over `READ_RANGE_CAP` (64 MiB), such as a sync-client artefact or user junk.
- **Expected.** Only the first 10 bytes are read. The file classifies as newer or damaged, and every other slot stays usable.
- **Observed (executed).**
  - Mutant R4 (`let want = size;`) passes all 128 `sync_folder` rows. No row asserts the read length: `MemSink::read_range` logs nothing, and the TS fake does not model reads.
  - My scratch row `g2b_desktop_init_publish_prune_with_junk_in_keys` runs over the real `DesktopSink` with a 70 MiB `jjj...j.rtk`. It passes on the real code. Under R4 it panics at the first `slots_list(&sink).unwrap()` after the junk is written: `read_range` answers `too-large`, `scan_slots` maps that to `io`, and so unlock, publish and prune would all fail on that folder until the file is removed.
- **Affected scope.** Every slots command; S3 and S7 inherit the behaviour.
- **Closure.** A repository row kills R4. Either of these works:
  - a `MemSink` row with a valid-named `.rtk` over `READ_RANGE_CAP` (MemSink already answers `too-large`) asserting `damaged_present` and no `io`; or
  - a read-length log on `MemSink::read_range` asserting 10 bytes for the 300 B v2 of row (a).

### F2 SUBSTANTIVE, fix-in-this-PR, classification: verification-gap, plan-level: no (plan sections "Classification", "Unlock" table, S2-SLOTCAP "257 slots: `slotsDamaged`")

- **Contract.** More than 256 slots gives `tooMany`, which maps to `slotsDamaged` (G-t2) (Gate 1 r2 E1, unlock table row 3).
- **Input or state.** Rust `slots_list` with `too_many` answers `slots: []`, `newer_present: false` and `damaged_present: false`, because `scan_slots` returns before reading anything.
- **Expected.** `unlock` answers `slotsDamaged`. `syncKeys.ts` `unlock` does this through `|| reply.tooMany`.
- **Observed (executed).** Mutant T1 (drop `|| reply.tooMany`) passes all 47 TS rows. The test "more than 256 listed slots is slotsDamaged" uses `FakeFolder.slotsList`, which still classifies the 257 one-byte files. It reports `damagedPresent: true` plus `tooMany`, so `candidates.length === 0 && damagedPresent` gives `slotsDamaged` whether or not the `tooMany` term exists. Against the reply Rust actually sends, T1 would answer `slotsArriving` (G-t1, "wait for your sync client") instead of G-t2.
- **Affected scope.** The unlock result and the S7 card choice. There is no write.
- **Closure.** The TS row feeds the reply shape Rust sends for `too_many` (no slots, no flags), for example by making `FakeFolder` return early above 256, and mutant T1 is then killed.

### E1 EDITORIAL: the lib.rs registration comment (deviation 4)

The comment in `lib.rs` says "registered so the stage's rows can drive them". No row drives them through Tauri, because the TS rows use the injected `SyncNative` fake. The five commands are page-reachable on desktop from this commit on, and are gated by `platform_gate(cfg!(desktop))` plus a bound Ok record root (`slots.rs` `run`, `with_bound_sink`). My judgement on deviation 4: accept the registration. It is the same posture as S1's pick, forget and status commands, nothing in `src` calls `tauriSyncNative`, and the plan lists `lib.rs` as changed. Reword the comment to say what holds: registered ahead of the first caller, desktop and bound folder only. Record "registered, uncalled" in the stage handoff.

### E2 EDITORIAL: the `SyncSink::create_exclusive` trait doc omits the auto-renaming sink clause (deviation 5)

PLAN-S2 says "an auto-renaming sink deletes its renamed file and answers `exists`". No sink in the tree renames, so nothing is unbuilt today. The trait doc is the contract a later sink (an Android SAF sink, where document creation can pick a new name on conflict) will implement. Add that clause to the doc in `sink.rs` so it is not lost. Deviation 5 (the method added to the trait) is accepted.

### E3 EDITORIAL: the `may_delete` comment overstates

`slots.rs` `SlotInfo::may_delete` says "Never zero slots: the greatest slot is deletable by no other". An upward `replaces` edge breaks that sentence: the skew row `s2_slot_skew_...` itself deletes the greatest slot. The invariant holds because `slot_publish` refuses `created <=` the replaced slot's, so every edge a publish makes goes downward. Cite MC-14747 and the publish rule (Gate 1 E6) in place of the absolute claim.

### E4 EDITORIAL: small style and naming points

- `syncVectors.test.ts` closes a `describe` with `})})` on one line.
- `tests_slots.rs` has no blank line between the no-zero row and the skew `#[test]`.
- The name `s2_wipe_replace_wipes_the_old_keys_before_taking_the_new` claims a wipe the test cannot observe. `copy_from_slice` overwrites all 64 bytes, so a dropped `clear()` in `replace_from` is an equivalent mutant. Name it for what it checks: a refused replacement keeps the old keys, and an accepted one holds the new.

## Deviation judgements (impl-b.md 1-9)

| # | Judgement |
|---|---|
| 1 Argon2id and the unwrap in TS only | Accepted. The plan puts unlock in TS with an injectable `Kdf`, and Rust never sees a password. Rust's caps are the classification ceilings, equal to `policy.ts` (`M_CEIL_KIB` 1,048,576, `WORK_CAP` 4,194,304, `MAX_LANES` 8; checked). |
| 2 Holder `Box<Zeroizing<[u8;64]>>`, no ring key | Accepted. S2b holds no ring key, so the `MaybeUninit` pattern has nothing to wrap. The drop wipe comes from `Zeroizing` (reasoned, not observable). There is no `Debug`, `Clone` or `Serialize`; `probe()` is `cfg(test)`. |
| 3 S2-WIPE TS scope | Accepted for unlock. The KEK is wiped in `finally` in `buildSlotWith` and `openSlot`, a refused FK on a commit mismatch, and K_commit. See the non-blocking note on `initFolder`. |
| 4 Commands registered | Accepted, with E1. |
| 5 `create_exclusive` on the trait; no auto-rename | Accepted, with E2. |
| 6 base64 over IPC; `created` as a JSON number | Accepted. TS orders by the bytes' bigint, never by the JSON number. |
| 7 Cheap KDF in vectors | Accepted. Real Argon2id and GCM are covered by "the real Argon2id and AES-GCM open a slot built with the same code". |
| 8 `SlotsCode` enum | Accepted. Its codes are static strings. |
| 9 Plan slip in the no-zero row | Accepted. The row as built (T = S+1) is the monotonic case. The non-monotonic cycle is closed by the publish refusal rows (equal and smaller `created`), which I re-killed with R3, and by the implementer's M-ah. |

## Gate 1 items E1-E8 and S2a Gate 2 E1

- **E1 (M-n fixture).** Satisfied. `s2_slot_prune_refusals_delete_nothing` uses A(10), B(20) replaces A, and U(5) with keep=A. Without the refusal, U would be deleted by order, so the count of 3 shows the refusal.
- **E2.** Satisfied. The Rust consumer reads hex values. The TS producer compares parsed objects (`toEqual`), and the `rust` section is untouched (numstat: +146, -0).
- **E3.** Satisfied: the equal-`created` publish row.
- **E5.** Satisfied: `wrong` carries `extraSlots`.
- **E7.** Satisfied: `PruneReply.size_changed` and `s2_slot_a_size_change_counts_as_not_deleted_and_is_reported`.
- **E4, E6, E8.** These are document items for the stage handoff and DESIGN amendments; the code is consistent with them (format "newer" is `SlotScan.newer`, the order is `order_key`). E6 also touches E3 above.
- **S2a Gate 2 E1 (MemSink listing).** Closed. `MemSink::list` now fills the marker, copies, valid (temps included, as in `classify`) and strays. My `DesktopSink` row gives the same init, publish, prune and refusal outcomes on the real sink (Evidence V5).

## Failure scenarios from the brief

| Scenario | Result |
|---|---|
| Prune or publish leaving zero slots, or deleting a newer slot | Holds. `may_delete` follows the order or the `replaces` edge; keep-named, `newer` and `marker-not-ok` refuse; publish enforces monotonic `created`. R1 and R3 are killed. R2 survives (see the non-blocking notes); its distinguishing input needs an upward edge, which publish prevents for listed targets. |
| A wrong password, or a newer or damaged slot, causing a write | Holds. TS `unlock` calls prune only after `ok`, which the test "writes nothing" checks. Publish and prune refuse on a newer slot. Init over a newer or damaged marker or leftovers writes nothing (rows checked). |
| Key bytes left unwiped, logged or serialized | Holds in Rust. TS has the `initFolder` note below. |
| A slot from another folderId accepted | Holds. `classify_slot` returns `Foreign`; publish answers `slot-invalid`; `init_commit` checks the slot against begin's ids. |
| v2 or odd-length slots misclassified | Holds; both tables and the `ts.slots` vectors agree. The read-length half is F1. |
| Init race leaving two markers | Holds locally through `create_exclusive`. S2-WIN: `s2_marker_create_exclusive_publishes_once_on_the_real_fs_and_never_replaces` passed on this Windows host's NTFS temp directory through `Capability::NoReplace`. |
| A page-reachable command bypassing the gate or the run lock | The gate and the bound-folder check hold. The slot commands do not take the S1 run lock, so they can interleave with pick and forget. Gate 1 r1 already recorded that S2 work is not under the run lock; it becomes an S3 obligation (non-blocking). |
| MemSink hiding a desktop listing bug | Not found (V5). |

## Non-blocking improvements (advisory)

- **R2 (survived).** Add a skew refusal row: keep=A over {A(10), B(5) replaces A} must answer `keep-named`. This pins MC-14747's last sentence ("a slot that names another as replaced always wins over it") when the replacer orders below its target. It is about 6 lines. Today that input is reachable only through an upward edge, for example a publish while the target is not listed.
- **T2 (survived).** Unlock precedence `newer` over `slotsDamaged`: a v2 slot beside a v1 slot whose commitment fails should answer `newer` (the unlock table says the first matching row wins). It is about 8 lines.
- **`initFolder` FK.** `syncKeys.ts` `initFolder` wipes the fresh FK on `verify` failure and on a non-`created` commit. It does not wipe it when `buildSlotWith` or `verifySlot` throws, or when `native.initCommit` rejects (`io`). A `try { ... } catch { fk.fill(0); throw }` covers this. The JS heap wipe is best-effort (MC-698), so this is not blocking.
- **S3 obligation.** Take the run lock, or check `running()`, around the slot commands once S3 has runs, so pick or forget cannot rebind mid-operation.
- **`DesktopSink::create_exclusive`.** `self.path_of(&to.components())?` runs after the temp is staged and would leave the temp on error. This cannot happen for the fixed marker and slot names; move it before `create_temp` for tidiness.

## Evidence

Snapshot:

- Worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 8a6d7c68a, plus the uncommitted S2b diff (16 files).
- V0 (executed): `git diff HEAD --binary` equals `%TEMP%\sync410\s2b.diff` modulo CR, `equal=True`, both at the start and at the end of the review.
- `git status --short` was unchanged by my runs.
- Platform: Windows 11, cargo `--locked` with the tracked `Cargo.lock`, Node with the worktree's `node_modules` junction. `SYNC_VECTORS_WRITE` was unset in every run.

Commands and results:

- **V1 cargo (executed).** In `src-tauri`, `CARGO_TARGET_DIR=%TEMP%\g2b-review\target cargo test --lib --locked sync_folder` gave `test result: ok. 128 passed; 0 failed; 1481 filtered out`, exit 0. The one warning is pre-existing (`saf_tree/key.rs` unused `Digest`, `Sha256`). Log: `%TEMP%\g2b-review\cargo.log`.
- **V2 vitest (executed).** `node node_modules/vitest/vitest.mjs run src/ts/drive/sync util/buildPipelineWorkflows.test.ts` gave 3 files, 54 tests passed. Then `src/ts/tauriCapabilities.test.ts`, `src/ts/nativeReply/tests/nativeReplyCommands.test.ts`, `src/ts/tests/desktopRestart.test.ts` and `src/ts/drive/tests/rtb/rtbRestoreLog.scan.test.ts` (the `generate_handler!` scanners, run because `lib.rs` changed) gave 4 files, 49 tests passed.
- **V3 svelte-check (executed).** The `pnpm check` body with an 8 GB heap gave `COMPLETED 12228 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. No warning is in a changed file: the warnings are in the WindowedSegment harnesses, the Hold fixtures and `tsconfig.json`. Log: `%TEMP%\g2b-review\check.log`.
- **V4 Rust mutants (executed).**
  - Scratch copy of `src-tauri` with `src` junctioned. Script `%TEMP%\g2b-review\mut.ps1`, results `mut-results.txt`.
  - BASELINE: 128 pass.

  | Mutant | Result | Failing row |
  |---|---|---|
  | R1 (prune order): `self.order_key() > other.order_key()` becomes `self.created > other.created` | KILLED | `s2_slot_a_created_tie_goes_by_slot_id` |
  | R2 (prune order, keep-named): the refusal counts only namers ordered after keep | SURVIVED | (non-blocking note) |
  | R3 (N3 publish refusal): publish clears `scan.newer` | KILLED | `s2_slot_publish_refuses_with_zero_writes` |
  | R4 (unlock classification read): `let want = size;` | SURVIVED | (F1) |
  | R5 (unlock flag): `reply.damaged_present = false` | KILLED | `s2_unlock_list_reports_candidates_newest_first_with_bytes_and_flags` |

  The job's exit code 101 is the last killed mutant's code passed through; the log ends `done`.
- **V5 DesktopSink row (executed).**
  - Scratch test `%TEMP%\g2b-review\tests_g2b.rs`, added only to the scratch copy's `mod.rs` and run by `run-g2b.ps1`.
  - The row runs on the real FS: init begin and commit, a `markerOk` re-begin, publish refused on equal `created`, publish B replaces A, `slot-exists` on a second publish, then a 70 MiB junk `.rtk`, a 300 B v2 and a `notes.txt` stray. It then checks: list (newer + damaged, 2 candidates); prune refused `newer-slot`; publish refused `newer-slot`; after the v2 is removed, keep=A refused `keep-named`; keep=B deletes exactly A; junk and stray kept.
  - Real code: 1 passed. With R4: the row panics at `tests_g2b.rs:49` (`slots_list(...).unwrap()` returns `io`); results in `g2b-desktop.txt`.
- **V6 TS mutants (executed).**
  - Scratch `%TEMP%\g2b-review\mts`; script `mut-ts.ps1`, results `mut-ts-results.txt`.
  - BASELINE: 47 pass.

  | Mutant | Result | Failing rows |
  |---|---|---|
  | T1: `unlock` drops `\|\| reply.tooMany` | SURVIVED | (F2) |
  | T2: `newer` only when `commitFail === 0` | SURVIVED | (non-blocking note) |
  | T3: prune called when nothing is deletable | KILLED | 6 rows |
  | T4: rewrap `created = opened.created + 1` always (M-ag's mirror for a clock ahead) | KILLED | "a rewrap verifies, publishes, reads back, and only then prunes" |

  Exit 1 is the last mutant's code; the log ends `done`.
- **V7 control bytes and line endings (executed).** Byte scan of all 16 changed files: no byte below 0x20 other than CR, LF or tab. Every `.rs` and `.ts` file has CR count equal to LF count. `syncVectors.json` is LF; S2a's reviewer already ran it as CRLF (decoded compare).
- **V8 source reads.** `slots.rs` (whole), and the diffs of `sink_desktop.rs`, `keys.rs`, `test_mem_sink.rs`, `tests_sink.rs`, `tests_vectors.rs`, `syncVectors.test.ts`, `lib.rs`, `mod.rs` and `sink.rs`. Also `syncKeys.ts` and `syncNative.ts` (whole), `syncKeys.test.ts` (whole), `tests_slots.rs` (whole), `tests_keys.rs`, `sink.rs` `classify` and `Listing`, `record.rs` (run lock, `bound_canon`, `device_tag`), `policy.ts` and `build.rs` (no app manifest: app commands are not ACL-scoped, the same as S1's). A grep for production callers of `tauriSyncNative` and the command names finds none outside `syncNative.ts`.

Implementer claims that I relied on without re-running: its kills of M-k, M-q, M-o, M-f, M-h, M-u, M-y, M-n, M-p, M-v, M-z, M-aa, M-ad, M-ah, M-b, M-l and the TS M-series (`%TEMP%\sync410\mut-b\*-results*.txt`, not opened). Where my mutants overlap (R1, R3, R5, T3, T4) the result agrees.

## Open items

- No maintainer question.
- Closing F1 and F2 needs only a targeted re-check: kill R4 and T1 with the new rows, re-run `cargo test --lib --locked sync_folder` and the sync vitest files. No full Gate 2 restart.

## Artifacts (all outside the repository)

`%TEMP%\g2b-review\`:

- logs: `now.diff`, `end.diff`, `cargo.log`, `vitest.log`, `vitest-handlers.log`, `check.log`;
- mutant runs: `mut.ps1`, `mut-run.log`, `mut-results.txt`, `mut-ts.ps1`, `mut-ts-run.log`, `mut-ts-results.txt`;
- scratch row: `tests_g2b.rs`, `run-g2b.ps1`, `run-g2b.log`, `g2b-desktop.txt`;
- scratch trees and build output: `mut\` (copy of `src-tauri`; the junction is removed), `mts\` (TS copy; the junction is removed), `target\`;
- this file, `%TEMP%\sync410\gate2-b.md`.
