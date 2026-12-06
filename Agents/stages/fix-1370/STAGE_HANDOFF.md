# #1370 stage handoff: native export robustness (single stage)

- Branch `claude/fix-1370`, one PR (Closes #1370). Tier 2; changed critical contracts: durability/commit order and persisted read/write/GC (output removal, the page export flag that gates the store2 sweep).
- Plan: designer r1, Gate 1 r1 [REJECT] (one test fixture could not reach its own assertion), designer r2, Gate 1 r2 [EDITORIAL] (amendments carried as a checklist). Gate 2 r1 (opus-reviewer) [EDITORIAL], no substantive finding.
- Maintainer decisions: MC-8390..8393 in `Agents/mc/fix-1370.md`.

## What changed
- `src-tauri/src/native_export.rs`: the post-copy section of `run_export` runs in staged `catch_unwind` steps (finish, disposal by the arm rule, handle drops), so a panic there ends `failed`/`internal`. Start goes through `start_with_spawner` / `copy_thread` / `take_work`: the copy thread takes the handles from the job under the slot guard after a successful `std::thread::Builder` spawn, so a refused spawn leaves the job `open` with its handles and the flag clear; a not-ready job is ended `failed` after its remaining handles are disposed. One `ClearWritingOnUnwind`, in `copy_thread`.
- `src-tauri/src/native_paths.rs` (new) + `native_import.rs`: the four duplicated path helpers (`MAX_PATH_BYTES`, `path_text_refusal`, `starts_with_components`, unix `clear_nonblocking`) and `under_root_by`/`ids_reach_root` are shared; each module keeps a thin `under_root` wrapper for its own error type. No behaviour change.
- `src/ts/drive/nativeExport.ts`: `pollNativeExport` retries rejected status reads up to 20 in a row (MC-8393); `settle` hands a job it cannot release to `followNativeExport(null, job, { quiet: true })`; the follow gains a quiet mode and an `open` branch that aborts the job.

## Tests
- Rust: r19a-e (post-copy panics), r20/r20b-e (spawn seam, not-ready branch), C7 tightened, native_paths P-a (all hosts) and P-b (unix, Linux CI). Pre-fix reds recorded by the implementer and re-run by Gate 2.
- TS: T-E3a-h in backuplocalExportNative.test.ts and nativeExport.test.ts.
- Gate 2 commands: cargo test --lib exit 0; five native export vitest files exit 0 (143 passed); pnpm check exit 0.

## Leftovers
- Known limitations (PR body): stale card after an L2 hand-off; about 10 s spinning card on a persistently rejected poll; no card while the quiet follow waits; the quiet follow gives up after 20 close failures with the flag set; spawn refusal and not-ready case reachable only through the seam; `ClearWritingOnUnwind` is an unreachable backstop; unix paths run only on Linux CI; inherited 15 s hidden-start poll gap and stalled-write deferral.
- Dropped with reason: Gate 2 E-2 (a test name describes only the state at settle's return; still true).
- Leftover candidates, not filed: the native import route's rejected-status handling (unverified); folder_fs `starts_with_components` (not compared).
- Device rows owed, not run: DR1 (Note 9, synthetic data: native `.bin` export to Downloads ends done with equal size, a second export right after is accepted) and PC1 (desktop release smoke, same check).

## Next stage
None. Lane A merges after green CI and the device-row disposition.
