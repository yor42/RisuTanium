[REJECT]

# S4a-1 Gate 2, round 2 (opus-reviewer): remediation of G2-1 on the #410 S4a native layer (#2583)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f2039e (origin/main ab25a6f20), nothing committed. The change is the uncommitted S4a-1 diff: 23 tracked files (`git diff --shortstat`: +4,507 / -103) and 5 untracked files (pull.rs, stage.rs, tests_pull.rs, tests_stage.rs, syncNativePull.test.ts; 2,842 lines). Agents/** excluded. A sha256 manifest of the 79 files under src-tauri/src/sync_folder, src/ts/drive/sync, src-tauri/src/lib.rs and src-tauri/capabilities was taken before my first run and re-checked after the last: unchanged (`sha256sum -c`: OK).
- Inputs: plan PLAN-S4a.md r10; rulings Agents/mc/sync4a.md MC-15340..MC-15348; G2-1 (S4a-gate2-1-r1.md); S4a-impl-fix1.md; S4a-mutants-1.md and S4a-mutants-1b.md. mutants-1b (11:04) postdates every source file's last write (10:43), so its survivors describe this snapshot.
- Prior findings: S1, S2 and S3 are CLOSED against their round-1 closure conditions, by source and by execution. E1-E4 are addressed; E5 is partly carried (E-d below).
- Verdict [REJECT]: three SUBSTANTIVE findings. Each is a place where the code or its tests do not meet plan r10, which was written at the same time as the remediation:
  - N1 (defect): the record keeps one ref bound of 4,096 bytes for every ref kind and for `pre.sides` ids. r10's "Persisted format" and orchestrator decision (b) keep inlay refs, side refs and side ids at 1,024. Executed: a 1,025-byte inlay ref and a 1,025-byte side id are accepted. The code is the mutant MA31d.
  - N2 (verification-gap): the staging range-failure fallback that r10's S4-RANGE row and MA20e require has no test. Executed: answering a failed staging range `missing` with no per-oid retry passes all 364 sync_folder tests. A scratch row kills that mutant and passes on the worktree.
  - N3 (verification-gap): S4a-VEC's r10 arms for the new seam values are missing: `limits.probeAnswers`, the fake's `locate` `len` parity, the unreferenced-id check and `assetRefCap`. Executed: `PROBE_CANNOT` 3 -> 4 passes all 364 Rust tests, while the TS decoder treats byte 4 as `internal`.
- None of the three is a data-loss or security failure today. By execution and reading, the code behaves safely in each case: the fallback stages correctly, byte 3 is decoded on both sides, and the looser inlay bound cannot be reached from a valid page. The defects are against the gated contract and its required rows and mutants, which a Gate 2 checks.
- Round count: this is S4a-1 Gate 2's second consecutive substantive [REJECT]. The mechanism holds. Every finding is a missing row, a missing vector arm or a plan/code mismatch, so nothing points to reconsidering the mechanism.
- Required runs (executed):
  - `cargo test --lib --locked sync_folder`: 364 passed, 1 ignored.
  - vitest over src/ts/drive/sync: 19 files, 393 passed.
  - `pnpm check`: 0 errors, 9 warnings, all in files the diff does not touch.
  - Two mutant kills re-checked: REF_CAP 1,024 and staging without coalescing.
- Size: 7,349 added lines. Production 2,162 (-67), hand-written tests and the fake 4,491 (-36), syncVectors.json 696. The two `s4a` sections together print 696 lines (rust.s4a 591, ts.s4a 105), so MC-15348's target of about 1,000 is met.

## Findings

### N1. SUBSTANTIVE: the record's ref bounds do not follow r10's per-kind bounds (one 4,096-byte bound for every ref)

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: no. The plan is coherent and the implementation diverges. The divergence arose because the plan and the code were written at the same time: base.rs 10:40, plan r10 10:43.
- Governing contract:
  - PLAN-S4a.md:644-649 ("Persisted format", frozen at S7): an asset ref is at most `KEY_CAP` (4,096); "an inlay or side ref and a `pre.sides` id at most 1,024 bytes, as before"; "`rust.s4a.limits` carries both bounds (N15)".
  - Orchestrator decision (b) as recorded, PLAN-S4a.md:1181-1182: "the record's asset-ref bound is raised to `KEY_CAP`, inlay and side refs keeping 1,024". The brief's wording is "inlay/side refs keep their own bounds if the plan states them", and r10 states them.
  - S4a-RECORD, PLAN-S4a.md:823: "an inlay ref of 1,024 bytes accepted and of 1,025 refused".
  - MA31d, PLAN-S4a.md:925: "the inlay and side ref bound raised to the asset bound (a 1,025-byte inlay ref accepted)".
  - N15, PLAN-S4a.md:440: `limits` carries `assetRefCap` and `refCap`, and TS asserts `KEY_CAP <= assetRefCap`.
- Code:
  - base.rs:62-64: `REF_CAP = 4096`, documented as the bound of "an entry of a pull pending".
  - base.rs:247-249: `ref_valid` applies it to every ref.
  - base.rs:289, :291 and :295 call `ref_valid` for `pre.sides` ids, `pre.omitted` refs and `replacing` refs, whatever their kind.
  - base.rs:465: `add_replacing` uses the same check.
  - tests_vectors.rs:890 emits `limits.refCap` only. syncVectors.test.ts:613 asserts `KEY_CAP <= refCap`.
- Input / reachable state: a `pull_add_replacing` entry or a `pull_begin` body carrying an inlay ref, a side ref or a `pre.sides` id of 1,025 to 4,096 bytes; or a stored record holding one.
- Expected (r10): `io` from `pull_add_replacing` and `bad-request` from `pull_begin`, record bytes unchanged. A stored record holding such a ref reads as `damaged`.
- Observed (executed, scratch diagnostic `g2r2_diag_inlay_and_side_refs_over_1024_bytes` appended to the mirror's tests_pull.rs):
  - `run_pull_add_replacing` over DS4 with a 1,025-byte inlay ref answers `Ok(())`.
  - `run_pull_begin` over DS3 with a 1,025-byte `pre.sides` id and a 1,025-byte inlay `omitted` ref answers `Ok(PullBeginReply { packs: 0 })`.
  - The code is MA31d, so MA31d cannot be killed. mutants-1b survivor 5 (REF-7: the sides-id check is untested) is the same gap.
- Consequence: the reader cap of a format frozen at S7 is not the one the gated plan fixes. No data is lost:
  - inlay ids with a meta key are at most 91 bytes (inlayKeys.ts, per the plan);
  - side ids come from a fixed list;
  - the 8 MiB writer bound still holds.
  The contract and its required row and mutant do not match the code.
- Affected scope: base.rs `Pending::valid` and `add_replacing`, tests_base.rs and tests_pull.rs (the S4a-RECORD arms), tests_vectors.rs and syncVectors.test.ts (`limits`), and the committed syncVectors.json.
- Closure condition, either of:
  - (i) The code applies r10: asset refs at `KEY_CAP` and inlay refs, side refs and `pre.sides` ids at 1,024, with:
    - S4a-RECORD's inlay 1,024/1,025 arms and a side-id arm, through `pull_add_replacing`, `pull_begin` and the reader;
    - `limits` carrying `assetRefCap` and `refCap`;
    - TS asserting `KEY_CAP <= assetRefCap`;
    - MA31d shown red.
  - (ii) The orchestrator records a plan amendment (r11) that adopts the single 4,096-byte bound for every ref kind and side id, and updates "Persisted format", N13, N15, S4a-RECORD, MA31d and decision (b) to match, with a side-id case added to the record row.
  This is a plan-versus-code choice within decision (b), the orchestrator's routing. It is not a maintainer question.

### N2. SUBSTANTIVE: the staging range-failure fallback is untested (S4-RANGE staging fallback arm; MA20e survives)

- Classification: verification-gap. Follow-up class: fix-in-this-PR. Plan-level: no.
- Governing contract (MC-3767 list: range reads of untrusted folder data):
  - "Reads coalesced per pack", PLAN-S4a.md:347-355: "every member of a range whose read fails, takes the per-oid every-location loop ... the range failure alone adds nothing".
  - S4-RANGE staging arms, PLAN-S4a.md:829: "a failing range falls back per oid, stages the others, and adds only the failing location to `bad`".
  - MA20 (e), PLAN-S4a.md:914: "a staging range failure adds to `bad`, or answers `missing` or `damaged` without the per-oid loop", to be killed by S4-RANGE's staging fallback arm.
  - The Mutants footer, PLAN-S4a.md:1003-1005: "A survivor needs a written equivalence argument".
- Code (correct by reading and by execution): pull.rs:242-249 sends the members of a range whose read fails `NotFound` or `PastEof` to `again`, and pull.rs:266-295 re-stages them per oid from every location.
- Reachable state: a pack truncated between the view and `stage_objects` (a partial cloud-sync upload, or a pack that is being replaced) or removed, while some of the range's members still lie before the cut or have another location.
- Expected: a regression of that arm fails a test.
- Observed (executed, on a scratch mirror):
  - Mutant M3 replaces the arm's `again` marking with nothing, so the members stay `missing` with no per-oid retry. All 364 sync_folder tests still pass (log M3.txt). mutants-1b reports the same for this variant (its MA19-e) and for the arm removed, which turns the request into `io` (its MA19-d).
  - My scratch row `g2r2_diag_a_staging_range_that_fails_falls_back_per_oid_and_marks_only_the_failing_object` covers three objects in one MemSink pack, cut inside the third. It passes on the worktree: statuses `[0, 0, 2]`, with only the third oid in `bad` (log baseline.txt). It fails under M3: statuses `[1, 1, 1]` and `bad` empty (log M3d.txt).
  - The flipped-object row (tests_pull.rs `s4a_stage_objects_answers_damaged_for_a_flipped_object...`) covers only a member failing inside a range that was read, not a failed range read.
- Predicted outcome of an undetected regression: in S4a-2, a pack whose tail was cut answers `missing` for every member of its range, or `io` for the whole request. Objects that are intact or available elsewhere would stop the pull `missing` or `io` on every run.
- Affected scope: `stage_all` (pull.rs) and tests_pull.rs.
- Closure condition: a recording-sink row over `stage_all` or `run_stage_objects`, in which a range read fails `PastEof` (pack cut inside its last member) and one fails `NotFound` (pack removed, another location present). It asserts the others are staged, only the failing location is added to `bad`, and nothing comes back as a request-level `io`. M3 (missing without the per-oid loop) and "arm removed" (`io`) are both shown red.

### N3. SUBSTANTIVE: S4a-VEC's r10 arms for the remediation's new seam values are missing (probe byte 3 unpinned across languages)

- Classification: verification-gap. Follow-up class: fix-in-this-PR. Plan-level: no.
- Governing contract (PR1, PLAN-S4a.md:39-44: every seam behaviour has a shared case that both suites run; MC-3767 list: vector parity):
  - N11, PLAN-S4a.md:436: shared case `rust.s4a.limits.probeAnswers`, "the four byte values, host-independent".
  - N7, PLAN-S4a.md:432: "`rust.s4a.replies.locate` (with the writer's `chunkSize`; TS asserts the fake's `len` equals Rust's for every ok entry at that chunk size)".
  - Layout, PLAN-S4a.md:415-416: "Both consumers resolve every id and fail on an unresolved or an unreferenced one".
  - S4a-VEC r10, PLAN-S4a.md:824: "every id resolves, none is unreferenced ...; the fake's `locate` `len` equals Rust's ...; `KEY_CAP <= limits.assetRefCap`; `limits.probeAnswers` equal the wrapper's decoding".
- Observed (source):
  - The committed `rust.s4a.limits` is `{keyCap, maxRequestOids, probeBodyCap, refCap}` (tests_vectors.rs:890). There is no `probeAnswers` and no `assetRefCap`.
  - `replies.locate` carries no `chunkSize`, and no consumer compares `FakeSyncNative.locate`'s `len` with Rust's. The fake's own rows compare it only with a hand-written formula (syncNativePull.test.ts:420-427).
  - The TS consumer reads every record (syncVectors.test.ts:805-811) but never asserts that each is referenced by a case.
- Observed (executed): mutant M4, `PROBE_CANNOT` 3 -> 4 (pull.rs:48), passes all 364 sync_folder tests (log M4.txt). mutants-1b reports the same (ENAMETOOLONG-e). The TS decoder maps 3 to `cannot` and anything above 3 to `internal` (syncNative.ts:605-613). The only Rust row on the value compares against the constant itself (tests_pull.rs:829).
- Predicted outcome of an undetected one-sided change: every key the host cannot name would stop the pull `internal`, not take the MC-15342 named `damaged`/`key` stop that orchestrator reading 4 requires (PLAN-S4a.md:1176-1179). Neither suite would fail.
- Affected scope: tests_vectors.rs (the producer), syncVectors.test.ts (the consumer) and the committed JSON.
- Closure condition:
  - `rust.s4a.limits` carries `probeAnswers` (absent 0, file 1, folder 2, cannot 3), and the TS consumer asserts `decodeProbe` over those bytes gives the four answers. M4 is shown red.
  - `replies.locate` carries the writer's `chunkSize`, and the TS consumer asserts that the fake, set to that chunk size and planted with each ok entry's plaintext length, answers Rust's `len`.
  - The TS consumer fails on an unreferenced record id.
  - `assetRefCap` (or the single bound, per N1's closure) is asserted as N15 states.

### E-a. EDITORIAL: names of the fourth probe answer differ from r10

- The code uses `'cannot'` (syncNative.ts:250, :605) and `FolderModel.cannotName` / `unnameable` (syncNativeFake.ts:194-201).
- r10 uses `cannot-hold` and the fake's `unholdable` set (N11, PLAN-S4a.md:436; S4a-REPLY :834; S4a-KEYFOLDER :859).
- S4a-2 will build step 1.6a rule 5 and MA105 on one of these names, so align them before then (PR3).
- pull.rs's module doc (pull.rs:12-13) still lists only "a folder, any other entry or nothing". It should name the fourth answer.

### E-b. EDITORIAL: the compacted vectors repeat the roots in each case

- The plan's Layout (PLAN-S4a.md:409-414) gives `rust.s4a.decisions` "a `roots` table (each distinct root once, keyed by snapId)".
- The committed cases instead repeat each root inline as `snapId:state:plainHex`. The root `aaaa…` (424 hex characters) appears in 10 of the 13 cases.
- MC-15348's line target is met (696 lines), and the rule "no repeated record bytes" holds for the records table, which holds 14 distinct records.
- Either add the roots table or amend Layout to say roots are inline.

### E-c. EDITORIAL: boundary arms the r10 rows name but the tests leave approximate

- S4a-RECORD (PLAN-S4a.md:823) asks for `replacing`, `pre.omitted` and `pre.sides` "at `PULL_LIST_CAP` accepted and one more refused". tests_base.rs:619-634 accepts the cap only for `replacing`, so the at-cap acceptance of `omitted` and `sides` is unasserted (mutants-1b survivor 6).
- S4-RANGE's staging arm asks for "a gap of exactly 1 MiB merges and 1 MiB + 1 does not". tests_pull.rs:971-1003 uses gaps of about 1 MiB - 728 and 1 MiB + 4,288. The exact edge is pinned for the shared planner by the S3-era `s4_range_*` rows (mutants-1b: "gap edge `<`" killed), so this is a wording or precision point.

### E-d. EDITORIAL: workflow records

- The mutant practice is still not met. r10's Mutants footer (PLAN-S4a.md:1003-1005) says mutants run "on a scratch copy outside the repository, never by swapping the repository's working files". mutants-1b edited the repository's working tree and copied files back. It records an incident: an aborted run left view.rs mutated until all 74 files were restored from backup and their hashes checked.
  - There is no lasting effect that I can see: `git diff --shortstat` matches the hand-back, and my manifest is unchanged across my runs.
  - It is the practice that G2-1 E5 named.
- The S4a-impl-fix1.md hand-back is a per-finding narrative, not MC-329's met / not met / amendment-requested table (r10 Open items, PLAN-S4a.md:1366).
- mutants-1b lists 36 survivors without written equivalence arguments for the ones in plan ids (the footer's rule). N1-N3 cover the plan-id survivors (MA20e, MA31d, the vector arms). The rest are under Non-blocking improvements.

## Prior-round findings: closure check

| G2-1 finding | status | evidence |
|---|---|---|
| S1 (`COMMANDS`, `pnpm check`) | CLOSED | syncSession.ts:35-40 lists the nine commands. `pnpm check` exits 0 with `0 ERRORS 9 WARNINGS` (executed, check.txt). The syncSession.test.ts row "the pull commands are serialized with the rest" checks a wrapper per command and a `locate` call reaching the native. r10 moves syncSession.ts into S4a-1's write set (PLAN-S4a.md:602-606). |
| S2 (ref bound against `KEY_CAP`) | CLOSED against its round-1 condition (i) | base.rs:64 `REF_CAP = 4096`. tests_pull.rs:420-452 accepts a 4,096-byte asset ref in `replacing` (DS4) and `pre.omitted` (DS3), reads both back, and refuses 4,097 (`io`, `bad-request`). `limits.refCap` is in the vectors, with the TS assertion `KEY_CAP <= refCap`. The `io` docs name the refusal (base.rs:453-456, pull.rs:140-143). My mutant M1 (`REF_CAP` back to 1,024, the round-1 value) is killed by that row (its `REF_CAP >= KEY_CAP` assertion at tests_pull.rs:423) and by the two vector producer rows. r10's further per-kind split is N1. |
| S3 (staging through the planner) | CLOSED against its round-1 condition | pull.rs:205-297 plans the first non-bad location of each oid with `plan_ranges` and reads each range once (`read_at`, made `pub(crate)` in view.rs). Each member is staged out of the range bytes chunk by chunk through `stage_envelope` (stage.rs:183-200), with every chunk authenticated under the oid-bound key and the oid hashed (stage.rs:202-236). A range above `RANGE_MAX` is staged alone by the streaming per-chunk read. A failed range or member is retried per oid, with `bad` last. My mutant M2 (every range sent to the per-oid loop) is killed by `s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge` (M2.txt). The fallback works when executed (my diagnostic row), but no repository row covers it: N2. |
| E1 (`pre.sides` list cap) | CLOSED | tests_base.rs:631-633 has the over-cap sides case. mutants-1b: the sides-cap removal is killed. |
| E2 (stage.rs header and `allow(dead_code)`) | CLOSED | The attribute and its comment are gone (stage.rs:1-20). cargo reports 4 warnings, none in sync_folder (cargo-sync.txt). |
| E3 (fake `locate.len`) | CLOSED, modelled | syncNativeFake.ts:709-711 computes 16 + plainLen + 16 per `stageChunk` chunk, at least one, matching `obj_len` (envelope.rs:106-118). A row checks the 0, one-chunk and one-chunk-plus-one lengths (syncNativePull.test.ts:420-427). The Rust-parity vector arm is missing: N3. |
| E4 (probe on ENAMETOOLONG) | CLOSED for S4a-1 | `probe_of` answers `PROBE_CANNOT` (3) for `io::ErrorKind::InvalidFilename` per key and `io` for any other error (pull.rs:419-427). The Linux row `s4a_probe_a_key_whose_path_this_host_cannot_name...` answers `[file, cannot, absent]` and passed in my run. The TS wrapper decodes 3 and treats 4 as internal. The mapping to `damaged`/`key` with reason `store` is S4a-2's (MA105, commit 2; PLAN-S4a.md:625), so not a gap here. The std mapping on Windows stays INFERRED, as the plan says. No rust-src component is installed, so I did not open std's `decode_error_kind`; the Linux behaviour is executed. CI uses `dtolnay/rust-toolchain@stable`, and `InvalidFilename` is stable there. |
| E5 (records) | PARTLY CARRIED | r10 states d2's deviations 6 and 7 in N10 and N8, and the Mutants footer states the scratch-copy rule. The practice itself and the hand-back table carry to E-d. |

## Rebuttals from the previous round

None. S4a-impl-fix1.md addresses every G2-1 finding and rebuts none. Its "E5 not addressed (records only)" is a deferral, not a rebuttal.

## Maintainer questions

None.

- Size: MC-15348 decided the size ask for S4a-1 and said the PR continues once the vectors are compacted below about 1,000 lines. They are at 696.
- The hand-written lines grew from 6,307 to 6,653. G2-1 MQ1 said the remediation would add lines, and the maintainer had that when ruling.
- N1 is a choice within orchestrator decision (b), not a product question.

## Non-blocking improvements (advisory)

- A1. MA82 variant (executed, survives 393/393): with `probeKeyViolation` counting UTF-16 code units instead of UTF-8 bytes, every test still passes (ts-MA82c.txt), because the 4,096/4,097 rows are ASCII.
  - The code is correct (`utf8ByteLength`, syncNative.ts:634).
  - Benefit: a Hangul or other multibyte key of 4,096 UTF-8 bytes (and one of 4,097) in `ts.s4a.keyCases` would pin the byte unit on both sides. Asset names in this user base are often non-ASCII.
  - Cost: one producer key and its committed line.
- A2. Probe error-kind mapping (mutants-1b ENAMETOOLONG-d): nothing pins that any error other than `NotFound`, `NotADirectory` and `InvalidFilename` stays `io` for the request. A small pure `answer_of(io::ErrorKind)` seam would pin the mapping without platform-bound fixtures. As things stand, a `PermissionDenied` mapped to `cannot` would name a key "this PC cannot store" instead of stopping `io`.
- A3. Revocation between staging ranges (mutants-1b MA19-j): removing the per-range `revoked()` check is not fully equivalent. After a revocation, `stage_envelope` would still create the stage directory and a temp (header and salt) before `copy_chunks` sees the flag and removes the temp, leaving an empty directory for N9. A row that revokes before a two-range request and asserts `session-gone` with no stage directory would pin it.
- A4. TS decoder edges (mutants-1b MA21-g, MA21-i): a `[1, 0xff]` `stage_read` reply and a `locate` length above 2^53 are refused `internal` by the code but asserted by no row.
- A5. Consumer non-vacuity (mutants-1b 8 and 9): the consumers' per-family loops can be emptied without a failure. Asserting the consumed count per family against the committed section would make S4a-VEC fail on a skipped family. This is outside N3's id check.
- A6. G2-1 A1 to A4 (decoded-value assertions in the Rust `ts.s4a` consumer; stage parent-directory flush; one object-key derivation; stages of folders no longer bound) are still open as listed in r10 Open items.

## Contracts checked for the remediation (MC-3767), with their failure scenarios

- **Persisted record bound.**
  - Failure scenario: a key rule 1 admits cannot be recorded, or the reader admits refs the format excludes.
  - The asset-ref half holds: executed by the existing row and by M1.
  - The per-kind half does not: N1.
  - Writer and reader still share the 8 MiB bound. `add_replacing` checks the identical/conflict lookup before the shape refusal, so a refused entry never shadows a held one (base.rs:457-470).
- **Probe security boundary.**
  - Failure scenario: a page key reaches a path outside `assets/`, or the reply leaks a path.
  - Unchanged:
    - `parse_probe_keys` checks the body cap, `KEY_CAP` on the raw length and the key count before decoding;
    - every key passes `asset_path` before any `symlink_metadata` (pull.rs:400-440);
    - the reply is one byte per key.
  - The new answer 3 carries no path or OS message.
  - The refusal rows still pass (cargo-sync.txt).
- **Range reads of untrusted folder data (staging).**
  - Failure scenario: a lying index entry or a truncated pack makes the stage hold unverified bytes, or marks good locations bad.
  - Every member is staged from range bytes only after each chunk opens under the key derived from a header that includes the oid, and only once the plaintext hashes to the oid (constant-time compare, stage.rs:231-234).
  - A slice outside the range answers `Damaged` and goes to the per-oid retry (pull.rs:253-257).
  - Range plans with duplicate oids cannot underflow: spans are sorted, and `reach >= current.end >= current.start` (view.rs:531-549).
  - Memory: one range (at most 16 MiB) plus a chunk copy and its open buffer, as the streaming path. A range above `RANGE_MAX` is always a single object, and it is streamed.
  - The fallback holds by execution. Its row is missing: N2.
- **Vector parity (MC-15348 compaction).**
  - Failure scenario: a one-sided drift passes both suites, or the compaction drops coverage.
  - Decoded the committed `rust.s4a.decisions` with Python: 14 distinct records and 13 cases, DS1-DS13, each command an answer string or a delta.
  - The answers match the plan's DS table: DS4 `pull-pending` throughout, `ok,ok,internal` and drop ok; DS7 `pullBegin` packs 1, recover absent with packs 1; DS8 `order` and present; DS9 packs 2 and verify-failed; DS10 `needs-choice`; DS11 `newer` throughout; DS12 `base-damaged` throughout; DS13 begin ok with stages `[]`, recover `stagesRemoved` 1; no `pullBegin` on DS1 or DS6.
  - The TS consumer loads each case into the fake and compares the answer, the record without `startedAt` and `table`, and the stage directories (syncVectors.test.ts:835-900). It passes.
  - The ts section regenerates equal to the committed file, `s4a` included (syncVectors.test.ts:415-429).
  - Gaps: N3 and E-b.
- **Session serialization (S1).**
  - Failure scenario: a pull command bypasses `serialNative`.
  - The `Record<keyof SyncSessionNative, true>` type now type-checks (`pnpm check` 0 errors), and the new row checks each wrapper.
- **Comments, types and line endings.**
  - No added comment cites history or a repository line number (scan of all 7,349 added lines; the one "no longer" in pull.rs:142 describes a state).
  - No new lazy `any` or `unknown`.
  - Line endings: every touched file keeps its convention. session.rs is CRLF and its CR count follows its line count (711 CR for 710 lines); every other file has 0 CR.

## Evidence

All commands ran on this Linux host (rustc 1.99.1), on the snapshot above. Logs are under
/tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r2/.

1. `cd src-tauri && cargo test --lib --locked sync_folder` (worktree)
   - Result: `test result: ok. 364 passed; 0 failed; 1 ignored` (D-PROBECOST), exit 0.
   - Four warnings, in saf_tree/key.rs, streamed_fetch.rs (2) and login_launch.rs; none in sync_folder.
   - The Linux cannot-hold row ran and passed.
   - Log: cargo-sync.txt.
2. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync` (worktree)
   - Result: 19 files, 393 tests passed, exit 0.
   - Log: vitest-sync.txt.
3. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` (worktree)
   - Result: `COMPLETED 12378 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0.
   - The warnings are tsconfig "would overwrite input file" warnings, outside the diff.
   - Log: check.txt.
4. Mutants and diagnostics, executed on a scratch mirror.
   - Mirror setup: `mirror/` holds src-tauri without `target`, plus the gen/android test resources the crate's tests read, src, the root configs and patches, with node_modules symlinked. It was compared with `diff -rq` against the worktree's sync_folder before and after the runs: equal.
   - Rust: `CARGO_TARGET_DIR=<worktree>/src-tauri/target cargo test --lib --locked <filter>`, script tools/mut.py, exact-string edits (count 1 asserted), restored from a pristine copy after each run.

   | id | edit | run | result |
   |---|---|---|---|
   | baseline | the two scratch diagnostic rows appended to tests_pull.rs | `g2r2_diag` | 2 passed. Fallback statuses `[0, 0, 2]`, only the cut object in `bad`. Inlay ref 1,025 `Ok(())`. `pull_begin` with a 1,025-byte side id and inlay omitted ref `Ok(packs 0)` (baseline.txt) |
   | M1 (MA31b; S2's pre-fix value) | `REF_CAP = 1024` | sync_folder | KILLED: 3 failed, `s4a_pending_an_asset_ref_of_any_length_rule_1_admits...` (tests_pull.rs:423), `s4a_vec_rust_producer_regenerates...`, `s2_vec_rust_producer_regenerates...` (M1.txt) |
   | M2 (MA19h) | every staging range sent to the per-oid loop | sync_folder | KILLED: `s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range...` (tests_pull.rs:994) (M2.txt) |
   | M3 (MA20e) | a failed staging range leaves its members `missing`, no per-oid loop | sync_folder | SURVIVED: 364 passed (M3.txt) |
   | M3d | M3 plus the scratch fallback row | `g2r2_diag` | KILLED by the scratch row: statuses `[1, 1, 1]`, `bad` empty (M3d.txt) |
   | M4 | `PROBE_CANNOT = 4` | sync_folder | SURVIVED: 364 passed (M4.txt) |
   | MA82 variant (TS) | `probeKeyViolation` uses `key.length` | vitest src/ts/drive/sync in the mirror | SURVIVED: 393 passed (ts-MA82c.txt); file restored and `cmp`-equal to the worktree |

   - In every Rust run, the line `tests_record::s1_mutex_a_run_refuses_pick_and_forget...` "panicked" is that test's expected panic. It is not among the failures.
5. Committed syncVectors.json, decoded with Python:
   - `rust.s4a` keys: decisions, folderCases, limits, replies. `limits` = `{keyCap 4096, maxRequestOids 65536, probeBodyCap 4194304, refCap 4096}`.
   - decisions: `records` holds 14 hex strings, `cases` holds 13.
   - `ts.s4a.keyCases` holds 60 keys; `ts.s4a.limits` = `{keyCap, probeBodyCap, pullOidBatch}`.
   - Printed section lengths: rust.s4a 591 lines (from line 449), ts.s4a 105 (from line 1586), 696 in total.
6. Size:
   - `git diff --numstat`, split by path. Tests are tests_*.rs, /tests/ and test_mem_sink.rs; syncVectors.json is counted on its own.
     - Tracked files: production +1,249/-67, tests +2,562/-36, JSON +696.
   - `wc -l` of the new files: production pull.rs 589 and stage.rs 324 (913); tests tests_pull.rs 1,028, tests_stage.rs 422 and syncNativePull.test.ts 479 (1,929).
   - Totals: production 2,162, tests 4,491, JSON 696, all 7,349.
7. Reproducer status for r10's rows:
   - S4a-RECORD 4,096-byte arms: the row fails under the round-1 bound (M1). It fails at its constant assertion first. Its command arms' own pre-fix failures remain G2-1 Evidence 7's scratch run.
   - S4-RANGE staging coalescing: DEMONSTRATED by M2, which is the round-1 behaviour of one read per object and per chunk.
   - S4a-PROBE cannot-hold arm: mutants-1b reports it red with the arm removed. I did not re-run that.
8. Line endings: CR counts at HEAD and now for every tracked file, and the CR count of every new file (all 0).

## Artifacts (all outside the repository)

- /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2r2/ holds:
  - tree-before.sha256 (the 79 reviewed files; re-checked OK);
  - logs: cargo-sync.txt, vitest-sync.txt, check.txt, baseline.txt, M1.txt, M2.txt, M3.txt, M3d.txt, M4.txt, mutants.out, ts-MA82c.txt;
  - all-added.txt (the comment scan input);
  - scripts: tools/mut.py, tools/diag_tests.rs;
  - mirror/ (the scratch copy) and pristine-sync_folder/;
  - syncNative.ts.orig (the TS mutant's backup).
- Build cache: the mirror crate was built with `CARGO_TARGET_DIR` set to the worktree's gitignored `src-tauri/target`, which the required `cargo test` also writes.
- No tracked file, index or snapshot was written. The only repository file written is this report. The Write tool's hook failed, so it was written with a Bash heredoc, as the brief allows.
