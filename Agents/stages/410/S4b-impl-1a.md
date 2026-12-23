DONE (S4b-1 Rust half, coder 1a): green; all 31 scratch mutants killed; TS files untouched

## Summary
Rust half of S4b-1 is implemented in the sync4b worktree (HEAD 4a9f7bed8, nothing staged or committed). `cargo test --lib --locked s4b_`:
29 passed, 0 failed. `cargo test --lib --locked sync_folder`: 408 passed, 1 failed, 1 ignored; the one failure is the known
Windows-host `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` (key `assets/a:b.png`), not mine. The first Edit was denied
once (hook, worktree=none); after the coordinator's resume Edit worked. No shell writes to repository files.

## Files changed (git diff --stat: 7 files, 1731 insertions, 17 deletions; CRLF preserved, CRLF count == LF count per file)
- src-tauri/src/sync_folder/base.rs (+203): `SideMark`, `Replacing.failed`, `Pending.{side_started: Option<SideMark>, lineage, omitted_list}`,
  `commit_pull`, `uncommit_pull`, `land_pull`, `start_side`, `fail_item`, `pull_adoption`, `advance_pull`, `BaseStore::commit_pull_advance`,
  `ids_valid`/`side_id_valid` made pub(crate), `add_replacing` compares ignoring `failed`.
- src-tauri/src/sync_folder/pull.rs (+219): `edit_pull`, `run_pull_committing/_uncommit/_landed/_side_started/_item_failed/_advance`, six
  `#[tauri::command]` wrappers `sync_folder_pull_*`.
- src-tauri/src/lib.rs (+6): six registrations after `sync_folder_pull_drop`.
- src-tauri/src/sync_folder/tests_base.rs (+258), tests_pull.rs (+498), tests_vectors.rs (+256).
- src/ts/drive/sync/tests/syncVectors.json (+308, only the new `rust.s4b` member).

## Red before green (captured)
Rows were added first. `cargo test --lib --locked s4b_` (scratch target `scratch1a\target`, log `scratch1a\red.log`) ended
`error: could not compile risuai (lib test) due to 57 previous errors`, exit 101: unresolved imports `run_pull_committing/_uncommit/_landed/_side_started/
_item_failed/_advance` (E0432), `Replacing` has no field `failed` (E0560, E0609), `Pending` has no `lineage`/`omitted_list` (E0609), no method
`commit_pull`, `uncommit_pull`, `land_pull`, `start_side`, `fail_item`, `side_started_id` (E0599). That is the expected red for new commands.
LENIENT's absent/true arms by assertion: MB10a and MB10b below fail 22 and 5 repository tests on the finished build.

## Green runs (in src-tauri, CARGO_TARGET_DIR=C:\Users\yor42\AppData\Local\Temp\sync4b\scratch1a\target)
1. `cargo test --lib --locked s4b_` -> `test result: ok. 29 passed; 0 failed; 0 ignored; 2038 filtered out` (final, after all edits).
2. `SYNC_VECTORS_WRITE=1 cargo test --lib --locked s2_vec_rust_producer_regenerates_the_committed_section` once -> ok (wrote the whole `rust` section);
   I restored CRLF afterwards because the writer emits LF. Then plain runs 1 and 3.
3. `cargo test --lib --locked sync_folder` -> `408 passed; 1 failed; 1 ignored` (the known Windows failure). The warning `unused imports Digest, Sha256`
   is pre-existing, not from these files.
DS19 regeneration diff (PowerShell ConvertFrom-Json, HEAD copy vs working file, decoded): `rust.s4a` identical, `ts` identical, every other `rust` member
identical; the only change is the new member `rust.s4b` (`decisions`, `frozen`, `replies.baseRead`). `begin_pull` still writes `"sideStarted":false`, so
the DS19 S4b-1 rule (only `sideStarted` may change) holds with no change.

## Rows and the mutants they kill
Rows: tests_base.rs (`s4b_lenient_*`, `s4b_committing_uncommit_landed_sidestarted_and_failed...`, `s4b_failed_saturates...`,
`s4b_add_replacing_ignores_the_failed_count...`, `s4b_advance_*`), tests_pull.rs (`s4b_committing_*`, `s4b_every_commit_command_stops_on_a_newer_view_or_a_damaged_record...`,
`s4b_uncommit_*`, `s4b_landed_*`, `s4b_sidestarted_*`, `s4b_failed_*`, `s4b_advance_*`, `s4b_pushgate_*`, `s4b_lenient_a_record_cut_short...`), tests_vectors.rs
(`s4b_vec_*`, `s4b_lenient_base_read_replies_*`). The existing guard S4a-PUSHREC (`s4a_pushrec_*` in tests_push.rs, untouched) passes in the baseline.
Mutants were applied one at a time in a scratch mirror (`scratch1a\mirror`, junctions to the worktree `src` and `src-tauri\gen`; never with SYNC_VECTORS_WRITE),
running `cargo test --lib --locked -- s4b_ s4a_pushrec`. Mirror baseline: all pass. Script `scratch1a\mutants.ps1`; results `mutant-results.txt` and
`mutant-results2.txt` (MB1a-MB3c2 re-run after a mirror setup fault). All 31 KILLED (number = failing repository tests):
- MB1a (N16 with no pull pending) 3; MB1b (when committing) 4; MB1c (when landed only; needs the hand-made landed-without-committing arm I added) 1;
  MB1d1/d2/d3 (bad state token / lineage cap and bad id / bad omittedList accepted) 1 each; MB1e1/e2/e3 (omittedList / lineage / baseState not written) 3, 11, 10.
- MB3a (N17 when not committing) 3; MB3b (when landed) 3; MB3c1/c2/c3 (lineage / baseState / omittedList not cleared) 3, 3, 3.
- MB4a (N18 when not committing) 3; MB4b (rewrite when already landed, proven with NoRename ops) 2.
- MB5a (N19 when not landed) 3; MB5b (bad id accepted) 1.
- MB6a (N20 when not landed) 3; MB6b (missing entry created) 3; MB6c (entry matched by ref alone, wrong entry counted) 2.
- MB7a (N21 when not landed) 3; MB7b (state not taken from the pending, but from `target.state`; N21's body is the table only, so "state from body" is not
  expressible) 3; MB7c (absent baseState accepted) 2; MB7d (stage deleted before the record) 3; MB7e (record before the durable table) 3; MB7f (bad table accepted) 1.
- MB10a (S4a false refused) 22; MB10b (true read as null) 5; MB10c (`failed: 0` written) 4; MB10d (push record bytes changed) 10, including S4a-PUSHREC.

## Deviations and readings for Gate 2 (each recorded)
1. `sideStarted` is `Option<SideMark>`; `SideMark::Idle` serializes as `false` (S4a's form) and `begin_pull` still writes it, so `rust.s4a` and S4a-PUSHREC
   (tests_push.rs, outside my file list, which asserts `sideStarted == false`) stay byte-identical. Reader: absent/null/false = no side, string = that side id
   (1..=1024 bytes), `true` or any other type = unparsable (`base-damaged`, kept). No "side." prefix check (Rust has no synced-id list); `bad-request` means empty or over `REF_CAP`.
2. `Replacing.failed: u32`, default, skipped at zero. `add_replacing` compares only (kind, ref, preOid, targetOid) and stores `failed: 0`: a retried N4 after N20
   is not a conflict and the page cannot name a count. This changes S4a's `add_replacing` equality in that one respect.
3. Pending gains `lineage` (ids, <= `LINEAGE_CAP`) and `omittedList` (token); both are pull members, so a push pending carrying one is unparsable.
   `omittedList: null` in the N16 body writes no member.
4. N21 also refuses a snapId in `verifyFailed` (`order`), as push `advance` does, because `valid_for` would reject the written record. Order of checks: no pull pending /
   not landed / verify-failed = `order`; landed but missing `baseState`, `lineage` or `target` = `internal`; empty table or over `TABLE_READ_CAP` = `bad-request`; all before any
   table file is written (asserted by listing the local directory).
5. N16 body validation (`bad-request`) runs before the stale-record stop, like `pull_add_replacing`. Base methods also guard their inputs (`io`) so no input can produce an unparsable record.
6. DS17 = DS16 + one N4 (`assets/a.png`) + N20 twice (DS16 names no replacing entry for N20 to count). DS19 is built from the frozen S4a base_read hex:
   `rust.s4b.frozen.records` holds the six S4a records (`"sideStarted":false`); once committed they are read back, never rebuilt (first generation took them from the
   committed `rust.s4a` records). The DS19 world overwrites DS4's record with the raw file rebuilt from the frozen summary (adds `bad`, `seen`, `gc` = `{}`, `runSeq` 0).
7. `rust.s4b.decisions` runs per DS14-DS21 the commands committing, uncommit, landed, sideStarted, itemFailed, advance, pullBegin, pushBegin, recover, pullDrop
   (bodies: committing `{"baseState":"st-new","lineage":[id('c')],"omittedList":"om-2"}`, side `side.hypa-vector`, item `asset assets/a.png`, table bytes `table-v2`;
   recover answers `ok:<action>` or the code). `rust.s4b.replies.baseRead` holds 8 named record texts with their `base_read` reply hex (s4aFalse, sideAbsent, sideNull,
   sideId, sideTrue [status 2], failedCounted, committed, lineageBad [status 2]).
8. MB1c is observable only through a hand-made `landed:true, committing:false` record; that arm is in `s4b_committing_refuses_out_of_order...`.
9. The N21 bound `table.len() > TABLE_READ_CAP` has no test (it would allocate 256 MiB); the empty-table arm kills MB7f.

## Wire shapes for the TS half (commands `sync_folder_pull_*`, token as the existing pull commands; all reply `()`; errors are the existing `SessionCode` texts)
- `sync_folder_pull_committing`: raw JSON body `{"baseState": token (<=128 chars [A-Za-z0-9_-]), "lineage": [id26 ... (<=256)], "omittedList": token|null}`; unknown members refused.
- `sync_folder_pull_uncommit`, `sync_folder_pull_landed`: token only (like `pull_drop`), no body.
- `sync_folder_pull_side_started`: JSON `{"id": "<side id, 1..1024 bytes>"}`.
- `sync_folder_pull_item_failed`: JSON `{"kind": "asset"|"inlay"|"side", "ref": "<ref>"}`.
- `sync_folder_pull_advance`: raw body = the table bytes (non-empty, <= 256 MiB).
- Codes: `order` (phase), `internal` (N20 entry missing; N21 baseState/lineage missing), `bad-request`, `io`, `newer`, `base-damaged`, `session-gone`.
- `base_read` summary (`pending`) changes the TS reader must accept: `sideStarted` is `false` or a string (absent allowed); `replacing[i].failed` only when > 0 (default 0);
  `pending.lineage` (id array), `omittedList` (string) and `baseState` appear while committing. Push records are unchanged. `sideStarted: true` is status 2 (damaged).

## Open questions / not done
- TS half untouched (syncNative.ts, syncSession.ts, baseRecord.ts, the fake, TS tests): separate dispatch.
- No `flushOwed` or N24 (S4b-D); N21 does not clear `flushOwed` yet.
- Only this Windows host was exercised; Linux CI will also run these rows.
- tests_push.rs was not edited (see deviation 1).
