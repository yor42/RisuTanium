# #1131 stage handoff: plan stage (native `.bin` export writer)

Date: 2026-12-01. Session: the #1131 ticket session (plan first). Base: origin/main `2a54dcbc3` (#1033 D merged as PR #1139). Branch `claude/1131-rust-export`. PR: the plan PR (`Refs #1131`), documentation only, so CI skips it.

## Completed in this stage

- Sizing packet (`gate1/sizing.md`), grilling step (`gate1/grill.md`), designer plans r1, r2 and r3 (`PLAN-r1.md`, `PLAN-r2.md`, `PLAN.md` = r3; r3 says where r2/r1 content still binds).
- Gate 1 round 1 on r2: [REJECT], one substantive finding: the native-to-JS fallback hand-over had no fence (`gate1/gate1-report-1.md`). Senior-advisor challenge: PROCEED WITH CHANGES (`gate1/advisor-1.md`).
- Gate 1 round 2 on r3: **[EDITORIAL], plan accepted** (`gate1/gate1-report-2.md`). Round 1 finding 1 is closed. Five editorial points are carried below as checklist items for the stage A brief; the plan text is not rewritten for them (gates.md, remediation).
- Maintainer decisions MC-6330..6339 in `Agents/mc/1131.md` (all asked with AskUserQuestion on 2026-12-01).

## Architectural decisions (summary; the plan holds the detail)

- One native export job per process owns the output: a desktop path `File`; on Android (stage B) one held SAF write descriptor (MC-6332). The page keeps every prompt, omission, encode and notice; Rust copies `assets/**` file to file.
- The database is snapshot first (MC-6330, MC-6335) but written **last**, because older upstream readers stop reading at `database.risudat` (verified by Gate 1 against `4f58a12b4`). It is staged through the shared `createChunkedWriter` under `derived/export-staging/` (the #1140 request), then sealed early and unlinked (MC-6339 decision 1).
- Fallback to the JS route happens only with zero output bytes, behind the hand-over fence (MC-6331, MC-6337, Gate 1 finding 1). Later failures keep today's partial-file behaviour (MC-6333). Reload behaviour is MC-6334. The native route has its own card in its real order with 6 new en.ts keys (MC-6336; 7 locales from the translator, Korean wording the maintainer's).
- `.rtb` is untouched. No hashing (#1132). No resume record.

## Changed files (this PR)

`Agents/mc/1131.md`, `Agents/stages/1131/PLAN.md`, `PLAN-r1.md`, `PLAN-r2.md`, `STAGE_HANDOFF.md`, `gate1/{sizing,grill,gate1-report-1,gate1-report-2,advisor-1}.md`. No application code.

## Test results

None: no code. The plan's required tests (T1..), mutants and rows are listed in `PLAN.md`. T1's failure before the fix must be shown on the stage A base before implementation.

## Unresolved

- Stage A is **blocked by MC-6339 decision 2** until the measurement rows M1 (Note 9 spike: native small-file export into a held `wt` SAF descriptor on Downloads and external storage, screen off once, against today's JS export) and M2 (PC: bytes by class of a JS export of a large synthetic profile) pass, or the maintainer rules on them. Their decidable branches are in `PLAN.md`, "Pre-stage-A measurement rows". Lane A schedules them; this session ran no device or PC rows.
- Stage B starts only after stage A merges and #1033 C's Note 9 rows D1, D5 and D6 pass. Stage C starts after #1033 C merges.
- Follow-up candidate (not filed): an `assets/**` key whose basename is `database.risudat` would stop older upstream readers on both routes. Check whether such a key can exist before filing.
- #1140 (PR #1144, byte transport) is a dependency to watch: a larger shared `WRITE_CHUNK_BYTES` speeds up the page-entry phase; it does not block stage A.

## Instructions for the next stage (stage A, after M1/M2)

1. Ask the maintainer (AskUserQuestion) before starting stage A, with the M1/M2 results and the branch the plan names for them. A rate under 3x, or a failing held `wt`, needs their ruling first (MC-6339, MC-6332).
2. Use a new worktree from the then-current origin/main, rebase on #1033 C if it has merged, and serialize the `src-tauri/src/lib.rs` invoke list. Do not edit `native_import.rs` beyond what the plan names (collision with #1033 C).
3. Stage A brief = `PLAN.md` stage A plus this amendment checklist (Gate 1 round 2, `gate1/gate1-report-2.md`); the hand-back answers each item met / not met / amendment requested:
   1. Fence (c): `claimTouched()` only when Rust left a file it created or truncated (after `close` answered `released`, or an open that failed after creating the file and whose reply says `kept`). The `refused` reply carries `touched: none|removed|kept`. Add T11 cases: a pre-touch refusal and then a JS failure before the first `put` gives `untouched`; a post-create failure with `removed` gives `untouched`.
   2. Fence (b): count `bytes_written` per successful `write` return (or record the handle's `fstat` length at the failure). R9 case: partial chunk then ENOSPC is removed (`deleted`). Mutant: "count only on full `write_all`".
   3. When a stale `open` job is aborted (boot follow or `open`), clear every regular file in `derived/export-staging/` in the same step. R13: reload while the db temp exists, then the boot follow leaves no temp.
   4. Add T11(g): `seal` answers an I/O refusal with zero output bytes, so the export falls back, the db name is gone and no notice shows. R9 runs through an injected fake file system (`PathFs`/`FakeFs` pattern in `native_import.rs`), so (b1)-(b3) and M24-M26 are killed on every host (CI runs no `cargo test`). Keep Risk 5 and add the NTFS tunneling note. `take` holds the job for its whole append, and the page never overlaps a piece's staging with the previous take.
   5. The boot reply carries the token. Boot itself never aborts; the page-start follow and the step-2 rule each act on that token.
4. Gate 2 for stage A: `opus-reviewer` with the changed critical contracts save-format, durability-commit-order, persisted-read-write-gc and security-boundary (Tier 2 critical).
