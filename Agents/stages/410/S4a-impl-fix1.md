# S4a-1 Gate 2 round 1 remediation (sonnet-coder)

STATUS: REMEDIATED, awaiting re-review. cargo test --lib --locked sync_folder: 364 passed, 0 failed, 1 ignored. vitest src/ts/drive/sync: 19 files, 393 passed. pnpm check: 0 errors, 9 warnings (pre-existing, untouched files).

## Per finding (change, test, red/green)

- S1 pull commands in COMMANDS. Change: syncSession.ts COMMANDS lists locate, leafHead, stageObjects, stageRead, pullBegin, pullAddReplacing, pullDrop, pullFree, pullProbeKeys. Test: syncSession.test.ts row "the pull commands are serialized with the rest" (wrapper exists for each, a locate call reaches the native). Red: the row fails with the nine entries removed (mutant); pnpm check red was the reviewer's run (1 error), now 0 errors. Green.
- S2 ref bound. Change: base.rs REF_CAP 1024 -> 4096 (equal to KEY_CAP; one bound for asset, inlay and side refs, the plan states only one "ref" bound), doc on add_replacing / run_pull_add_replacing names the REF_CAP refusal as io. Tests: tests_pull.rs s4a_pending_an_asset_ref_of_any_length_rule_1_admits... (REF_CAP >= KEY_CAP; 4,096-byte asset ref accepted in replacing and in pre.omitted and read back; 4,097 refused io / bad-request); rust.s4a.limits carries refCap; syncVectors.test.ts asserts KEY_CAP <= refCap. Red before the fix: `assertion failed: REF_CAP >= KEY_CAP`. Green after.
- S3 staging through the planner. Change: pull.rs stage_all reads the first location not in bad of every oid through plan_ranges + read_at (made pub(crate)), stage.rs gains stage_envelope (stage_object is now a wrapper) which verifies chunk by chunk from a reader closure; a range over RANGE_MAX goes to the per-oid every-location loop (chunk-wise reads); a range read NotFound/PastEof or a member that fails Damaged/Missing goes to the per-oid loop (adds to bad only there). Tests: tests_pull.rs s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge (recording MemSink: exact read list, gap just under RANGE_GAP merges, just over splits) and s4a_range_stage_objects_stages_an_object_above_the_range_cap_chunk_by_chunk. Red: mutant "no coalescing" (every range to the per-oid loop = the old behaviour) fails the first row; mutant "range cap ignored" fails the second. Existing flipped-object and bad-location rows still pass.
- E4 probe. Change: pull.rs PROBE_CANNOT = 3: probe_of answers it per key for io::ErrorKind::InvalidFilename (ENAMETOOLONG; the Windows long-name error maps to the same kind), no longer io for the request. syncNative.ts ProbeAnswer adds 'cannot' and decodeProbe reads byte 3. Fake FolderModel.cannotName(key) makes probe answer 'cannot'. Tests: linux-only Rust row s4a_probe_a_key_whose_path_this_host_cannot_name_is_answered_cannot... (4,096-byte key between a file and an absent key answers [file, cannot, absent]; red with the arm removed), TS wrapper row (byte 3 -> 'cannot', byte 4 internal), fake row. NOT DONE (S4a-2 scope, step 1.6a is not in S4a-1's files): the mapping of 'cannot' to damaged/key with reason 'store'. The plan's N11 (three answers) and step 1.6a need the designer's amendment; S4a-2 must map 'cannot' per MC-15342.
- MC-15348 compaction. Change: rust.s4a.decisions is now {records, cases}; records are the distinct base_read byte strings (one hex line each, deduplicated), each case names its state record by index, roots as "snapId:state:plain" strings, and each command is a bare answer string or an object with only what differs (record index, stageDirs, packs/action/snapId/stagesRemoved); addReplacing answers are one comma-joined string. ts.s4a.keyCases is a map key -> platforms ("p", "w", "pw", ""). The shown summary is derived by the page from the hex (summary minus table and startedAt), so no record bytes repeat. Both suites consume every case (TS adds a row over every table record through decodeBaseRead). Size of the two s4a sections together: 696 JSON lines (was 3,313). Drift mutant (record index never written) fails s4a_vec_rust_producer_regenerates...
- E1 added the PULL_LIST_CAP+1 sides case to s4a_record_the_list_caps_hold_in_memory; mutant (sides cap removed) fails it.
- E2 removed the inaccurate `allow(dead_code)` and its comment from stage.rs; no dead-code warning from sync_folder.
- E3 modelled: the fake's locate len is the envelope length (16-byte salt + plaintext + 16-byte tag per stageChunk chunk, at least one); rows assert the lengths for 0, one chunk and one chunk + 1 bytes. Note SALT_LEN is 16 in envelope.rs.
- E5 not addressed (records only: d2 deviations 6 and 7 for N10/N8 are the designer's to amend in the plan; mutants applied through scratch edits restored by cmp/grep in this round).

## Size (git diff --shortstat: 23 files, +4,507 / -103; plus 5 untracked new files, 2,842 lines by wc -l)

| category | lines added | lines removed |
|---|---|---|
| production (Rust and TS) | 2,162 | 67 |
| hand-written tests, fake, test infra | 4,491 | 36 |
| syncVectors.json (generated) | 696 | 0 |
| total | 7,349 | 103 |

Total without the JSON: 6,653 (reviewer's earlier figure 6,307; the stage-through-planner code, the new rows and the fake additions account for the rise). MC-15347 trigger still applies (above 5,775); the session must ask the maintainer before the commit.

## Files touched this round
src-tauri/src/sync_folder/{base,pull,stage,view,tests_base,tests_pull,tests_vectors}.rs; src/ts/drive/sync/{syncNative,syncSession}.ts; src/ts/drive/sync/tests/{syncNativeFake,syncNativePull.test,syncSession.test,syncVectors.test}.ts; syncVectors.json regenerated (Rust then TS producer with SYNC_VECTORS_WRITE=1). Not touched: Agents/** apart from this report.
