[EDITORIAL]

# S4a-1 Gate 2, round 3 (opus-reviewer): remediation of G2-2 on the #410 S4a native layer (#2583)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f20 (origin/main), nothing committed. The change is the uncommitted S4a-1 diff:
  - 23 tracked files (`git diff --shortstat`: +4,598 / -103);
  - 5 untracked files (pull.rs, stage.rs, tests_pull.rs, tests_stage.rs, syncNativePull.test.ts; 2,927 lines).
  - Agents/** is excluded.
  - A sha256 manifest of the 79 files under src-tauri/src/sync_folder, src/ts/drive/sync, src-tauri/src/lib.rs and src-tauri/capabilities was taken before my first run and re-checked after my last: `sha256sum -c` OK. The shortstat is unchanged.
- Remediation scope: since my round-2 snapshot (kept as g2r2/pristine-sync_folder and the g2r2 mirror's TS tree), exactly 10 files changed: base.rs, pull.rs, tests_base.rs, tests_pull.rs, tests_vectors.rs, syncNative.ts, syncNativeFake.ts, syncNativePull.test.ts, syncVectors.test.ts and syncVectors.json. They were last written 11:21-11:23, after G2-2 (11:20). The plan is unchanged since r10 (10:43).
- Prior findings: G2-2 N1, N2 and N3 are CLOSED against their closure conditions, by source and by execution. Round-1 S1-S3 stay closed. Of the G2-2 editorials, E-a and E-c are mostly done; E-b and parts of E-d carry.
- Verdict [EDITORIAL]: no SUBSTANTIVE finding. Four EDITORIAL findings remain:
  - leftover `cannot` names;
  - the roots table;
  - the staging gap edge;
  - workflow records.
- Round count: S4a-1 Gate 2 had substantive [REJECT]s in rounds 1 and 2. An [EDITORIAL] round neither counts toward the three-round escalation nor breaks the streak.
- Required runs, executed on this snapshot:
  - `cargo test --lib --locked sync_folder`: 366 passed, 1 ignored.
  - vitest over src/ts/drive/sync: 19 files, 395 passed.
  - `pnpm check`: 0 errors, 9 warnings, all in files the diff does not touch.
  - Mutants on a scratch mirror: 15 mutants, all killed, including the G2-2 survivors MA31d, MA20e and M4 and a re-check of the round-2 kills M1 and M2.
- Size: 7,525 added lines.
  - Production: 2,170 (-67).
  - Hand-written tests and the fake: 4,651 (-36).
  - syncVectors.json: 704.
  - The two `s4a` sections print 704 lines (rust.s4a 599, ts.s4a 105), under MC-15348's target of about 1,000.

## Findings

### E-1. EDITORIAL: the old probe answer name `cannot` is left in docs and test names (G2-2 E-a residue)

- E-a is otherwise done:
  - `ProbeAnswer` is `'cannot-hold'` (syncNative.ts:250, :605);
  - the fake's names are `cannotHold` and `unholdable` (syncNativeFake.ts:129, :193-201);
  - pull.rs's module doc names the fourth answer (pull.rs:12-13).
- Still named `cannot`:
  - pull.rs:434, the `probe_asset_keys` doc ("is `cannot`");
  - tests_pull.rs:864, the row doc, and :868, the test name `..._is_answered_cannot_...`;
  - syncNativePull.test.ts:314, the comment ("3 cannot"); :326, the test title ("absent, file, folder, cannot"); and :471, the test title ("folder, file, cannot for a key ...").
- The values these rows assert are correct (`'cannot-hold'`). Only the names are stale.
- S4a-impl-fix2.md marks E-a "met".
- Closure: rename the six places to `cannot-hold`, or accept them as they are.

### E-2. EDITORIAL: the decision cases still repeat roots inline instead of a `roots` table (G2-2 E-b, carried)

- Plan Layout (PLAN-S4a.md:409-412) gives `rust.s4a.decisions` "a `roots` table (each distinct root once, keyed by snapId)". MC-15348 says "shared fixtures, no repeated record bytes".
- The committed cases still carry each root inline as `snapId:state:plainHex` (decoded with Python):
  - the 454-character `aaaa…` root appears in 10 of the 13 cases;
  - the 460-character `tttt…` root appears in 9.
- The records table holds 14 distinct records with no duplicates. MC-15348's line target is met (704).
- S4a-impl-fix2.md leaves this to the orchestrator.
- Closure, either of:
  - the producer emits a roots table that the consumer resolves (with the unreferenced check extended to roots);
  - the orchestrator amends Layout to say roots stay inline.

### E-3. EDITORIAL: the staging arm's exact 1 MiB gap edge is left to the shared planner rows (G2-2 E-c residue)

- The `PULL_LIST_CAP` at-cap arms for `omitted` and `sides` are now asserted (tests_base.rs:646-654), so that half of E-c is done.
- S4-RANGE's staging arm (PLAN-S4a.md:829) still asks for "a gap of exactly 1 MiB merges and 1 MiB + 1 does not". `s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge` still uses gaps of about 1 MiB - 728 and 1 MiB + 4,288.
- `stage_all` has no gap logic of its own. It calls `plan_ranges` (pull.rs:233), whose exact edge the S3-era `s4_range_*` rows pin (mutants-1b: "gap edge `<`" killed). So no staging-only mutant escapes. The gap is between the row text and the test.
- Closure: the plan row names the shared planner rows as the edge pin, or the staging row uses the exact gaps.

### E-4. EDITORIAL: workflow records (G2-2 E-d residue)

- Mutant practice: S4a-impl-fix2.md says this round's mutants ran on a scratch mirror. The worktree's file times agree: no source file was written after 11:23, while the report is from 11:27. That part of E-d is met.
- Hand-back:
  - The fix2 "Checklist" is a single met / not-met line, not MC-329's table.
  - It marks E-a "met" while E-1 remains.
  - Its other entries match the diff (checked below).
- Survivors without a written equivalence argument (the plan's Mutants footer, PLAN-S4a.md:1003-1005):
  - the mutants-1b survivors 2, 3, 7, 8 and 9 (MA19-j, ENAMETOOLONG-d, MA21-g, MA21-i, MA82-c, and the consumer emptiness variants) are still neither killed nor argued;
  - G2-2 placed them under non-blocking improvements (its A1-A5), and no new evidence changes that.
  - Closure: a line each in the next mutant report (row or argument).

## Prior-round findings: closure check

| finding | status | evidence |
|---|---|---|
| G2-2 N1 (per-kind ref bounds) | CLOSED, condition (i) | **Code:** base.rs:61-67 has `ASSET_REF_CAP = 4096` and `REF_CAP = 1024`. `ref_valid(kind, text)` (base.rs:250-253) applies `ASSET_REF_CAP` to `RefKind::Asset` only. `side_id_valid` (:255-257) applies `REF_CAP` to `pre.sides` ids. Both feed `Pending::valid` (:297, :299, :303), which `begin_pull` (:447) and the reader (`valid_for`, :360-362) share, and `add_replacing` (:473). **Rows:** inlay at 1,024 accepted, read back and refused at 1,025 through `run_pull_add_replacing` (`io`, bytes equal); a side id, an inlay `omitted` ref and a side `omitted` ref at 1,025 refused `bad-request` through `run_pull_begin`, and at 1,024 accepted (tests_pull.rs:454-498). On the reader side: inlay and side `replacing` refs, the inlay `omitted` ref and a side id over the cap, and an empty side id, each make the record `damaged`; the at-cap members round-trip (tests_base.rs:602-633). The asset 4,096/4,097 arms are kept (tests_pull.rs:419-452). **Vectors:** `limits` carries `assetRefCap` 4096 and `refCap` 1024. TS asserts `KEY_CAP <= assetRefCap` and `refCap < assetRefCap` (syncVectors.test.ts:613-615). **Mutants:** R1 (MA31d: one cap for every kind and side id, the round-2 behaviour) killed by both rows. R1b (side id cap only) and R1c (inlay bound 1,023) killed. R5 (asset bound 1,024) killed by 4 rows. |
| G2-2 N2 (staging range-failure fallback untested) | CLOSED | **Row:** `s4a_range_stage_objects_a_range_that_fails_falls_back_per_oid_and_marks_only_the_failing_location` (tests_pull.rs:1051-1088). *PastEof arm:* a MemSink pack of three adjacent members is cut 10 bytes into the third after the view. Statuses are `[ok, ok, damaged]`, with more than one read after the failed range. The intact members are not in `bad`; the cut one is. *NotFound arm:* pack a is removed while pack b holds both members. Both stage, a read of the removed pack is recorded, and `bad` stays empty. `stage_all` must not fail at request level. MemSink records a read before it answers `NotFound` (test_mem_sink.rs:244-248), so that assertion shows the removed pack was tried. **Mutants:** R2 (the round-2 M3: members left `missing`, no per-oid loop) fails with `[1, 1, 1]`. R2b (arm removed, so `io`) fails at the `expect`: "not a request-level failure: io". R2c (a range failure also marks its members bad) fails at "an intact member is not marked". |
| G2-2 N3 (S4a-VEC r10 arms missing) | CLOSED | **probeAnswers:** `rust.s4a.limits.probeAnswers` = `{absent 0, file 1, folder 2, cannot-hold 3}` (tests_vectors.rs:895-902, the JSON). The TS row checks that the keys are exactly the four names, that `decodeProbe` maps each byte to its name, and that byte 4 throws (syncVectors.test.ts:618-625). **locate:** `replies.locate` carries `chunkSize` 64 (`LOCATE_CHUNK`, tests_vectors.rs:701-703, :716, :730). The TS consumer sets the fake's `stageChunk` to it and plants each ok entry's oid, kind and plaintext length. The fake's `len` must equal Rust's (syncVectors.test.ts:972-982). The Rust case covers plaintext 150 (3 chunks, len 214) and 10 (1 chunk, len 42). **Unreferenced ids:** a TS row collects every `record` the cases reference, as a state or a delta. It fails unless they are exactly 0..count-1 (syncVectors.test.ts:824-839). **Mutants:** R3 (`PROBE_CANNOT = 4`, the round-2 M4) is killed by the s4a and s2 Rust producer rows. T1 (TS decodes 3 as `internal`) is killed by the wrapper row and the new probeAnswers row. T2 (one tag whatever the chunk count) fails with `[182, 42]` against `[214, 42]`. T2b (fixed 64 KiB chunk) is killed by the locate parity row. T3 (an extra, unreferenced record appended to the scratch JSON) is killed by the new row alone. |
| G2-2 E-a (names) | MOSTLY DONE | residue E-1 |
| G2-2 E-b (roots table) | CARRIED | E-2 |
| G2-2 E-c (boundary arms) | MOSTLY DONE | at-cap list arms added; residue E-3 |
| G2-2 E-d (records) | PARTLY DONE | E-4 |
| G2-1 S1 (`COMMANDS`, `pnpm check`) | STILL CLOSED | syncSession.ts has not changed since round 2. It lists the nine commands (syncSession.ts:38-39). `pnpm check` is at 0 errors (executed). |
| G2-1 S2 (asset ref against `KEY_CAP`) | STILL CLOSED | R5 killed; see N1 |
| G2-1 S3 (staging through the planner) | STILL CLOSED | pull.rs changed only in docs since round 2 (delta-rust.diff). R4 (the round-2 M2: every range to the per-oid loop) is killed by `s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge`. |
| G2-1 E1-E4 | STILL CLOSED | as G2-2 recorded; the E3 fake length is now also pinned to Rust (N3) |
| G2-1 E5 | carried into E-4 | |

## Rebuttals from the previous round

None. S4a-impl-fix2.md rebuts no finding. Its "E-b NOT done ... left to orchestrator" is a deferral, not a rebuttal.

## Maintainer questions

None.

- Size: MC-15348 ruled that S4a-1 continues once the vectors are compacted below about 1,000 lines. They are at 704.
- Hand-written lines are 6,821. At the ruling they were 6,307, and at G2-2 6,653. The growth since the ruling is the Gate 2 rows and their remediation code. That is the session's Gate 2 re-check under Risks "Size", not an open choice.

## Hand-back checklist against the diff (MC-329)

| fix2 entry | diff |
|---|---|
| N1 met | matches (rows and constants above) |
| N2 met | matches |
| N3 met (assetRefCap per N1 closure i) | matches |
| E-a met | partly: E-1 |
| E-b not met | matches: no roots table, no amendment |
| E-c met | partly: the at-cap list arms are added; the gap-edge exactness is left, as the entry says |
| E-d partly | matches |
| Verification 366 / 395 / 0 errors | reproduced exactly |
| Mutants MA31d, side-id cap, MA20e, arm removed, M4 red | reproduced (R1, R1b, R2, R2b, R3) |
| session.rs CRLF kept | session.rs has not changed since round 2. 711 CR for 710 lines, the same pattern as HEAD (689 / 688). Every other file has 0 CR, at HEAD and now. |

## Non-blocking improvements (advisory)

- G2-2 A1-A6 are still open and unchanged:
  - multibyte 4,096/4,097-byte key cases (MA82-c);
  - a pure `answer_of(io::ErrorKind)` seam (ENAMETOOLONG-d);
  - revocation before a second staging range (MA19-j);
  - TS decoder edges `[1, 0xff]` and u64 above 2^53 (MA21-g, MA21-i);
  - per-family consumed counts in both vector consumers;
  - G2-1 A1-A4.
- A7 (new): the new row checks `refCap < assetRefCap`, but nothing ties `refCap` to the inlay key bound the plan cites (`MAX_ENCODED_ID_LENGTH` 91, inlayKeys.ts). A TS assertion `MAX_ENCODED_ID_LENGTH <= refCap` in S4a-VEC would make a later shrink of `REF_CAP` below an inlay id fail in TS. It costs one line.

## Contracts checked for the remediation (MC-3767), with their failure scenarios

- **Persisted record bound.**
  - Failure scenario: a key rule 1 admits cannot be recorded, or the reader admits refs the frozen format excludes.
  - Both halves now hold. Asset refs are bounded at 4,096 bytes, equal to `KEY_CAP` (asserted in a test). Inlay and side refs and `pre.sides` ids are bounded at 1,024.
  - The writer (`begin_pull`, `add_replacing`) and the reader (`valid_for`) share `Pending::valid`, so a record the writer accepts always reads back, and a refused entry writes nothing (byte-equal assertions).
  - `add_replacing` still checks the identical/conflict lookup before the shape refusal (base.rs:470-475).
  - `text.len()` is the UTF-8 byte length, as "Persisted format" states.
  - Executed: R1, R1b, R1c and R5 are killed.
- **Probe security boundary.**
  - Failure scenario: a page key reaches a path outside `assets/`, or the reply carries a path.
  - The code is unchanged since round 2; only the module doc changed.
    - `parse_probe_keys` applies the body cap, `KEY_CAP` and the count bound before decoding.
    - Every key passes `asset_path` before any `symlink_metadata` (pull.rs:400-440).
    - The reply is one byte per key.
  - The refusal rows pass in my cargo run.
  - The wire byte 3 is now pinned on both sides (R3 and T1 killed).
- **Range reads of untrusted folder data.**
  - Failure scenario: a truncated or removed pack makes intact objects stop the pull `missing` or `io`, or marks good locations bad.
  - The fallback arm is unchanged (pull.rs:242-249), and the new row pins its three failure modes (R2, R2b and R2c killed).
  - Members are authenticated chunk by chunk and hashed to the oid before publish (stage.rs, unchanged since round 2).
  - The per-oid loop adds a location to `bad` only on `Damaged` (pull.rs:279-283), as the read path does (view.rs `read_objects_within`).
- **Vector parity.**
  - Failure scenario: a one-sided change passes both suites.
  - Now pinned:
    - the probe bytes (R3, T1);
    - the fake's envelope length against Rust's at the writer's chunk size, over a multi-chunk and a one-chunk object (T2, T2b);
    - the record table's referential closure (T3);
    - both ref bounds.
  - The case names are still asserted as DS1-DS13 (syncVectors.test.ts:791).
  - Open: E-2 (roots inline) and advisory A5 (an emptied consumer family still passes).
- **Comments, types and line endings.**
  - The delta's comments state invariants and cite no history and no repository line numbers.
  - The delta adds no `any` or lazy `unknown`.
  - Line endings are unchanged (CR counts above).

## Evidence

All runs were on this Linux host (rustc 1.99.1, node from the worktree's node_modules), on the snapshot above. Logs are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r3/.

1. `cd src-tauri && cargo test --lib --locked sync_folder` (worktree):
   - `test result: ok. 366 passed; 0 failed; 1 ignored` (D-PROBECOST); exit 0.
   - 4 warnings, in saf_tree/key.rs, streamed_fetch.rs (2) and login_launch.rs; none in sync_folder.
   - The new rows `s4a_pending_an_inlay_ref_and_a_side_id_keep_the_smaller_bound` and `s4a_range_stage_objects_a_range_that_fails_falls_back_per_oid...` ran and passed, as did the Linux cannot-hold row.
   - Log: cargo-sync.txt.
2. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync` (worktree): 19 files, 395 tests passed; exit 0. Log: vitest-sync.txt.
3. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` (worktree):
   - `COMPLETED 12378 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; exit 0.
   - The warnings are in 5 Svelte test harnesses and fixtures and in 3 tsconfig "would overwrite input file" notes, none in the diff.
   - Log: check.txt.
4. Mutants, on the scratch mirror g2r3/mirror:
   - Mirror: a copy of the g2r2 mirror with src-tauri/src and src rsynced from the worktree. It was checked `diff -rq`-equal to the worktree before the runs and after each run's restore (script output: "mirror restored equal to worktree: True").
   - Rust runs used `CARGO_TARGET_DIR=<worktree>/src-tauri/target cargo test --lib --locked sync_folder`; TS runs used vitest in the mirror.
   - Each mutant is an exact-string edit, with a count of 1 asserted. The scripts are tools/mut.py; the results are in mutants.out, mutants2.out and logs/*.txt.

   | id | edit | result |
   |---|---|---|
   | baseline (Rust, TS) | none | 366 passed / 1 ignored; 19 files, 395 passed |
   | R1 (MA31d) | `ref_valid` cap = `ASSET_REF_CAP` for every kind; `side_id_valid` at `ASSET_REF_CAP` | KILLED. tests_base member-rule row ("inlay replacing ref over the cap": `Ok(..)` != `Damaged`); tests_pull smaller-bound row (`Ok(())` != `Err(io)`) |
   | R1b | side id cap only raised to 4,096 | KILLED. The same two rows ("side id over the cap"; "a side id over the bound": `Ok(packs 0)` != `Err(bad-request)`) |
   | R1c | inlay/side bound 1,023 | KILLED. The same two rows (at-cap acceptance) |
   | R2 (MA20e; round-2 M3) | failed range: members left `missing`, no per-oid loop | KILLED. The fallback row: `[1, 1, 1]` != `[0, 0, 2]` |
   | R2b | the `NotFound \| PastEof` arm removed (request `io`) | KILLED. The fallback row: "not a request-level failure: io" |
   | R2c | a failed range also marks its members bad | KILLED. The fallback row: "an intact member is not marked" |
   | R3 (round-2 M4) | `PROBE_CANNOT = 4` | KILLED. s4a and s2 Rust producer regeneration rows |
   | R4 (MA19h; round-2 M2) | every staging range sent to the per-oid loop | KILLED. `s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge` |
   | R5 (MA31b) | `ASSET_REF_CAP = 1024` | KILLED. 4 rows (the asset-ref row, the smaller-bound row and both producer rows) |
   | T1 | TS `PROBE_ANSWERS` without `'cannot-hold'` (byte 3 is `internal`) | KILLED. Wrapper row and the new probeAnswers row |
   | T2 | fake `envelopeLen` = 16 + plain + 16 | KILLED. Locate parity: `[182, 42]` != `[214, 42]` |
   | T2b | fake `envelopeLen` with a fixed 65,536 chunk | KILLED. Locate parity row |
   | T3 | scratch JSON: a 15th record (a copy of record 0) appended, referenced by no case | KILLED. Only the new "every record ... is referenced" row |

   - In every Rust run, `tests_record::s1_mutex_...` printing "panicked" is that test's expected panic. It is not among the failures.
5. The committed syncVectors.json, decoded with Python:
   - `rust.s4a` keys: decisions, folderCases, limits, replies.
   - `limits` = `{assetRefCap 4096, keyCap 4096, maxRequestOids 65536, probeAnswers {absent 0, cannot-hold 3, file 1, folder 2}, probeBodyCap 4194304, refCap 1024}`.
   - decisions: 14 distinct records, none duplicated, and 13 cases.
   - The locate case has `chunkSize` 64 and two ok entries: plainLen 150 with len 214, and plainLen 10 with len 42.
   - Printed section lengths: rust.s4a lines 449-1047 (599) and ts.s4a lines 1594-1698 (105), 704 in total.
   - The JSON delta since round 2 is exactly `assetRefCap`, `probeAnswers`, `refCap` 4096 -> 1024 and `chunkSize` (delta-json.diff).
6. Size:
   - `git diff --numstat`, split by path. Tests are tests_*.rs, /tests/ and test_mem_sink.rs; the JSON is counted on its own.
     - Tracked files: production +1,257 / -67, tests +2,637 / -36, JSON +704.
   - `wc -l` of the new files:
     - production: pull.rs 589, stage.rs 324 (913);
     - tests: tests_pull.rs 1,113, tests_stage.rs 422, syncNativePull.test.ts 479 (2,014).
   - Totals: production 2,170, tests 4,651, JSON 704; 7,525 in all, 6,821 without the JSON.
7. Reproducer status:
   - The new N1 rows fail on the round-2 behaviour: R1 reproduces round 2's single 4,096-byte bound for every kind and side id.
   - The new N2 row fails on the round-2 M3 and on the arm removed (R2, R2b).
   - The new N3 TS rows fail on the drifts they name (T1-T3), and R3 shows the Rust half.
   - All are guards on a new, never-shipped seam. Each is demonstrated red against the defect it targets, by mutant execution on a scratch mirror, not by checking out a pre-change tree.
8. Line endings: CR counts at HEAD and now for every tracked file, and the CR count of every new file (all 0 except session.rs, which matches its HEAD pattern).

## Artifacts (all outside the repository)

- /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r3/ holds:
  - tree-before.sha256 (the 79 reviewed files; re-checked OK);
  - cargo-sync.txt, vitest-sync.txt, check.txt;
  - delta-rust.diff, delta-ts.diff, delta-json.diff (round-2 snapshot against now);
  - tools/mut.py, mutants.out, mutants2.out;
  - logs/ (baseline_rust, R1, R1b, R1c, R2, R2b, R2c, R3, R4, R5, baseline_ts, T1, T2, T2b, T3);
  - mirror/ (the scratch copy; node_modules symlinked to the worktree's).
- Build cache: the mirror crate was built with `CARGO_TARGET_DIR` set to the worktree's gitignored `src-tauri/target`, which the required `cargo test` also writes.
- No tracked file, index or snapshot was written. The only repository file written is this report. The Write tool's hook failed, so it was written with a Bash heredoc, as the brief allows.
