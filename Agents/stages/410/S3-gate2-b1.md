[REJECT]

# Gate 2 (S3b, Rust half) - #410 stage S3 (#2582), opus-reviewer, dispatch sync3-gate2-b1

## Summary

Snapshot reviewed: worktree C:\Projects\RisuAI\.claude\worktrees\sync3, branch claude/sync3, HEAD 99dc18d68 (S3a), plus the uncommitted S3b working-tree changes under src-tauri/src (sync_folder/{session,base,view,push,pack,policy,record,slots,sink_desktop}.rs, their tests_*.rs, lib.rs, desktop_shell.rs). Spec: Agents/stages/410/PLAN-S3.md (S3b), Gate 1 r1-r3 dispositions and E3-1..E3-4 (%TEMP%\sync3-g1\gate1-r3.md), DESIGN.md D4.x, Agents/mc/sync3.md (MC-14970..MC-14972, product rulings).

Changed critical contracts: folder durability/commit order (pending -> packs -> table+record commit -> root publish -> verify -> advance), crash adoption, session/run lock and reload revocation, base-record parse/write rules. Most of these hold, and they are well defended by tests: 6 of 7 of my mutants were killed. Two substantive defects remain:
1. Above the 256 MiB limit, verify decrypts each sampled envelope whole. A large asset can exhaust memory deterministically on every Sync.
2. The E-a rule ("a newer stop writes nothing") is broken at session close. The close flush creates or rewrites the base record after a Rust newer-body stop and after page-decided stops.

## Findings

### F1 - SUBSTANTIVE - verify loads whole envelopes in the sampled path
- Classification: defect. Follow-up: fix-in-this-PR. Plan-level: yes. PLAN-S3 "Expected files" keeps envelope.rs unchanged, while step 8 / DESIGN D4.9 require "chunk-sampled for large assets". The plan cannot satisfy both; the coder flagged this as a requested envelope.rs amendment.
- Governing contract: D4.9 verify. Full decrypt when the run's new envelopes are at most 256 MiB; otherwise sampled, and chunk-sampled for large assets. It also carries the implicit bounded-memory requirement of a Note 9 class device (MC user-platform floors).
- Input/state: a push whose new envelopes exceed VERIFY_FULL_LIMIT (push.rs:1282) and include one large asset envelope, for example 1-2 GiB (OBJ_LEN_CAP is 2^31).
- Expected: sampled verification reads bounded chunks of a large envelope.
- Observed: verify_run (push.rs:1310) picks spread(leafish, 64) (push.rs:1363) and calls read_object (push.rs:1375) on each pick. read_object reads the whole span with Vec::with_capacity(len) and open_in_pack builds the full plaintext, so peak memory is about 2x the envelope. spread is deterministic and recovery re-verifies the same pending packs, so an allocation failure or abort repeats on every Sync. That is a sync softlock on low-RAM devices.
- Scope: S3b push verify and recovery present->verify. The threshold itself and the "this run's envelopes only, never the closure" rule are correct and tested (s3_verifyall rows, M69).
- Evidence: source reading (push.rs verify_run, view.rs read_object at :528 path); no test exercises a sampled envelope larger than a chunk. Reasoning, not executed (no multi-GiB fixture was run).
- Closure condition: either (a) a chunk-level open in envelope.rs that the orchestrator records as a plan amendment, with verify reading bounded ranges of sampled large envelopes, plus a test that a flipped byte in a sampled chunk fails verify and a test or assertion bounding the read size; or (b) an orchestrator-recorded amendment that states the accepted memory bound and the largest envelope verify will load whole.

### F2 - SUBSTANTIVE - E-a: a newer/stop outcome still writes the base record at session close
- Classification: defect. Follow-up: fix-in-this-PR. Plan-level: no (PLAN S3-PRECOND row and E-a are clear; the implementation misses them). Harm is low: only device-local v1 seen/bad is written. But the written record is the one a newer build must own, and the test name overclaims.
- Governing contract: PLAN-S3 E-a / S3-PRECOND. After a "newer" stop the build writes nothing (the base record stays byte-identical or absent).
- Input/state and observed, two cases:
  - (a) Folder with a damaged root and an ok root whose body has rts=2. view, then push_begin answers Newer, then session close. ViewData::newer() (view.rs:421) counts only newer indexes and RootState::Newer roots, not ok roots with rts>1 bodies. persist_view_state (session.rs:230) therefore marks seen/bad dirty, and close (session.rs:503) -> flush_base (session.rs:312) CREATES the record. Executed: scratch test x1_a_newer_body_stop_then_close_leaves_no_record FAILS (record file exists after close). Control x1_control (newer root envelope, RootState::Newer) passes.
  - (b) A stop that only the page can decide (snapshot max above the build, too-new local unit), modelled by a damaged root followed by close. Rust has no way to know the page stopped, so close flushes. Executed: x2_a_page_decided_stop_then_close_leaves_no_record FAILS (record created).
- Expected: no record write or create after any newer stop, including at close.
- Scope: session close and view state persistence. s3_precond_..._record_is_byte_identical checks bytes only before close, so its name overclaims the S3-PRECOND row.
- Closure condition: newer() (or the stop check feeding persist_view_state) treats ok roots with rts>1 bodies as newer; session close takes a discard/stop flag from the page (or an equivalent IPC) that skips the flush; tests close the session after each newer-stop kind and assert the record is byte-identical or absent. x1/x2 above pass.

### E1 - EDITORIAL - a begin with `choice` runs only precondition 1
This builds S5 semantics early (preconditions 2 and 4 are skipped). Record it as an S5 assumption or an amendment so S5 does not inherit it silently.

### E2 - EDITORIAL - decode_base doc order
The doc header says folder id is checked first. The code checks v>1 (Newer) first, which is the correct behaviour. Fix the doc.

### E3 - EDITORIAL - typo
session.rs line 16 comment: "un is held for its drop".

### E4 - EDITORIAL - trailing newline lost
tests_sink.rs and tests_slots.rs had a final newline at HEAD and now lack one; push.rs ends without one. All files are CRLF with 0 bare LF.

### E5 - EDITORIAL - `keep` prepare is unusable after any begin
Coder deviation 6: begin clears baseState, so keep answers Order. Note it for S5.

## Maintainer questions
None.

## Non-blocking improvements
- push_begin could refuse a snapId that equals base, is in verifyFailed, or already exists as a root. The TS side always mints a fresh id (syncPush.ts newSnapId).
- An in-run verify failure writes verifyFailed even when the verify's fresh view has turned newer. This is the in-run analogue of E3-1; consider stopping first.
- An old page's in-flight session_open processed after the PageLoad Started revoke can still install an idle session (holding the run lock and keys) until the next reload, because the epoch is read inside open_inner, not at IPC entry. Capturing the epoch at IPC entry narrows the window.
- The raw IPC request body Vec in sync_folder_session_open is not zeroized; only the copy in open() is (MC-698 best effort).
- Add a test for the G-B ordering (old table removed only after the advance record write). The code is correct, but mutant G-B survived.
- d1 ran mutants in place in the worktree. Indirect check: baseline tests pass in the worktree and the code I read showed no leftover mutant text.

## Contracts verified OK
By source reading plus the tests and mutants listed below:
- Pending record durable before the first pack; .rtp before .rti, then pack id appended (finish_open publish -> add_pack).
- prepare: table durable, then one record write as the commit point. advance: record write, then old table removal. next_table_gen is fresh (E3-2); E3-3 doc present.
- publish_root refused unless Prepared, while a pack or stream is open, on snap/folder mismatch, or when a verifyFailed id is missing from supersedes; sync_dir after the root; Failed is sticky.
- Verify before advance. Advance refuses a verifyFailed snap. A base naming a verifyFailed id decodes Damaged.
- Recovery runs stop_newer first (E3-1). Cleanups run only over a parsed v1 Ok record. A verify-failed pending is never re-verified. present -> verify -> advance with pending.baseState.
- Base parse: v>1 is Newer and never written; unparsable is base-damaged; flush_base writes only Ok records.
- Binding: NewlyBound/Bound/FolderChanged; a changed root `at` is refused and writes nothing.
- Run lock: OwnedRun releases on drop; slot commands answer Busy; run_on_bound_sink is the only begin_run caller (no self-deadlock); pick/forget refused while a run is held.
- Revoke on reload: idle session wiped; in-flight call ends at the next boundary; keys cleared; run released; a racing open never installs.
- Asset path guards (addressable_violation + guarded_asset_path under app_data_dir).
- PackWriter holding an Arc sink: only the put_file deref changed; pack vector tests pass (bytes unchanged).
- No `unsafe`. std::fs appears only in base.rs (app-data read_dir) and the push.rs asset File::open; none in folder-format code.

## Prior-round rebuttals
None (first Gate 2 round for S3b).

## Evidence
1. Required run, in the worktree src-tauri (shared worktree target): `cargo test --lib --locked sync_folder` -> 278 passed, 0 failed, exit 0. The only warning is the pre-existing unused import in saf_tree/key.rs. Output: %TEMP%\sync3-g2b1\cargo-test.txt.
2. Scratch copy %TEMP%\sync3-g2b1\copy (worktree src-tauri without target/gen, plus the gen android test resources and src/ts) with CARGO_TARGET_DIR=%TEMP%\sync3-g2b1\target. Baseline: 278 passed, exit 0 (copy-baseline.txt).
3. Experiments: copy\src-tauri\src\sync_folder\tests_g2b1.rs, registered only in the copy's mod.rs. `cargo test --lib --locked sync_folder::tests_g2b1` -> x1 FAILED (record created at close), x1_control passed, x2 FAILED (record created). Output: experiments.txt.
4. Mutants (mutants.ps1, log mutants.txt). Each mutant was applied in the copy, run with `cargo test --lib --locked sync_folder`, and the file restored. The baseline for this run includes the 2 expected x1/x2 failures, so a kill means more than 2 failures. The log's "COMPILE ERROR" label is a regex false positive on "error: test failed"; every run compiled.

| Mutant | Change | Result | Killed by |
|---|---|---|---|
| G-A | advance keeps verifyFailed | KILLED | tests_base s3_vfkeep; tests_push s3_vfnull, s3_crash_c, s3_vfkeep |
| G-B | old table deleted before the advance record write | SURVIVED | none (test gap, code correct) |
| G-D | verify ignores a damaged/newer new-pack index | KILLED | tests_push verify_rereads_the_index_of_every_new_pack_even_from_a_warm_cache |
| G-E | revoked lease put back idle | KILLED | tests_push a_reload_during_a_call...; tests_session s3_reload_during_an_in_flight_call...; tests_view a_reload_before_a_view... |
| G-F | good_location without the size check | KILLED | tests_view s3_dedupe_r_present_only_in_r_or_in_own_pending_packs... |
| G-H | a base naming a verifyFailed id parses ok | KILLED | tests_base a_base_naming_a_verify_failed_id_is_damaged |
| G-L | open ignores a racing reload | KILLED | tests_session s3_reload_during_an_open_never_installs_its_session |
| G-Q | bind ignores a changed root `at` | KILLED | tests_session s3_bind_a_changed_root_at_is_refused_and_writes_nothing |

5. F1 is reasoning from source, not executed. F2 is executed (x1, x2).
6. Shared target dir: I avoided the shared worktree target for mutants, so no writes went inside the repository tree. The separate target cost one full dependency rebuild of several minutes; after that each mutant run took under a minute. The cost was moderate.

## Artifacts (all outside the repository)
- C:\Users\yor42\AppData\Local\Temp\sync3-g2b1\copy\ (scratch copy, incl. src-tauri\src\sync_folder\tests_g2b1.rs and its mod.rs registration)
- C:\Users\yor42\AppData\Local\Temp\sync3-g2b1\target\ (scratch cargo target)
- C:\Users\yor42\AppData\Local\Temp\sync3-g2b1\mutants.ps1, mutants.txt
- C:\Users\yor42\AppData\Local\Temp\sync3-g2b1\cargo-test.txt, copy-baseline.txt, experiments.txt
- this file: C:\Users\yor42\AppData\Local\Temp\sync3-g2b1\result.md

No repository files were modified; no git or index operations were run.
