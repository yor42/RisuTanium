[REJECT]

# S4a-1 Gate 2, round 1 (opus-reviewer): Rust and the native layer of the #410 S4a pull (#2583)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f2039e (origin/main ab25a6f20), nothing committed. The change is the uncommitted diff limited to S4a-1: 21 tracked files (`git diff`) and 5 untracked files (pull.rs, stage.rs, tests_pull.rs, tests_stage.rs, syncNativePull.test.ts). Agents/** documents excluded. A sha256 manifest of all 79 files under src-tauri/src/sync_folder, src/ts/drive/sync, src-tauri/src/lib.rs and src-tauri/capabilities was taken before my first run and re-checked after the last: unchanged.
- Plan: Agents/stages/410/PLAN-S4a.md r9 (Gate 1 passed round 5). Rulings: Agents/mc/sync4a.md MC-15340..MC-15347.
- Verdict [REJECT]: three SUBSTANTIVE findings.
  - S1: `pnpm check` fails (1 error). The nine new commands are missing from `COMMANDS` in syncSession.ts, so `serialNative` also leaves them off every session. Plan-level: the plan lists syncSession.ts as read-only.
  - S2: the record's ref bound (REF_CAP 1,024 bytes) is smaller than the key bound rule 1 admits (KEY_CAP 4,096). I ran this: a 4,096-byte asset key, which the committed `ts.s4a.keyCases` record as admitted, gets `io` from `pull_add_replacing` and `bad-request` from `pull_begin` (as an omitted ref). Plan-level: the plan's Persisted format contradicts its own step 1.6a rule 1 premise.
  - S3: `stage_objects` does not use the shared range planner the plan specifies (it reads each object on its own, chunk by chunk). The plan names no test for that path.
- Everything else I checked holds, by execution or by reading. The record format and caps (apart from S2), the durable order and the N9 cleanup order, N2's placement, `run_recover` staying push-only, the stage lifecycle, `leaf_head`'s oid binding, the probe guard, the capability deny and the fake/Rust parity on DS1-DS13 all hold.
- I ran the S4a-CLOBBER regression reproducer against ab25a6f20 myself, so its pre-fix failure is now DEMONSTRATED. All five of my own mutants were killed.
- Size: the MC-15347 trigger fires, so the session must ask the maintainer before commit (Maintainer questions).

## Findings

### S1. SUBSTANTIVE: `pnpm check` is red, and `serialNative` drops every pull command

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: yes. "Expected files" lists `syncSession.ts` as read-only for both commits ("Read-only for both: ... `syncSession.ts`"). But adding commands to `SyncSessionNative` requires editing it.
- This finding continues d3's AMENDMENT REQUEST (S4a-impl-d3.md:67-71), which was not applied.
- Governing contract: PR CI runs `pnpm check`. The page reaches every session command through `withSyncSession`, whose `serialNative` builds its wrapper only from the keys of `COMMANDS` (syncSession.ts:33-53). The plan's run frame is `pullRun` -> `withSyncSession(...)` -> `pullPrepare(session, ...)`, using `session.native` (PLAN-S4a.md:70-74).
- Reachable state: any build of this diff. Any later call of `session.native.locate` (and the eight other new commands) through `withSyncSession`.
- Expected: the type check is clean, and `session.native` exposes the nine commands, each serialized.
- Observed (executed): `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` exits 1 with `1 ERRORS 9 WARNINGS`. The error is `src/ts/drive/sync/syncSession.ts 34:7 ... missing the following properties from type 'Record<keyof SyncSessionNative, true>': locate, leafHead, stageObjects, stageRead, and 5 more`. At run time `serialNative` would omit the nine methods, so `session.native.locate` would be `undefined`. That second effect is reasoning: no row runs a pull command through `serialNative`.
- Affected scope: CI for this PR, and every S4a-2 pull row that runs through a real session frame.
- Closure condition:
  - `COMMANDS` lists `locate`, `leafHead`, `stageObjects`, `stageRead`, `pullBegin`, `pullAddReplacing`, `pullDrop`, `pullFree` and `pullProbeKeys`.
  - `pnpm check` reports 0 errors.
  - The plan's read-only list is amended to admit syncSession.ts (and syncSession.test.ts, if a row is added).
  - The `Record<keyof SyncSessionNative, true>` type is itself the guard against a later omission. A syncSession.test.ts row that serializes one pull command is optional.

### S2. SUBSTANTIVE: a key rule 1 admits does not fit the pull record's ref bound (REF_CAP 1,024 against KEY_CAP 4,096)

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: yes.
- The plan contradicts itself:
  - "Persisted format" fixes the reader cap at "ref 1,024 bytes" (PLAN-S4a.md:604-606).
  - Step 1.6a rule 1 admits keys up to `KEY_CAP` (4,096). It calls that "the bound of every key a sync_folder command takes, so a key this PC's sync commands cannot carry is named, not answered `internal`" (PLAN-S4a.md:166-175; orchestrator reading 1, :1100-1101). N13 and `ts.s4a.keyCases` pin a 4,096-byte key as admitted.
  - With S4a-1, `pull_add_replacing` and `pull_begin` are sync_folder commands that take a key with a 1,024-byte bound.
- Governing contract:
  - step 1.6a rule 1 and N13, under MC-15342 and orchestrator reading 1;
  - the Invariant "every admitted key can be written by the route S4a uses" (PLAN-S4a.md:645-649);
  - failure classes F17 and F21: an admitted key that fails after the pending pull is durable.
- Code:
  - `ref_valid` is `!text.is_empty() && text.len() <= REF_CAP` (base.rs, `REF_CAP = 1024`).
  - `BaseFile::add_replacing` answers `BaseErr::Io` for an entry whose ref fails `ref_valid`, which maps to `io`.
  - `begin_pull` runs `Pending::valid()` over `pre.omitted` refs and answers `PullRefusal::Invalid` on failure, which maps to `bad-request`.
- Reachable state, once S4a-2 drives these commands: a target holds an asset key of 1,025 to 4,096 UTF-8 bytes that rule 1 admits. Either (a) it is replacing (present here with other bytes) or moved in step 3, or (b) it is an `omittedList` asset ref of the target.
- Observed (executed, scratch diagnostic `g2_diag_a_rule1_key_above_ref_cap_in_replacing_and_in_omitted` appended to a scratch copy of tests_pull.rs). The key is the 4,096-byte key `ts.s4a.keyCases` marks `admitted: true` for both platforms.
  - `run_pull_add_replacing` over DS4 answers `Err(io)`, record bytes unchanged.
  - `run_pull_begin` over DS3, with that key as an omitted asset ref, answers `Err(bad-request)`.
- Predicted outcome (S4a-2 under T15 and the Outcomes map):
  - (a) The pull stops `io` after `pull_begin`, with the pending pull kept. Every resume classifies again (B4) and stops the same way. Until the pull is dropped, every push of this PC stops `pull-pending` (N2, T16).
  - (b) Every pull of that head stops `internal` after step 1, not with the MC-15342 named `damaged`/`key` stop.
  - The doc comments on `add_replacing` (base.rs) and `run_pull_add_replacing` (pull.rs) name `io` only for "a list that no longer fits". They do not mention the ref-bound refusal.
- Affected scope: the persisted pull record format (frozen at S7), and the S4a-2 step-3 append and step-2 begin for long asset keys.
- Closure condition: the two bounds agree. Either change closes the finding:
  - (i) the pull record's ref bound for asset refs is at least `KEY_CAP` (4,096), shown by Rust rows: a 4,096-byte asset ref is accepted in `replacing` and in `pre.omitted` and round-trips through `base_read`, and a 4,097-byte one is refused; or
  - (ii) an orchestrator reading lowers rule 1's bound to the record's ref bound, so such a key is named at step 1.6a with reason `store`, and `ts.s4a.keyCases` follow.
  - In either case, `rust.s4a.limits` carries the ref bound, and the TS side asserts that rule 1's byte bound is at most it. The `io` docs either name the ref-bound refusal or that refusal gets its own code.

### S3. SUBSTANTIVE: `stage_objects` does not read through the shared range planner

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: no (the plan is coherent; the implementation diverges).
- The implementer disclosed this as S4a-impl-d2.md "Deviations" 1. There was no amendment or orchestrator acceptance.
- Governing contract: "Reads coalesced per pack (D:247, S4-RANGE, M65). `read_objects_within`, `leaf_head` and `stage_objects` share one planner ... gaps of up to 1 MiB merged into ranges of at most 16 MiB; an object above 16 MiB read alone" (PLAN-S4a.md:336-341). Also DESIGN 2.1 "Ranged pull reads" (DESIGN.md:247) and the design row S4-RANGE (DESIGN.md:637).
- The plan's memory bound already allows coalescing here: "one coalesced range plus one chunk" (PLAN-S4a.md:660).
- Code:
  - `stage_all` (pull.rs) orders oids with `read_order` (by pack, then offset) and calls `stage_object` per oid and per location.
  - `copy_chunks` (stage.rs) does one `read_range` for the salt and one per sealed chunk. Each `DesktopSink::read_range` runs `lstat`, `open_read` and a positional read (sink_desktop.rs:583-601).
  - So N small one-chunk objects in one pack cost 2N `read_range` calls instead of about one per 16 MiB range.
  - `leaf_head` reads only objects above `READ_OBJECT_CAP` (64 MiB). Those exceed `RANGE_MAX` (16 MiB) and the planner would read them alone anyway, so `leaf_head` is in effect conforming.
- Reachable state: step 3.1 stages every target tree object, non-carried leaf and replacing envelope. On a join that covers the bulk of the library's objects, almost all of them small.
- Expected: staging reads each pack's wanted envelopes in coalesced ranges (gap ≤ 1 MiB, range ≤ 16 MiB, an object above 16 MiB alone), with every chunk authenticated and the oid hashed.
- Observed (by reading, not timed): reads are per object and per chunk, in folder order.
- The stated reason ("stage.rs is read-only for this part"; "a leaf head must stream and hash") is a write-ownership artifact of the part split. It does not apply to `stage_objects` within the plan's memory bound.
- No row covers it: S4-RANGE's rows exercise `read_objects_within` only, so MA19 ("no coalescing") cannot fail for staging.
- Closure condition:
  - `stage_objects` reads through `plan_ranges`, verifying and copying each member envelope chunk by chunk out of the range bytes. A range failure falls back to the per-oid every-location loop, adding nothing to `bad` by itself. Memory stays at most one range plus one chunk.
  - A recording-sink row over `stage_objects` (adjacent objects read in one range; gap and cap edges) fails under "no coalescing".
  - Alternatively, the orchestrator records a plan amendment accepting per-object, per-chunk staging in folder order, naming its read-count cost, and the plan's "Reads coalesced per pack" text is corrected.

### E1. EDITORIAL: the `pre.sides` list cap is untested, and the mutant report's "not equivalent" is overstated

- S4a-mutants-1.md:13 reports MA31's `pre.sides` cap variant as a survivor.
- The plan's reader caps are replacing, omitted and ref (PLAN-S4a.md:604-605). The sides cap is an implementer addition.
- All three list caps are unreachable through the reader. 2^20 + 1 distinct entries need more than `BASE_READ_CAP` (8 MiB), so such a record is unparsable before `valid()` runs.
- In `begin_pull`, where `valid()` sees the page's body, removing the cap changes only `bad-request` into the writer bound's `io`.
- Fix: add the one-line over-cap case beside the replacing and omitted cases in `s4a_record_the_list_caps_hold_in_memory`, or record the equivalence argument.

### E2. EDITORIAL: an inaccurate comment in stage.rs

`stage.rs` opens with `#![cfg_attr(not(test), allow(dead_code))]` and "The first non-test caller is a later part of the pull." That is not so: `run_recover` calls `cleanup_stages`, and the registered pull.rs commands call `stage_object`, `stage_read_chunk`, `remove_stage` and `snap_stage_dir`. State what the allow actually covers, or drop it.

### E3. EDITORIAL (known-limitation): the fake's `locate.len` is the plaintext length

- `FakeSyncNative.locate` answers `len: held.plain.length`. Rust's `len` is the envelope length (salt, plaintext, and one 16-byte tag per chunk; `obj_len`).
- N7's fake-mirror text does not name this as something the fake does not model.
- S4a-2's MC-15340 estimate rows on the fake (S4a-LOWSPACE: "the exact estimate ... computed from the fixture") will compute stage bytes as `32 + plainLen`.
- Name it in the fake's "does not model" text (PR1), or model `len` with the envelope overhead.

### E4. EDITORIAL (known-limitation, PR4 residue): the probe stops `io` on a path the host cannot name

- `probe_of` maps every `symlink_metadata` error except `NotFound` and `NotADirectory` to `io` for the whole request.
- On Linux, the 4,096-byte key rule 1 admits (N13) joined under the app data directory exceeds PATH_MAX. Executed with Python `os.lstat` on a 4,204-byte path: ENAMETOOLONG. Rust maps that to an ErrorKind other than NotFound; that mapping is reasoning, not run.
- On macOS, PATH_MAX is 1,024, so this needs only a key of about 960 bytes.
- Such a target therefore stops at step 1 with `io` (T11) on every run, not with MC-15342's named `damaged`/`key` stop. The safe direction holds: nothing is written and no pending pull exists. This is d2's open issue 3.
- Under PR4 it is a named limitation with a follow-up issue. The orchestrator decides whether it engages MC-15342. If it does, the probe needs a fourth answer, which is a plan-level change to N11.

### E5. EDITORIAL: workflow records

- MC-329 asks hand-backs to answer each binding item as met / not met / amendment requested. The d1-d3 hand-backs carry deviation lists, not that table. I checked the plan's S4a-1 row and mutant lists against the diff instead (Evidence).
- The implementers and the mutant runner applied mutants by editing the repository's working files and restoring them, sha256- or cmp-verified. MC-329 says "never swapping repository files". There is no lasting effect: my tree manifest is unchanged.
- d2's deviations 6 (`pull_free` reads a missing directory at its nearest existing ancestor) and 7 (`stage_objects` takes any snapId, without a pull pending) are behaviour that N10 and N8 do not state. Record them as amendments to those lines (PR3).

## Rebuttals from the previous round

None: this is round 1 of S4a-1's Gate 2.

## Maintainer questions

- MQ1 (the plan's own rule: MC-15341, MC-15347, "Size check at each Gate 2"). S4a-1 is above the 1.5x trigger (5,775 lines), so the session reports the cause and asks the maintainer before the commit.
  - Counts (executed): `git diff --shortstat` gives 21 files, +6,990 / -103. The five new files add 2,630 lines (`wc -l`).

    | category | lines added | bottom-up estimate | ratio |
    |---|---|---|---|
    | production (Rust pull.rs and stage.rs 840, other Rust 767, TS 476) | 2,083 (-67) | about 1,945 | 1.07 |
    | hand-written tests and the fake | 4,224 (-36) | about 3,260 | 1.30 |
    | generated syncVectors.json | 3,313 | about 470 | 7.0 |
    | total | 9,620 | | 2.50 of 3,850 |
    | total without the generated JSON | 6,307 | | 1.64 of 3,850 |

  - Both totals exceed 5,775.
  - Cause: mainly the generated `rust.s4a` decision cases (DS1-DS13 with their `base_read` bytes as hex and every answer's record) and the `ts.s4a` key cases; then test depth.
  - The remediation of S1-S3 adds more lines.

## Non-blocking improvements (advisory)

- A1. Bind meaning, not only parsing, in the Rust `ts.s4a` consumer.
  - `consume_ts_s4a` asserts only that each body parses (`is_ok()`, or `!= BadRequest`).
  - The committed `stageRead` body carries chunk 0x01020304, but the consumer would pass with a big-endian parser too. S4a-mutants-1.md:49 reports the same.
  - Asserting the decoded values (the chunk number, the `pull_begin` members) would make S4a-VEC catch a one-sided encoder drift after a regeneration.
  - Each side is already pinned by its own literal-layout rows, so there is no failure today.
- A2. Directory durability of a new stage directory.
  - `stage_object` runs `create_dir_all(dir)` and flushes only `dir` after the rename. The parents `sync-stage/<folderId>` and `sync-stage` are not flushed.
  - After a power loss, the stage directory itself could vanish although `stage_objects` answered staged and a later `pull_add_replacing` was durable.
  - The outcome is S4b's `stage_read` `missing` and then a T15 `io` stop, followed by a restage (B4), with no data loss. This matches the precedent: `durable` ignores a failed directory flush.
- A3. One object-key derivation instead of three.
  - `chunk_key` and `open_chunk` are copied in stage.rs and view.rs (envelope.rs keeps them private).
  - Real `PackWriter` round trips guard against drift. Making `envelope::object_key` `pub(crate)`, as d1 and d2 suggest, would delete two copies.
- A4. Stages of other folders. `cleanup_stages` reads only the current folder's stage root, so a folder this PC no longer binds keeps its `sync-stage/<folderId>` until something else removes it.

## Contracts checked (the brief's list), with their failure scenarios

- **Pull pending in the base record: format, forward compatibility, the 8 MiB cap.**
  - Failure scenario: a pull record this build writes cannot be read back, or a push record changes bytes.
  - Typed members:
    - `Pending` gains typed optional members, skipped when `None`, so push bytes are unchanged (the golden `s4a_pushrec_*` row passes).
    - Sub-objects use `deny_unknown_fields`.
    - A pull pending refuses `rest`, and a push pending refuses pull members.
  - The record stays v1, and v>1 answers `newer` (row passes).
  - Writer and reader share the 8 MiB bound: `BaseStore::write` refuses above `BASE_READ_CAP` (base.rs), and an over-bound `pull_begin` or append answers `io` with the bytes kept (rows pass). A failed write leaves the session's copy untouched (`write_record` writes a clone; pull.rs).
  - Holds, except the ref bound (S2).
  - An S3 test had to change: its future-member stand-in named `target` is now a typed member, so the row renames it `futureMember` (d1 deviation 2). The S3 contract is unchanged.
- **Durable order: stage then pending; N9 only after the refusals.**
  - Failure scenario: an append names an unstaged item, or a refused begin deletes a stage.
  - Stage order:
    - `copy_chunks` hashes before publish.
    - `publish` runs `sync_file`, then removes any existing final, renames and flushes the directory, and only then answers.
    - S4a-STAGEORDER and S4a-REPUBLISH pass.
  - N9 order:
    - `run_pull_begin` runs `stop_stale`, then `begin_pull`'s refusals, and only then `cleanup_stages` over the record it found, then the single write.
    - `run_pull_drop` writes the record before `remove_stage` (K11 is modelled by the DS13 producer).
    - Mutant R2 below kills the reversed order.
  - The plan left N9's failed-delete arm UNCERTAIN until traced. Traced: `cleanup_stages` counts only directories it removed, continues after a failed `remove_dir_all`, answers 0 for a root it cannot list, and touches nothing over a record that is neither missing nor parsed v1. This matches the plan's statement.
  - The TS order of stage reply before append is S4a-2's.
- **Push and pull pending interaction.**
  - Failure scenario: the push clobbers a pull pending, or recovery resumes it.
  - N2's refusal sits right after `stop_newer` and before the `with_choice` return (push.rs `preconditions`).
  - `begin_push`'s only production caller is `BaseLog::begin`, reached only from `run_begin` after `preconditions`. `repair_*` reaches the record only after the TS gate (`repairOwnTip` runs after the build).
  - `run_recover` keeps its `kind == "push"` filter.
  - The TS gate sits after `recoverPending` and before `publishCheck`.
  - Regression reproducer DEMONSTRATED (Evidence 3), and mutants R1, R3, T1 and T2 were killed.
- **Stage lifecycle and `run_recover` cleanup.**
  - Failure scenario: a named stage deleted, or orphans left forever.
  - A stage is created by `stage_objects` and deleted by `pull_drop` (its snapId).
  - `cleanup_stages` runs at `pull_begin` (deleting every directory, because no pull pending can exist there) and at `run_recover` (deleting every directory except the pending's).
  - The DS4, DS12 and DS13 vectors agree in Rust and TS.
  - Other folders: A4.
- **Untrusted folder data.**
  - Failure scenario: a lying index or envelope steers a read or a write.
  - `locate` answers from the first location not in `bad` and opens nothing. Its kind and size checks are TS's, in S4a-2 (T6).
  - `leaf_head`:
    - opens chunk by chunk under a key derived from a header that includes the oid;
    - hashes the plaintext;
    - compares with the oid without short-circuiting on the first differing byte;
    - answers the head only after that;
    - adds a failing location to `bad`.
  - Coalesced `read_objects` reads from the first location that is not in `bad` and validates. A range failure falls back to the per-oid every-location loop, so a range alone marks nothing `bad`. Slicing is safe because both sinks answer exact lengths or an error (sink_desktop.rs:583-601, test_mem_sink.rs).
  - Request caps: `parse_oids` and `oids_of` (`MAX_REQUEST_OIDS`); `stage_read` is fixed at 62 bytes.
  - Holds. Coalescing for staging: S3.
- **Native probe security.**
  - Failure scenario: a page-sent key resolves outside `assets/` or follows a link.
  - `asset_path` applies `addressable_violation`, then `guarded_asset_path`: lexical, no `..`, under `<base>/assets`.
  - `symlink_metadata` never follows the final link; a link to a folder answers 1 (unix row passes).
  - `KEY_CAP` is checked on the raw length before UTF-8 decoding. `PROBE_BODY_CAP` and the key count are checked, and every key is refused before any file is looked at.
  - The reply is one byte per key, with no path.
  - Holds. Path-length residue: E4.
- **Capability deny for the stage.**
  - Failure scenario: the page's fs plugin reads or writes `sync-stage`.
  - The stage lives under `app_local_data_dir`, which on Linux and macOS is the same directory as `$APPDATA` (allowed).
  - desktop.json:81-84 denies `$APPLOCALDATA/sync-stage*` and `**/sync-stage*` with `/**`. Unchanged since S1.
  - tests_scope covers `sync-stage/<ID>/<ID>/x`, the depth S4a uses, in four spellings. It ran green in the 360.
  - No app permission manifest restricts commands (build.rs is the default `tauri_build::build()`).
  - Holds.
- **TS fake and Rust parity through syncVectors.json (PR1).**
  - Failure scenario: a TS row passes on a double Rust contradicts.
  - I decoded `rust.s4a.decisions` (summary in Evidence 5). Every answer matches the plan's DS1-DS13 table.
  - The TS consumer loads each case into the fake and compares the answer, the record (without `startedAt` and `table`) and the stage directories for `pullBegin`, `pushBegin` (with and without `choice`), `recover`, `addReplacing` x3 and `pullDrop`. It passes, and mutant T2 shows it fails when the classifier drifts.
  - Gaps: E3 and A1.
- **INV-REF (S4a-1 half).**
  - Every Rust read that can feed a write checks the oid: `open_in_pack` (read_objects), `copy_chunks` (stage) and `verified_head`.
  - `stage_read` authenticates each chunk under the oid-bound key. The whole-oid hash was checked when the object was staged.
  - Replies are matched by position and oid (`entriesOf`, `decodeHeads`), and batches are joined in request order.
- **Comments, types and line endings.**
  - No added comment cites a line number or history (scan of all added lines). Exceptions: E2, and the incomplete `io` docs under S2.
  - Production `unknown` appears only at IPC boundaries, each narrowed before use. The test `as unknown as` casts follow the existing practice of these test files.
  - Line endings: every file but session.rs has 0 CR before and after. session.rs (CRLF) went from 689 to 711 CR for 688 to 710 lines, and its numstat is +24/-2. There is no whole-file rewrite.

## Evidence

All commands ran on Linux (Kubuntu, 8 cores), on the snapshot above. Logs are outside the repository, under
/tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r1/.

1. `cd src-tauri && cargo test --lib --locked sync_folder`
   - Result: `360 passed; 0 failed; 1 ignored` (D-PROBECOST), exit 0.
   - Four warnings, none in sync_folder (saf_tree/key.rs, streamed_fetch.rs, login_launch.rs).
   - Log: cargo-sync.txt.
2. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`
   - Result: 19 files, 390 tests passed, exit 0.
   - Log: vitest-sync.txt.
3. S4a-CLOBBER pre-fix run: regression reproducer, executed, not reasoned.
   - Setup: `git archive ab25a6f20 src-tauri src` into the scratch directory pre/. Three tests were appended to its tests_push.rs.
   - The tests write the pull pending with ab25a6f20's own `BaseFile` writer (kind `pull`, the S4a members in `rest`). They assert the S4a expectation: the begin is refused and the record bytes are equal.
   - Command: `CARGO_TARGET_DIR=<worktree>/src-tauri/target cargo test --lib --locked g2_prefix -- --nocapture`.
   - Arm 1 (DS4 with a `choice`): `Ok(BeginReply { carried: 0 }); pending kind after: push`, FAILED.
   - Arm 2 (DS6 without a `choice`): `Ok(...); pending kind after: push`, FAILED.
   - Arm 3 (DS4 without a `choice`): `Err(not-fast-forward)`, passes. It is a guard, as the plan says.
   - The same arms pass on the S4a-1 tree (Evidence 1). The reproducer status moves from DESIGNED, NOT DEMONSTRATED to DEMONSTRATED for arms 1 and 2.
   - Log: prefix.txt.
4. My own mutants, run on a scratch mirror of the worktree.
   - Mirror setup: `src-tauri` without `target`, plus `src`, the root configs and `patches`, with `node_modules` symlinked. The mirror's sources were verified equal to the worktree before the runs and restored and cmp-verified after them.
   - Rust: `CARGO_TARGET_DIR=<worktree>/src-tauri/target`. Baseline: 6 targeted tests pass (log rust-mutants.txt).

   | id | mutant | killed by |
   |---|---|---|
   | R1 (MA1b(i)) | the N2 refusal placed after the `with_choice` return | `s4a_clobber_push_begin_never_replaces...` ("ds4, with a choice": `Ok(BeginReply{carried:0})` vs `Err(pull-pending)`) and `s4a_clobber_preconditions_answer...` |
   | R2 (MA95) | `cleanup_stages` run before `stop_stale` and the refusals | `s4a_pending_each_refusal_writes_and_deletes_nothing...` ("an orphan stage stays when the begin is refused") |
   | R3 (MA72) | `run_recover`'s filter widened to `kind == "pull"` | `s4a_recoverpull_recovery_over_a_pull_pending...` (`("present", Some(t), 0, 1)` vs `("none", None, 0, 1)`) |
   | T1 (MA39b) | the TS pending-state gate moved after precondition 2 | both S4a-PUSHSTOP reachable-state rows (stop `not-fast-forward`) (log ts-T1.txt) |
   | T2 (MA83c) | `pullBeginRefusal` maps a pull pending to `null` | the T1 classifier arm (c), DS4 and DS5 `pullBeginRefusal` vectors, and the DS4 and DS5 fake-command vectors (5 failures) (log ts-T2.txt) |

   - Note on R2: the DS12 arm the plan names for MA95 cannot detect it, because `cleanup_stages` deletes nothing over an unparsable record whenever it runs. The DS4 orphan arm kills it.
   - Not a gap: the arm that kills it is listed under S4a-STAGECLEAN's family.
5. `rust.s4a.decisions` decoded with Python from the committed syncVectors.json.
   - DS1-DS13 answers for `pullBegin`, `pushBegin` without and with `choice`, `recover` (action, `stagesRemoved`, packs), `addReplacing` x3 and `pullDrop`. All match PLAN-S4a.md:423-437.
   - DS4: pull-pending / pull-pending / pull-pending / none / ok,ok,internal / ok.
   - DS7: ok with 1 pack; recover `absent`.
   - DS9: ok with 2 packs; recover `verify-failed`.
   - DS13: ok; recover `none`, `stagesRemoved` 1.
   - DS11: newer everywhere.
   - DS12: base-damaged everywhere.
6. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`
   - Result: exit 1, `COMPLETED 12378 FILES 1 ERRORS 9 WARNINGS`. The error is the syncSession.ts one quoted in S1. The 9 warnings are in files the diff does not touch.
   - Log: check.txt.
7. S2 diagnostic, executed in the scratch mirror. The test was appended to a copy of tests_pull.rs and removed again, cmp-verified.
   - `run_pull_add_replacing` over DS4 with a 4,096-byte asset ref answers `Err(io)`.
   - `run_pull_begin` over DS3 with the same key as an omitted asset ref answers `Err(bad-request)`.
   - `ts.s4a.keyCases` records the same 4,096-byte key `admitted: true` for both `posix` and `windows` (decoded from the committed JSON).
   - Log: diag-refcap.txt.
8. E4: Python `os.lstat` on `<scratch>/probe/` plus the 4,096-byte key (a 4,204-byte path) gives `ENAMETOOLONG`. This is a syscall-level stand-in: Rust's `ErrorKind` for it is inferred, not run.
9. Size (commands in MQ1): `git diff --shortstat`, `git diff --numstat` split by path (tests_*, /tests/ and test_mem_sink as test; syncVectors.json on its own), and `wc -l` of the five untracked files.
10. Plan rows and mutants for S4a-1, checked against the diff and the tests by reading.
    - Rows: S4a-CLOBBER (arms 1-5), S4a-RECOVERPULL, S4a-PUSHSTOP, S4a-PACKS, S4a-PENDING, S4a-RECORD, S4a-VEC, S4a-STAGE, S4a-STAGEORDER, S4a-REPUBLISH, S4a-STAGECLEAN, S4-RANGE (read_objects only; S3), S4-LOCATIONS, S4a-LOCATE, S4a-HEAD, S4a-FREE, S4a-REPLY (wrapper), S4a-PROBE, D-PROBECOST (ignored test, d2 measured about 2 µs per key) and S4a-PUSHREC/ALL-1. All present.
    - RECOVERPULL difference: the plan asks for "no read of the target's closure in the sink's read log". The row instead asserts the push phase stays `Idle` and a later `push_verify` answers `order`, which MA72 shows is sufficient.
    - Mutant ids for commit 1: all killed per S4a-mutants-1.md. I re-checked five of them (Evidence 4). MA31's survivor is discussed in E1.

## Artifacts (all outside the repository)

- Scratch directory: /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r1/. It holds:
  - tree-before.sha256: the manifest of the 79 reviewed files, re-checked unchanged;
  - logs: cargo-sync.txt, vitest-sync.txt, check.txt, prefix.txt, rust-mutants.txt, ts-baseline.txt, ts-T1.txt, ts-T2.txt, diag-refcap.txt;
  - scripts: tools/mut.py, tools/rust-mutants.sh;
  - mirrors: pre/ (the ab25a6f20 tree with the scratch reproducer), mirror/ (a copy of the worktree; its mutated files were restored and cmp-verified);
  - probe/ (the empty folder for item 8);
  - diffs: fake.diff, and native.diff and view.diff one level up.
- Build cache: the scratch crates were built with `CARGO_TARGET_DIR` set to the worktree's own `src-tauri/target`, a gitignored cache that the required `cargo test` also writes. Their artifacts sit beside the worktree's under other metadata hashes. No tracked file, index or snapshot was written.
- The only repository file written is this report.
