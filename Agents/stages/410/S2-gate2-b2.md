[EDITORIAL]

# Gate 2 remediation check, #410 stage S2b (round 2)

Reviewer: opus-reviewer, fresh instance, 2026-12-22. I made no repository writes and no git or index operations. Scratch is only under `%TEMP%\g2b2-review` and this file.

## Summary

- **F1 is CLOSED** (executed). The new row `s2_unlock_a_slot_that_is_not_220_bytes_is_classified_from_its_first_10_bytes_only` kills R4 (`let want = size;`). It also kills R4c, a narrower mutant that reads the whole size only above `READ_RANGE_CAP`, so both halves of the row carry weight: the 10-byte read length, and "a file over the cap is damaged, not `io`".
- **F2 is CLOSED** (executed). `FakeFolder.slotsList` now gives the reply shape Rust sends above 256 slots, and T1 (drop `|| reply.tooMany`) is killed. The control T1f puts back the old fake behaviour with T1 applied, and T1 then survives. So the test change itself is what closes the gap.
- **E1, E2 and E4 are applied as asked. E3 is applied, but the new sentence still overstates in one case** (finding E5 below, EDITORIAL). That one comment wording is the only reason the verdict is [EDITORIAL].
- **Scope.** I computed the remediation delta myself (diff of `s2b.diff` against the current `git diff HEAD --binary`). It is byte-identical to the supplied `s2b-remed.diff` (`SAME_DELTA`). It touches only test code (`test_mem_sink.rs`, `tests_slots.rs`, `tests_keys.rs` rename, `syncKeys.test.ts`, `syncVectors.test.ts`) and three comments (`lib.rs`, `sink.rs`, `slots.rs`). No production logic changed.
- No new defect found. No maintainer question. No new-risk hold.

## Findings

### E5 EDITORIAL: the reworded `may_delete` comment (prior E3) still states an absolute that fails when the target is not listed

- **Where.** `slots.rs`, the `SlotInfo::may_delete` doc: "Never zero slots holds because `slot_publish` refuses a `replaces` edge whose `created` is not above its target's, so every edge a publish makes goes downward in the order."
- **Source.** `slot_publish` refuses `ReplacesOrder` only for a target it can see: `if let Some(target) = info.replaces.as_ref().and_then(|id| scan.find(id))`. Its own doc says so correctly ("names a listed candidate"). When the target is not listed, for example not yet synced, a publish can create an upward edge. That is the same case the previous report gave for R2.
- **Code impact.** None. Never-zero still holds in that case through other rules: prune never deletes `keep`, and it refuses a `keep` that another candidate names (`keep-named`). Only the comment's reason is incomplete.
- **Suggested wording.** "...refuses a `replaces` edge whose `created` is not above a listed target's, and prune refuses a `keep` that another candidate names (MC-14747)."
- **Effect.** Comment only. It needs no re-run of Gate 2 or of any test.

## Closure checks

### F1 (verification-gap: the 10-byte classification read)

Closure condition from gate2-b.md: a repository row kills R4, either through a `MemSink` row with an `.rtk` over the cap or through a read-length log. Both were built.

- **Read log.** `test_mem_sink.rs` adds `State.reads`, which records every `read_range` call (name, length). The record is made before the `NotFound` and cap checks. `read_lens(name)` filters it by name. It is test-only and changes no answers `MemSink` gives.
- **The new row:**
  - A 300-byte v2 slot gives `newer_present`, and `read_lens == [10]`. A 220-byte slot is read as `[220]`.
  - A valid-named `j...j.rtk` of `READ_RANGE_CAP + 1` bytes gives `damaged_present` with one slot still listed, and `read_lens == [10]`.
  - On that same folder, prune of `a` succeeds and deletes nothing, and a publish `b replaces a` succeeds, so there is no `io` failure.
- **Mutant results (executed):**
  - R4 is KILLED. The row fails at `tests_slots.rs:393` with `left: [300] right: [10]`.
  - R4c is KILLED. It reads the whole size only when `size > READ_RANGE_CAP`, so the 10-byte assertion for the 300-byte slot passes. The row then fails at `tests_slots.rs:400` with `called Result::unwrap() on an Err value: io`, which is the failure the previous review saw on the real `DesktopSink`.

### F2 (verification-gap: `tooMany -> slotsDamaged`)

- **The change.** `FakeFolder.slotsList` returns early when `this.files.size > 256`. It then answers `slots: []`, `newerPresent: false`, `damagedPresent: false`, `tooMany: true`.
- **Match with Rust.** This is what Rust sends. In `slots.rs`, `scan_slots` returns `SlotScan::default()` with only `too_many` set (the `slots.len() > MAX_SLOTS` branch), and `slots_list` copies the flags from that scan.
- **Mutant results (executed):**
  - T1 is KILLED. The failing row is "S2-WRONG and S2-SLOTCAP > more than 256 listed slots is slotsDamaged".
  - The control T1f (T1 plus `if (false)` in place of the early return, which is the old fake behaviour) SURVIVES with 47/47 passing. This confirms that the old fake hid T1 and that the remediation closes the gap.

### E1 to E4

| Item | Result |
|---|---|
| E1 | `lib.rs`: "Registered ahead of the first page caller (S7); desktop only, and only on the bound folder." This is accurate. The line has no `]`, so the handler-list scanners are unaffected: 49/49 pass. |
| E2 | The `sink.rs` `create_exclusive` doc gains "A sink whose creation can pick another name on a conflict deletes the file it renamed and answers `exists`." Applied. |
| E3 | Applied. It cites MC-14747 and the publish rule in place of the old absolute claim. A residual overstatement remains (E5). |
| E4 | `})})` is split into `    })` and `})`. There is now a blank line before `s2_slot_skew_...`. The wipe row is renamed `s2_wipe_a_refused_replace_keeps_the_old_keys_and_an_accepted_one_holds_the_new`, and the name matches its body (`probe` is unchanged after a refused replace and equals `fresh` after an accepted one). |

### Advisory items carried, not reopened

R2, T2, the `initFolder` FK catch, the `create_exclusive` `path_of` ordering and the S3 run-lock obligation stay non-blocking, as gate2-b.md said. None of them is touched by the remediation. The stage handoff should also record "commands registered, uncalled".

## Evidence

**Snapshot.**

- Worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 8a6d7c68a, plus the uncommitted S2b diff (16 paths).
- `git diff HEAD --binary` equals `%TEMP%\sync410\s2b-r1.diff` modulo CR (`equal_r1=True`) at the start, and equals my start snapshot at the end (`end_equal=True`).
- Platform: Windows 11. cargo ran with `--locked` against the tracked `Cargo.lock`. Node ran through the worktree's `node_modules`. `SYNC_VECTORS_WRITE` was unset in every run.

**Commands and results (all executed):**

1. **Delta check.** `tr -d '\r'` on both diffs, then `diff s2b.diff now.diff`, compared with the supplied `s2b-remed.diff`: `SAME_DELTA`.
2. **cargo.** `cargo test --lib --locked sync_folder` in a scratch copy of `src-tauri`, with `CARGO_TARGET_DIR=%TEMP%\g2b2-review\target`. The copy check showed every `sync_folder` file and `lib.rs` hash-equal to the worktree's (`copyDiffs=0 libEqual=True`). Result: `test result: ok. 129 passed; 0 failed; 1481 filtered out`, exit 0. This matches the implementer's claim of 129.
3. **Rust mutants.** Script `mut.ps1`, results in `mut-results.txt`, logs `cargo-R4.log` and `cargo-R4c.log`. R4 and R4c are both KILLED, each by the new row only (128 passed, 1 failed). The final exit code 101 is the last killed mutant's code passed through; the results file ends `done`.
4. **vitest.** `node node_modules/vitest/vitest.mjs run src/ts/drive/sync util/buildPipelineWorkflows.test.ts` in the worktree: 3 files, 54 tests passed, exit 0. Log: `vitest.log`.
5. **TS mutants.** Script `mut-ts.ps1` runs in the scratch copy `mts\`, with the `node_modules` junction removed afterwards. Results in `mut-ts-results.txt`:

   | Run | Result |
   |---|---|
   | BASELINE | 47/47 pass |
   | T1 | KILLED, 1 failed |
   | T1f (control) | SURVIVED, 47/47 pass |

6. **Handler scanners.** Because the `lib.rs` comment changed, I ran `tauriCapabilities.test.ts`, `nativeReplyCommands.test.ts`, `desktopRestart.test.ts` and `rtbRestoreLog.scan.test.ts`: 4 files, 49 tests passed. Log: `vitest-handlers.log`.
7. **pnpm check body.** `svelte-check --tsconfig ./tsconfig.json` with an 8 GB heap gave `COMPLETED 12228 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. The warnings are only in the WindowedSegment harnesses, the Hold fixtures and `tsconfig.json`, none in a changed file. This is the same result the previous round recorded. Log: `check.log`.
8. **Bytes.** I scanned the 8 files the remediation touched. None has a control byte other than CR, LF or tab, and CR equals LF in each one (all CRLF).

**Source reads:**

- `slots.rs`: `scan_slots` (`let want` and the too-many branch), `classify_slot` head, `SlotInfo::may_delete`, `slot_publish`, `slots_list`, `slots_prune` doc.
- `test_mem_sink.rs`: `State`, `read_range`, `read_lens`.
- `tests_slots.rs`: the helpers.
- `tests_keys.rs`: the renamed row.
- `sink.rs`: the `create_exclusive` doc.
- `lib.rs`: the handler block.
- `syncKeys.test.ts`: `FakeFolder.slotsList` and the 257-slot row.
- `syncKeys.ts`: the `unlock` classification.
- `syncVectors.test.ts`: the split close.

**Not re-run.** I did not re-run the implementer's remaining M-series mutants or the previous round's V5 `DesktopSink` scratch row. Production code is unchanged since then, so that evidence still holds.

## Open items

- E5 is a comment-wording fix. It needs no review round. The orchestrator can confirm the edit against the source.
- No maintainer questions. No new-risk holds.

## Artifacts (all outside the repository)

`C:\Users\yor42\AppData\Local\Temp\g2b2-review\`:

- diffs: `now.diff`, `end.diff`, `old.lf`, `now.lf`, `given.lf`, `mine-remed.diff`;
- scripts and results: `mut.ps1`, `mut-run.log`, `mut-results.txt`, `cargo-BASELINE.log`, `cargo-R4.log`, `cargo-R4c.log`, `mut-ts.ps1`, `mut-ts-run.log`, `mut-ts-results.txt`;
- logs: `vitest.log`, `vitest-handlers.log`, `check.log`;
- scratch trees: `mut\` (copy of `src-tauri`; the `src` junction is removed), `mts\` (TS copy; the `node_modules` junction is removed), `target\` (cargo output).

This file is `C:\Users\yor42\AppData\Local\Temp\sync410\gate2-b2.md`.
