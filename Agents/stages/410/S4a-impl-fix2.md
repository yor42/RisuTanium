STATUS: S4a-1 Gate 2 round 2 remediation done (N1-N3 fixed, E-a/E-c done, E-b/E-d not done)

# N1 fixed
base.rs: ASSET_REF_CAP 4096 (asset refs), REF_CAP 1024 (inlay/side refs, pre.sides ids); ref_valid(kind, text), side_id_valid. Rows: tests_base (per-kind over-cap cases, at-cap acceptance incl. omitted/sides list caps), tests_pull s4a_pending_an_inlay_ref_and_a_side_id_keep_the_smaller_bound. limits carry assetRefCap and refCap; TS asserts KEY_CAP <= assetRefCap < ... refCap < assetRefCap.
# N2 fixed
tests_pull s4a_range_stage_objects_a_range_that_fails_falls_back_per_oid_and_marks_only_the_failing_location (PastEof cut + NotFound with second location).
# N3 fixed
limits.probeAnswers (absent 0, file 1, folder 2, cannot-hold 3) + TS decodeProbe test; locate case carries chunkSize, TS checks fake len equals Rust's; TS test that every record id is referenced and resolves. syncVectors.json regenerated (SYNC_VECTORS_WRITE=1).
# Editorials
E-a done: ProbeAnswer 'cannot-hold', fake cannotHold/unholdable, pull.rs module doc. E-c done (omitted/sides at-cap); gap-edge exactness left to s4_range rows. E-b (roots table) NOT done: report asks plan amendment or table; left to orchestrator. E-d: records practice; mutants this round ran on a scratch mirror outside repo; table hand-back below.
# Mutants (scratch mirror, CARGO_TARGET_DIR shared)
MA31d (one cap for all kinds) RED: tests_base member-rule row + tests_pull inlay/side row. side-id cap raised RED (same two). MA20e (failed range leaves members missing) RED: new fallback row. arm removed (io) RED: same row. M4 PROBE_CANNOT=4 RED: s2/s4a vec producer regeneration rows.
# Verification
cargo test --lib --locked sync_folder: 366 passed, 1 ignored. vitest src/ts/drive/sync: 19 files, 395 passed. pnpm check: 0 errors, 9 warnings (pre-existing tsconfig). session.rs CRLF kept.
# Checklist
N1 met; N2 met; N3 met (assetRefCap per N1 closure i); E-a met; E-b not met (no amendment requested); E-c met; E-d partly (scratch practice used; no table for fix1).
# Amendment requests: none
