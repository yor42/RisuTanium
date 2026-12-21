# STAGE_HANDOFF: #2503 F1 (native `.rtb` restore copy job, Rust module)

Next stages: #2504 F2 (Kotlin/JNI wake lock and notification), #2505 F3 (page route), #2506 F4 (sealed key and deflated entries), #2507 F5 (device rows). Refs #2396, #2111, #2462, #2150. Base `0684f1aa6`. Start the next stage only after the maintainer is asked (MC-3621, MC-3622).

## What F1 delivered

- `src-tauri/src/native_rtb_restore.rs` (new, about 3,550 lines of which about 2,000 are tests; the ticket estimate was 1,200 to 1,800, exceeded because the Gate 1 revisions added the shared claim, plan-completeness checks, panic and abort rows).
- Wiring: `lib.rs` (mod, six commands, sweep hold uses `asset_jobs_held()`), `native_export.rs` (two `import_held` sites), `rtb_native.rs` (`Ctx::live`; `pub(crate)` on three fixture builders), `native_import.rs` (exactly four lines: `refuse_while_restoring()` in `native_import_open_uri` and `native_import_open_path`, `with_import_claim` around `start_copy` in both cfg variants of `native_import_copy`).
- Not done on purpose: the `rust-check.yml` path entry for golden 5 (a `.github` path; the PR touches `src-tauri/**` so CI runs anyway).

## Interface (canonical text: `PLAN.md` section "Interface for F2..F4"; code is the source of truth)

Commands: `native_rtb_restore_open_uri(uri, expectedSize)`, `_plan(job, entries)`, `_start(job, expect{items,bytes}, workers?)`, `_status(job?, invalidFrom?)`, `_abort(job)`, `_close(job)`. Status JSON, errors, cause mapping table, abort and busy rules, F3 carried rules 1 to 8 and the F4 plug-in (`unseal` while `opened`, decrypting `RestoreSource`, key dropped at terminal, close or replace) are in `PLAN.md`. Wording: stable unless a later stage finds a defect; an amendment is a targeted Rust remediation under `opus-reviewer`.

F2 reads `native_rtb_restore::copied_bytes()` (>= 0 exactly while `copying`; counts body bytes read and checked, before each piece is written) as the third `nativeJobBytes` term; `planned_bytes()` gives the notification percent (MC-14293).

## Gates and evidence

- MC-778 grilling: MC-14400..14403 (`Agents/mc/nativerestore1.md`). Scope cuts MC-14404..14406 with follow-ups #2521, #2522, #2523.
- Gate 1: round 1 REJECT (zero-size entry skipped the CRC; M9 unkillable; 9 editorial), senior-advisor "proceed with named changes" (plan completeness, shared exclusion with native import, `idleMs`), round 2 EDITORIAL (E1..E8 applied).
- Implementation by `sonnet-coder` in three steps, then a mutant sweep: every plan mutant killed except M4 (equivalent); M24 survived once and `nr_busy1` was tightened.
- Gate 2 (`opus-reviewer`, xhigh): EDITORIAL, 0 substantive; its three editorial items are fixed (claim doc wording on a failed thread spawn, counter doc wording, records).
- Host tests: `cargo test --lib native_rtb_restore` 61 passed, 1 ignored (diagnostic); neighbours `native_import`, `asset_batch`, `native_export`, `rtb_native`, `app_fs`, `store2_gate`, `durable_write`, `native_asset` green; `cargo check --lib`, `--all-targets`, `--features measure` clean.

## Limitations and unresolved

- A provider fd that blocks inside a read cannot be aborted (MC-14405, #2522); `idleMs` makes it visible.
- Per-file fsync (no batched commit), #2521.
- Hidden speed on an `.rtb` workload and grant lifetime over hours are UNMEASURED; F5 rows (#2507).
- F1 has no caller; nothing is user-visible until F3.
