[REJECT]

# Gate 2 r1, commit S4b-1 (native pull commands N16-N21, N22 reader), #2584 / #410 S4b

Reviewer: opus-reviewer (fresh, independent). Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, HEAD 4a9f7bed8, uncommitted diff (16 paths incl. the session's own Agents/mc/sync4b.md; 15 code/test paths). Host: Windows 11, cargo with `--locked`, node vitest 4.1.12.

## Summary

The implementation is correct against PLAN-S4b r3a for every N16-N21 branch I traced and every N22 reader arm; the durable order of N21 (adoption check, then table durable, then one record write, then old table and stage) holds and is pinned; damaged and newer records stop every command with nothing written; S4a-written records read; `rust.s4a` is byte-identical (DS19 S4b-1 rule holds); the TS fake is bound to Rust by the shared `rust.s4b` vectors and every fake mutant I tried that diverges in a reachable state was killed by them.

One SUBSTANTIVE finding (verification-gap, small, fix-in-this-PR): the new session-copy update in `run_pull_advance` (N21) is not pinned by any row, and the two test comments that claim to check "the session's own copy" re-open a fresh session that reads the record from disk. A reviewer mutant that drops the update survives the whole `sync_folder` suite; one same-lease assertion kills it (executed). Without the pin, a regression leaves the session holding the pre-advance landed record, which the next command in the same session acts on and a dirty session close writes back over the advanced record (whose old table generation N21 already deleted).

Size: MC-15737 accepts S4b-1's size; not judged.

## Findings

### F1 SUBSTANTIVE, verification-gap, fix-in-this-PR, plan-level: no

- Governing contract: N21 durable commit order and record/session coherence (PLAN-S4b "Native seam contract" N21 row; changed contract (2) of the brief). `run_pull_advance` writes the record itself through `commit_pull_advance` instead of `write_record`, so it carries its own copy of the session update: `src-tauri/src/sync_folder/pull.rs:279-280` (`*parts.base = Some(BaseState::Ok(next)); *parts.dirty = false;`).
- Claimed evidence that does not test it: `src-tauri/src/sync_folder/tests_pull.rs` (working file), test `s4b_advance_adopts_the_pending_as_the_base_and_cleans_up_after_its_one_record_write`, comment "The session's own copy: the next command sees no pending" (tests_pull.rs:1676) followed by `let mut lease = viewed(&rig);`. `viewed` (tests_pull.rs:76-82) calls `revoke_on_reload()` and opens a new session, whose `load_base` (session.rs:310-313) reads the record from disk. The same pattern and wording appear in `s4b_committing_writes_the_flag_and_the_three_members_in_one_record_write` ("The session's own copy is the one the next command sees", tests_pull.rs:1414); that path is the shared S4a `write_record`, which by reasoning is pinned by S4a's same-lease `pull_add_replacing` rows (a stale copy would turn the `different` entry's `internal` into ok), so there only the comment is wrong.
- Reachable state / predicted failure if the line regresses: after N21 in one session the cached record still holds the landed pull pending. The next command in that session (S4b-2's join pull then push, F9; a retried N21) acts on the stale pending (a second N21 would write table generation 3 and a second record write; push begin would answer `pull-pending`), and any `edit_base` followed by session close (session.rs:315-326, close writes the dirty copy) writes the pre-advance record back over the advanced one, naming table generation 1, which `commit_pull_advance` already removed (base.rs, `commit_pull_advance`, `ops.remove(&self.table_path(old))`). Result: base advance lost and base table missing.
- Expected: a mutant that removes the session update is killed. Observed (executed): mutant R13 (delete `*parts.base = Some(BaseState::Ok(next)); *parts.dirty = false;` in `run_pull_advance`) in the scratch mirror: `cargo test --lib --locked sync_folder` -> 408 passed, 1 failed (only the known Windows-host `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`), i.e. SURVIVED. The TS vectors cannot see it (each command runs on a fresh world; the fake has no session cache).
- Closure condition (testable): a Rust row that, in the same lease as a successful N21 (no `viewed` re-open), shows the next command seeing the advanced record (for example a second `run_pull_advance` answering `order`, or `run_begin` answering ok); optionally a close arm (N21, then a dirty `edit_base`, then session close, record on disk still the advanced one). R13 killed. Correct the two comments to say what they check, or make them same-lease. Executed proof that this is sufficient: I appended to the mirror's tests_pull.rs only
  `let rig = ds(16); let mut lease = viewed(&rig); assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Ok(())); assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Err(SessionCode::Order));`
  It passes on the unmutated code (1 passed) and kills R13 (408 passed, 2 failed: the known one plus this row). Mirror file restored, hash equal to the worktree file.
- Affected scope: Rust rows of S4b-ADVANCE only; no production change needed.

### F2 EDITORIAL: N19 accepts any side id of 1..1,024 bytes

PLAN N19 says "synced-side id"; Rust has no synced-id list and checks only `side_id_valid` (base.rs `start_side`, pull.rs `run_pull_side_started`), as `pre.sides` already does. Recorded as impl-1a deviation 1. The page is the only caller and S4b-2 sends ids from `SYNCED_SIDE_IDS`. Carry the reading into the stage handoff/PR body; no code change.

### F3 EDITORIAL: body validation precedes the stale stop

Plan: "Every new command runs `stop_stale` first". N16, N19, N20 (parse) and N21 (table bound) answer `bad-request` before the stale stop (impl-1a deviation 5), as S4a's `pull_add_replacing` does; nothing is written either way and the fake mirrors the order (DS20/DS21 vectors and the fake row "bad-request before base-damaged" agree). Wording only; record the reading.

### F4 EDITORIAL: comment wording

- tests_pull.rs `ds()` doc still says "DS1 to DS13 of the plan" though it now dispatches 14..=21 to `ds_commit`.
- pull.rs module doc says each new command "is one durable record write"; N18 on an already landed pull writes nothing (its own doc says so).
- syncNativeFake.ts `pullEdit` doc names N17-N21 but N16 uses it too.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- A1. Test gap, push pending carrying `omittedList`: mutant R21 (remove `|| self.omitted_list.is_some()` from `Pending::pull_members`) SURVIVED (executed). The code is correct and no writer puts the member on a push pending (`begin_push` builds a fresh `Pending`), so a hand-made record is the only input; add an `omittedList` arm next to the `lineage` one in `s4b_lenient_lineage_and_omitted_list_default_absent_and_are_bounded_when_present` (two lines). Benefit: pins the brief's "a push pending carrying pull members is refused" for both new members. Cost: none.
- A2. `pull_add_replacing` (N4) has no phase check, so a new replacing entry is accepted after N16 and after N18 (DS17 itself is built that way). The plan never calls N4 after b4 and S4b-2's recovery counts with N20, not N4; refusing N4 once `committing` (`order`) would close a forged-page path. Retried identical N4 after N20 stays ok with the count kept (checked). Design call for S4b-2's designer; not a defect of S4b-1.
- A3. `Replacing` now has a `failed` member, so S4a's N4 wire body that carries `failed` is accepted (formerly `bad-request` under `deny_unknown_fields`) and the value is discarded (`failed: 0` stored; pinned by `s4b_add_replacing_ignores_the_failed_count...`). Harmless; mention in the PR body as a wire leniency.
- A4. The stale-stop rows (Rust `s4b_every_commit_command_stops...`) cover a newer view and a damaged record but not a newer record (`{"v":2}`); the branch is the shared `stop_stale` arm and the fake row covers `recordNewer`. One more DS (DS4 with `v: 2`) would pin it per command.
- A5. Fake mutant T14 (N16 with `omittedList: null` keeps an older `omittedList`) SURVIVED; it is equivalent in reachable states because N17 deletes the member and N16 runs only on a non-committing pending. No action.

## Rebuttals from the previous round

None (first Gate 2 round of S4b-1).

## Evidence

Execution (all by me, this session):

1. `cargo test --lib --locked sync_folder` in `src-tauri`, `CARGO_TARGET_DIR=%TEMP%\sync4b\g2scratch\target`: `test result: FAILED. 408 passed; 1 failed; 1 ignored`; the failure is `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` panicking on `"assets/a:b.png"` (the known Windows-host failure named in the plan's commit map). Log `g2scratch\cargo-sync_folder.log`.
2. `cargo test --lib --locked s4b_`: `ok. 29 passed; 0 failed`.
3. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync` (worktree root): `Test Files 23 passed (23); Tests 683 passed (683)`. Log `g2scratch\vitest-sync.log`.
4. `pnpm check` (NODE_OPTIONS 8 GB) in the worktree, after the coder's last comment edit: `COMPLETED 12988 FILES 0 ERRORS 9 WARNINGS` (existing tsconfig warnings). Log `g2scratch\pnpm-check.log`.
5. DS19 rule: decoded JSON comparison of `git show HEAD:src/ts/drive/sync/tests/syncVectors.json` vs the working file (`g2scratch\cmp.cjs`): exactly one differing path, `/rust/s4b` (new). `rust.s4a`, `ts` and every other `rust` member identical, so no `sideStarted` change was even needed (begin_pull still writes `false`). Decoded `rust.s4b` records and cases in `g2scratch\s4b-decoded.txt`; DS14-DS21 answers match the N16-N21 rows (DS14 committing `order`, uncommit/landed ok; DS15 committing ok, landed `order`, pullDrop ok; DS16 itemFailed `internal`, advance ok with stage gone and base `{state st-after, manifestOid m-t, lineage [a,b], tableGen 2}`; DS17 itemFailed ok `failed:3`; DS18 every commit command `order`, pullBegin and pushBegin ok; DS19 committing ok; DS20/DS21 every command `base-damaged`, record and stage kept).
6. Red-before-green spot check (TS LENIENT, G row): HEAD's `baseRecord.ts` placed in the scratch mirror under the new `baseRecord.test.ts`: `Tests 7 failed | 15 passed`, including "sideStarted true ... make the record damaged" and "replacing[i].failed defaults to 0" (feature-absent red, as the plan classifies). Restored, hash equal. Rust red: coder's `scratch1a\red.log` shows E0432/E0560/E0599 compile errors for the new items (read, not re-run).
7. Rust mutants (reviewer's own and samples of claimed ones), one at a time in `g2scratch\mirror` (copy of src-tauri, junctions to the worktree's `src` and `src-tauri\gen`; never `SYNC_VECTORS_WRITE`), each run `cargo test --lib --locked sync_folder`, baseline 408/1 known. Results `g2scratch\rmut-results.txt`:
   KILLED: R1 stage removed before the N21 record (MB7d-like) 4; R2 record before the durable table (MB7e) 3; R3 manifest from `pre` not `target` 4; R4 N18 when not committing (MB4a) 4; R5 N20 missing entry mapped to `order` (mapped-wrong status) 4; R6 `sideStarted: true` read as no side (MB10b) 6; R7 `failed` written at 0 (MB10c) 7; R8 `add_replacing` compares `failed` 1; R9 `lineage` not a pull member 1; R10 edit writes when nothing changed (MB4b) 1; R12 N21 keeps the pending 5; R16 verify-failed snap accepted 1; R17 N16 lineage cap unchecked at the command (`io` instead of `bad-request`) 1; R18 N17 keeps `baseState` (MB3c2) 4; R19 N16 when landed only (MB1c) 1; R20 N21 adopts an empty lineage when absent 1; R22 side id unbounded in `valid()` 1.
   SURVIVED: R13 (F1), R21 (A1). R13 then KILLED by the one-row same-lease addition (`g2scratch\rmut-r13-sameLease.txt`).
8. TS mutants, one at a time in `g2scratch\tsmirror` (junctions except a real copy of `src/ts/drive/sync`), each run over `src/ts/drive/sync`, baseline 683 passed. Results `g2scratch\tmut-results.txt`: KILLED T1 N21 state from target (MB7b) 3 incl. DS16/DS17 vector rows; T2 N17 keeps lineage 2 incl. DS14 vector row; T3 reader reads `true` as no side 2; T4 fake N18 when not committing 3; T5 fake N20 creates the entry 2; T6 uncommit wrapper sent as landed 1; T8 fake N16 without stale stop 4; T9 summary shows `failed: 0` 4; T10 reader `failed` default wrong 3; T11 fake N21 keeps the stage 2; T12 fake N19 when committing only 1; T13 fake N21 empty lineage 3. SURVIVED T14 (equivalent, A5). Mirror sync files restored; hashes equal to the worktree.

Reasoning (traced in source, not executed):

- N16-N21 order/answer mapping: `BaseErr::Conflict -> SessionCode::Internal` (session.rs `impl From<BaseErr>`), so N20 no-entry and N21 missing `baseState`/`lineage` answer `internal`; `pull_pending_mut` makes no record / push pending / no pending `order`; N18 already landed returns `Ok(false)` and `edit_pull` skips the write.
- N21 order: `commit_pull_advance` runs `pull_adoption` (all refusals) before `next_table_gen`/`write_table`; `write_table` is `durable(...)`; then one `self.write`; then best-effort old-table remove; `run_pull_advance` removes the stage only after `commit_pull_advance` returned ok. Crash K29 (table written, record not): `next_table_gen` counts on-disk orphans, so a retry never replaces a named file. K30 (record written, stage not): the stage is unnamed and goes at the next N9.
- MC-350 / damaged and newer: every new command reaches the record only through `stop_stale` (directly or via `edit_pull`), which returns the record's code for any non-Ok/Missing state and writes nothing; a newer view also stops the session's writes (asserted by `writes_stopped`).
- S4a records: `SideMark::Idle` serializes as `false`; `Option` maps absent and `null` to `None`; `true`/other types fail the custom `Deserialize`, so the record is `Damaged` and kept. Push pending: `pull_members` now includes `lineage` and `omitted_list`, so a push pending with either is unparsable (lineage pinned; omittedList see A1).
- No store2/.bin/.rtb change: the changed record is the local `sync-base-<folder>.json` (a deny-glob path in desktop.json); no export/import code is in the diff (grep for `sync-base` outside tests and capabilities: base.rs only).
- Wire: the six commands are registered in lib.rs after `sync_folder_pull_drop`; no app manifest restricts app commands (no `AppManifest`/command list in build.rs or capabilities), as for S4a's pull commands. TS wrappers send the token header for raw bodies and `{ token }` for the two body-less commands, matching the Rust signatures.
- Hygiene: no `any` added; no new import into node-run code beyond `isId26` from `objectIds.ts` (imports only @noble/hashes); no repository line numbers or history in added comments. Line endings: every changed code file is CRLF throughout in the working tree with `i/lf` in the index (autocrlf=true), matching HEAD's checkout form. `Agents/mc/sync4b.md` (session file, not part of the coder's diff) is `w/mixed` (3 CRLF lines, two pre-existing); the index normalizes to LF on commit.

## Open items

- F1 closure (one same-lease Rust row, two comments). Re-check: rerun R13 and the `s4b_` rows only; the rest of this round's evidence stays valid if no production line changes.

## Artifacts (all outside the repository, under C:\Users\yor42\AppData\Local\Temp\sync4b\g2scratch\)

cargo-sync_folder.log, vitest-sync.log, pnpm-check.log, mirror-baseline.log, vec-head.json, cmp.cjs, dec.cjs, s4b-decoded.txt, d-*.diff (path-scoped diffs), rmut.cjs, rmut-results.txt, rmut-r13-sameLease.txt, tmut.cjs, tmut-results.txt, h.bin, mirror\ (src-tauri copy plus junctions), tsmirror\ (junction mirror with a real copy of src/ts/drive/sync), target\ and target-mirror\ (cargo build dirs). No repository file, index or snapshot was written; `git status --short` after the runs shows the same 16 modified paths as at start.
