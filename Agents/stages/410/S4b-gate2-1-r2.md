[EDITORIAL]

# Gate 2 r2 (closure), commit S4b-1 (native pull commands N16-N21, N22 reader), #2584 / #410 S4b

Reviewer: opus-reviewer (fresh instance, same round count). Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, HEAD 4a9f7bed8 plus the uncommitted diff (16 modified paths; Agents/mc/sync4b.md ignored as a records file). Host: Windows 11, cargo `--locked`, node vitest 4.1.12. Inputs: round 1 report gate2-1-r1.md and its artifacts under %TEMP%\sync4b\g2scratch; coder hand-back fix1.md (read as a lead, not evidence).

## Summary

F1 (verification-gap) is closed. Two new same-lease rows exercise the session's cached record after N21 without re-opening, and both kill mutant R13. I ran R13 myself in my own scratch mirror, then restored the file; its hash matches the worktree. The remediation changed no production line. Against round 1's saved path diffs, pull.rs differs only in the `//!` module doc and syncNativeFake.ts only in the `pullEdit` JSDoc. Every other code path diff is byte-identical to round 1's, and syncVectors.json was last modified before round 1 ran. F4's three comment fixes are in and accurate. Line endings are kept: CRLF throughout the working files, i/lf in the index. All requested runs pass with only the known Windows-host failure.

One EDITORIAL finding: the docs of the two new rows carry the label "MB R13". That names round 1's reviewer mutant (review history), not a plan label or the invariant. No SUBSTANTIVE finding.

## Findings

### E1 EDITORIAL: "MB R13" in the two new row doc comments

`src-tauri/src/sync_folder/tests_pull.rs:1682` and `:1693` open with `/// S4b-ADVANCE, MB R13:`. "R13" is the round 1 reviewer's mutant ID. It appears nowhere in the plan or elsewhere in the code (the plan's mutant budget labels look like MB7d), so it records review history rather than a plan reference. The rest of each doc states the invariant correctly. Fix: drop "MB R13" and keep "S4b-ADVANCE:". No behaviour change.

## Closure checks

### (1) F1 closed: CONFIRMED (executed)

- `s4b_advance_the_next_command_of_the_same_lease_sees_the_advanced_record` (tests_pull.rs:1684-1691): one `viewed` lease over DS16. N21 answers Ok. Then, in the same lease, a second `run_pull_advance` must answer `Err(Order)` and `run_begin` must be ok. No re-open happens between the commands, so both read the session's cached `BaseState` (session.rs `load_base` is `get_or_insert_with`, read once per session).
- `s4b_advance_then_a_dirty_edit_and_close_keep_the_advanced_record` (tests_pull.rs:1695-1708): N21, then `edit_base` (marks `base_dirty`, session.rs `edit_base`), then drop the lease and call `sessions.close(token)` (session.rs `close_with` -> `flush_base` writes the cached record). The on-disk record must then have `pending` null, `base.tableGen` 2 and table generation 2 present. Under R13 the close writes the pre-advance cached record back, which is exactly the failure round 1 F1 named.
- Mutant R13: my run used the same regex as round 1's rmut.cjs, deleting `*parts.base = Some(BaseState::Ok(next)); *parts.dirty = false;` before `snap` in `run_pull_advance`. Anchor hits: 1. Applied in `g2r2scratch\mirror` only.
  - `cargo test --lib --locked s4b_`: 29 passed, 2 failed, both of them the new rows ("no pending is left in the session" at tests_pull.rs:1689; "the advanced record, not the pre-advance one" at :1705). KILLED.
  - `cargo test --lib --locked sync_folder`: 408 passed, 3 failed (the two new rows plus the known `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`). KILLED.
  - Mirror pull.rs hash: 62109b7b...610a before, faf05d8e... mutated, 62109b7b...610a restored, equal to the worktree file.
- Both rows pass on the unmutated worktree code (see (4)).
- Round 1's comment complaint: the two re-open rows now say what they check:
  - tests_pull.rs:1414: "A new session reads the record from disk: the three members are durable, not only cached."
  - tests_pull.rs:1676-1677: "A new session reads the record from disk: no pending is left there. The session's own copy is pinned by the same-lease rows below."
  - Both are true of the code that follows: `viewed` revokes the session and opens a new one.

### (2) No production code change: CONFIRMED (executed)

Method: I regenerated `git diff -- <paths>` now and compared it byte-for-byte with round 1's saved path diffs in g2scratch (d-*.diff, written 06:04-06:05, before the remediation).
- SAME:
  - lib.rs + base.rs (d-base)
  - baseRecord.ts + syncNative.ts + syncSession.ts (d-ts)
  - baseRecord.test.ts + syncNativePull.test.ts + syncSession.test.ts (d-tsts)
  - tests_base.rs, tests_vectors.rs, syncVectors.test.ts
- syncVectors.json: round 1 saved no diff for it. The working file's mtime is 2026-12-23 23:07, before round 1, so it is unchanged since round 1, which decoded and checked its S4b content.
- pull.rs: the only delta from round 1's diff is the module doc (`//!`) sentence. It now reads: "each is at most one durable record write after the same stale-record stop (`pull_landed` on a pull already landed writes nothing), and `pull_advance` makes the table file durable first." Hunk offsets shift by one line; nothing else changed.
- syncNativeFake.ts: the only delta is the `pullEdit` JSDoc, N17-N21 -> N16-N21.
- tests_pull.rs: test-only changes. The `ds()` doc (DS1 to DS21), the two comment rewrites above and the two new rows.
- Enumeration: 9 round 1 diff groups compared, 9 listed, COMPLETE (plus syncVectors.json by mtime).

### (3) F4 comments: CONFIRMED

- The `ds()` doc now reads "DS1 to DS21 of the plan" (it dispatches 14..=21 to `ds_commit`).
- The pull.rs module doc is accurate: N18 on an already landed pull writes nothing, matching its own doc.
- The `pullEdit` JSDoc names N16-N21. N16 (`pullCommitting`, fake line 758) does use `pullEdit`, as do N17-N21 (776, 790, 807, 818, 836).
- No repository line numbers or history wording in the changed comments, except E1.
- Line endings: CRLF on every line of tests_pull.rs (1832/1832), pull.rs (918/918) and syncNativeFake.ts (1471/1471). `git ls-files --eol` shows i/lf w/crlf for all three, matching the other changed files in round 1.

### (4) Runs: executed, all by me

1. `cargo test --lib --locked s4b_` in worktree src-tauri, CARGO_TARGET_DIR=%TEMP%\sync4b\g2r2scratch\target, SYNC_VECTORS_WRITE unset: `ok. 31 passed; 0 failed` (29 from round 1 + 2 new; both new rows listed ok). Log cargo-s4b.log.
2. `cargo test --lib --locked sync_folder`, same target: `FAILED. 410 passed; 1 failed; 1 ignored`. The single failure is the known Windows-host `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`. Log cargo-sync_folder.log.
3. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync` from the worktree root: `Test Files 23 passed (23); Tests 683 passed (683)`. Same count as round 1; the TS change is a comment. Log vitest-sync.log.
4. Not re-run: `pnpm check`. Round 1's run passed with 0 errors, and the only TS change since then is one JSDoc comment line in syncNativeFake.ts (reasoning, not execution).

## Rebuttals from the previous round

None offered. Round 1 F2/F3 (record readings: N19 any valid side id; body validation before the stale stop) and advisories A1-A5 carry over unchanged for the PR body and stage handoff. The remediation was not asked to touch them and did not.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- B1. The close-arm row does not assert that the close actually wrote (e.g. that `record["runSeq"]` incremented). It kills R13 as is, but an extra assertion would also pin that the dirty flag set by the later edit is honoured. Cost: one line.
- B2. tests_pull.rs:1414 "the three members are durable" slightly overstates what the following `Order` check proves, which is the durable commit flag. The `record_json` comparison above it already proves the members are durable. Wording only.

## Evidence snapshot and artifacts

Snapshot: HEAD 4a9f7bed8 + working diff. Hashes after all runs: pull.rs 62109b7b...610a, tests_pull.rs baccc91c...9770, syncNativeFake.ts c72c83fd...ae0. `git status --short` after the runs shows the same 16 modified paths as at start. No repository file, index or snapshot written.

Artifacts (C:\Users\yor42\AppData\Local\Temp\sync4b\g2r2scratch\):
- now-*.diff: current path diffs
- cargo-s4b.log, cargo-sync_folder.log, vitest-sync.log
- r13.cjs, r13-results.txt, r13-s4b_.log, r13-sync_folder.log
- mirror\: copy of src-tauri with junctions to the worktree's src and src-tauri\gen
- target\: cargo build dir
