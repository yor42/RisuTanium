# #1154 stage handoff: batched commit of the native import copy

Branch `claude/fix-1154` (worktree `fix-1154`), keyword `Refs #1154`: the fix lands, but its Note 9 rows (DR1 to DR3) are still owed and DR1 is the cost evidence, so the issue stays open until they pass. MC entries: `Agents/mc/fix-1154.md` (MC-8530 to MC-8533). Plan, gate verdicts and coder reports for this stage: `%TEMP%\risu-b715\fix1154\` (plan-r1.md, gate1.md, gate1-r1.md, gate2.md, s1-report.md, s2-report.md, sizing.md, grill.md).

## What changed
- `durable_write.rs`: `FsCommitFd` and three defaulted `FileOps` methods (`create_unflushed`, `open_fs_commit`, `sync_fs`). `RealOps` and every other `FileOps` user are unchanged.
- `asset_batch.rs`: `write_temp_streamed` writes a temp with or without its flush; `write_one_streamed` delegates to it with the same steps as before.
- `native_import.rs`: `ImportOps` resolves `syncfs` with `dlsym` on Android (bionic exports it from API 28). With it, a fresh target is written to a temp without a flush, one `syncfs` per 1000 files or 64 MiB (and once before `done`) commits the batch, and the batch's temps are renamed afterwards. Existing targets keep the per-file flush. A failed commit fails the job; an abort discards pending temps. Without `syncfs` the step sequence is today's.
- `native_measure.rs`: MeasuredOps times the commit under `sync` and counts `fs_syncs`; `noFileSync` keeps R4's meaning (no flush, no commit).
- No TS, locale, format or Cargo change.

## Tests
Host (Windows): `cargo test --lib native_` 199, `asset_batch` 77, `durable_write` 26, `--features measure native_measure` 11, `--features measure native_` 209; Android aarch64 and armv7 `cargo check` compile only. S1 mutants 25 of 25 killed, MU19 killed, MU20 has no host killer (DR2). Gate 2: see the PR.

## Device rows owed (not run)
- DR1: measure build, Note 9, R1a fixture (5,027 entries), default knobs. First link proof of the `dlsym` code. Record total and per-stage ms per file, `measure.totals.sync.n` (expected about 6), max sync time, API level, `stat -f -c %T /data`; compare total ms per file with R1a (4.64) and R4 (0.30). Soft target about 0.6 ms per file.
- DR2: same build, `noFileSync`: `totals.sync.n` is 0.
- DR3: release-signed APK, disposable synthetic profile: fresh import reaches `done` and assets render; re-import gives all `present`; `am force-stop` mid-copy, relaunch, re-import reaches `done` with written plus present equal to total.
- DR4 (optional): API 26/27 emulator keeps the per-file path, no SIGSYS.

## Next
Lane A merges after green CI. Then queue DR1 to DR3; close #1154 when DR1 shows the speed-up and DR3 passes.

## Leftovers
- Power-loss durability is argued, not demonstrated (DR3 covers a process kill only).
- The original phone 2 slowdown mechanism stays unexplained (findings 2026-12-04).
- A mount inside `assets` on another filesystem would escape `syncfs(base)` (Gate 1 F9, not adopted).
