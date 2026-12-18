# #410 stage handoff: S0 design (incremental sync folder)

Written 2026-12-18 for the next stage's orchestrator. Read this file, `Agents/stages/410/DESIGN.md` and the repository, not earlier transcripts (MC-3621).

## Completed

- Stage: **S0, the design PR** (Refs #410; PR number not yet known: "this PR"). Docs only. Branch `claude/fm410`, base origin/main 0ac1d2d38.
- Result: `Agents/stages/410/DESIGN.md`, the accepted design for an incremental, sealed, pack-based sync folder shared by Tauri desktops. It replaces the paused full-`.rtb` keep-last-3 design (summarised in DESIGN.md Appendix A; `Agents/stages/410/SIZING.md` is its background).
- Maintainer rulings: `Agents/mc/fm410.md`. The MC block MC-12970..MC-12979 is exhausted: MC-12970..MC-12978 belong to the paused design, and MC-12979 holds items 1-19 for sync, with **items 18 and 19 appended to MC-12979** (lane A may split the entry at fold). Any further ruling needs a new block from lane A.

## Architectural decisions (all detailed in DESIGN.md)

- Content-addressed, sealed Merkle snapshots in write-once packs (`.rtp` plus sealed `.rti`), roots with `lineage` and `supersedes` (ids, not presence), one folder key wrapped by a password typed every run. `.bin`/`.rtb` untouched (MC-175/223/774); folder is fork-only; MC-350 at the Android adoption.
- Pull: additive keys before the commit (no hold), replacing writes after one store2 commit from a device-local stage, under one `pending` record with a markers-only three-phase predicate (`committing`, `landed`, per-item pre/target oids).
- Choices (Theirs / Mine / Cancel, join, rollback, item 18 Keep mine) are recorded in `pending` before their first effect and resumed after a crash.
- v6 rules: P1 (markers decide history, digests decide change; table G1), P2 (every stop has a clear; table G2), 0.3 (re-seal once, carry the parent entry), 0.4 (`base.state` recorded before the effect), 0.5 and item 19 (`omitted` gates nothing and is named on every card), 0.6 (rule (b') carries a loser's own `supersedes`), per-root retention then GC over the kept roots (I4a, I4b).
- Gate 1 round 4 conditions C1-C6 are closed in DESIGN.md ("Gate 1 conditions closed"), including two mutants numbered in the document (M98, M99), one new G2 row (G-s) and one new test obligation.
- Stages S1-S7 (sizes, reviewers, dependencies) are in DESIGN.md section 9. Sum of the stage rows: about 11,350-14,750 lines.

## Changed files

- `Agents/mc/fm410.md` (new, untracked at the start of this stage; the maintainer rulings MC-12970..MC-12979)
- `Agents/stages/410/DESIGN.md` (new)
- `Agents/stages/410/STAGE_HANDOFF.md` (new, this file)

No application code, test, config, locale or governance file was changed.

## Test results

- None run (documentation only; CI skips `Agents/**`, so no CI-covered path imports these files).
- Gate 1: passed in round 4 as [PASS WITH CONDITIONS] (`gate1-v6-r4.md`, doctrine token [EDITORIAL], no SUBSTANTIVE finding). Conditions C1-C6 are closed in DESIGN.md text. Whether the closures satisfy the reviewer is not re-reviewed by Gate 1.
- Gate 2: see PR (an independent doc-verifier check is pending; it has not been claimed or run by the writer).
- All tests and mutants in DESIGN.md are DESIGNED, NOT DEMONSTRATED until their stage runs them.

## Unresolved issues

- Maintainer questions: none open.
- Orchestrator items before S3/S4a (S1 and S2 do not depend on them): a location survey by a native `code-searcher` of (1) the protection the `.rtb` export uses so its manifest's units are not swept during a long read; (2) the store's `req` check entry point; (3) the shared export preflight entry point; (4) whether the byte store's asset writer route replaces an existing key atomically (the native route is not traced to its finish); (5) the inlay sweep and its spare rule, starting at `src/ts/storage/store2/sweep/inlayRun.ts`.
- Stage obligations from Gate 1 are listed in DESIGN.md "Obligations carried to stages" (C1 sentinel, A-1 decision-time oids for `omittedList` refs, A-4 wrapped refusal forms, the landed-page rule, G-s row and mutant, C6 case in S4-EQ, C5 fixture details, S7 copy for item 18, left-out names and advisory A-3).
- The S7 session may ask the maintainer for PC sandbox row D13 (a real sync-client account, synthetic data).
- UNCERTAIN items (sync-client behaviour, SAF cost, the push read-protection mechanism, side hashing cost) stay labelled in DESIGN.md Premises.
- Plan-v6 stated a total of 11,450-14,900 lines; its own stage rows sum to 11,350-14,750. DESIGN.md uses the row sum (see the writer's report).

## Next stage: S1 (Folder grant and sink, Rust)

Starts only after the maintainer is asked (MC-3621, MC-3622). Size tier 2: its own short plan and Gate 1 first (designer plan, independent plan review), then implementation by one writer in its own worktree and `claude/<ticket>` branch, then independent review.

- **Scope** (DESIGN.md section 9 and "Expected files"): `.sync-folder.json` record (`{v:1, root:{kind:"path", canon, label, at} or null, deviceTag, folders:{...}}`; an unknown kind, `v>1` or unparsable file is not honoured and not rewritten except by pick or forget); the pick command with app-data refusal and the workspace-overlap flag (MC-12974); label-only replies (MC-8005, I1); forget; the process-wide record mutex and the run lock (pick and forget refused while a run holds the session); the capability deny entries for `.sync-folder*`, `sync-base-*`, `sync-cache/**` and `sync-stage/**` in `src-tauri/capabilities/desktop.json`; the `SyncSink` trait and desktop implementation (exact-name listing with sizes; dot-files and unknown top-level directories ignored; exclusive temp create; append-write; `set_len` rollback; `sync_all`; publish with no-replace, link fallback and plain-rename fallback and a declared capability; `read_range`; delete-if-size-matches; `sync_dir`; free bytes).
- **Files:** new `src-tauri/src/sync_folder/{mod.rs, record.rs, pick.rs, sink.rs, sink_desktop.rs}` (plus `session.rs` only if the run lock needs it; the rest of the module list belongs to later stages); `src-tauri/src/lib.rs` (registration); `src-tauri/capabilities/desktop.json`; `folder_fs/*` for `pub(crate)` visibility only. Tests must live in the lib crate (`#[cfg(test)]` or `tests_*.rs` declared under `mod.rs`): `rust-check.yml` runs only `cargo test --lib --locked` and one named integration target, so a new `tests/` file would not run.
- **Tests and mutants to carry:** S1-REC, S1-PATH, S1-PUB-LX, S1-PUB-FB, S1-PUB-WIN (win-local), S1-SYNCDIR, S1-RANGE, S1-ROLLBACK, S1-LIST, S1-MUTEX, S1-CAP; mutants M1, M2, M3, M50, M53.
- **Reviewer:** opus-reviewer (path secrecy, capability, persisted record). Name the changed contracts and failure scenarios in the brief.
- **Depends on:** S0 (this PR merged). The location survey above is not needed for S1.
- **Constraints to repeat in the brief:** never read signing secrets; no probes of external services; synthetic fixtures only; temp dirs under `std::env::temp_dir()` with a uuid; Windows `MoveFileExW` is checked locally at Gate 2 with the command and output recorded; preserve each file's line endings; stage only named paths.
- After S1: the S1 session writes the next `STAGE_HANDOFF.md` revision, and S2 (crypto, envelope, pack format; depends on S1) follows only after the maintainer is asked.
