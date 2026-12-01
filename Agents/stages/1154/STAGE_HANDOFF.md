# #1154 stage handoff: N1 prerequisites (measurement code only)

Branch `claude/1154-n1-prereq`, closing keyword `Refs #1154`. MC entries: `Agents/mc/1154-n1.md` (MC-6620, MC-6621).

## What this stage delivers
1. **Rust stage timing, behind the Cargo feature `measure`** (`src-tauri/Cargo.toml`, off by default). `src-tauri/src/native_measure.rs`:
   - Without the feature every item is an empty stand-in (`time` runs its closure, `status()` is `None`); `native_import_copy` uses `RealOps` and the status has no `measure` key.
   - With the feature, `native_import_copy` uses `MeasuredOps`, which times create (open), write, `sync_all`, `rename` and the end-of-copy directory flush (`dirSync`); `native_import.rs` times the source read (`sourceRead`) and the rest of each file's wall time is `other`. Per stage: count, total and maximum, in total and per window of 1000 written files. `create_synced` repeats the three calls of `RealOps::create_synced` one by one so they can be timed apart; every other step delegates to `RealOps`.
   - `native_import_status` adds `measure: { window, files, elapsedMs, totals, windows (the last 8 closed rows), windowsClosed }` (times in microseconds).
2. **Page side** (`src/ts/drive/nativeImport.ts`): in a MEASURE build `runNativeCopy` turns each new window row into one import-phase-ring note (`native stage w<i> files=<n> wallMs=<ms> sourceRead=<mean ms per file>(max <ms>) create=... write=... sync=... rename=... other=...`) and ends with `native stage totals files=... elapsedMs=... dirSyncMs=...`. A release build never reads the block. `util/checkReleaseDist.mjs` gained the markers `native stage w` and `native stage totals`.
3. **Generator** (`Agents/Tools/save-gen/synth-bin-gen.mjs`): `--assets N`, `--asset-bytes MIN[-MAX]` and the `assets-only` scale. `--scale assets-only --assets 150000 --asset-bytes 2048-6144` gives 150,000 additional assets of 2 to 6 KiB plus 26 other small assets (20 avatars and a few icons) and a small database; dry run: 150,026 assets, 0.573 GiB. Without the options every scale's dry run is identical to before (checked for `small` and `device` against the base).

## Not changed
`RealOps`, `write_one_streamed`, the durability and rename order, the plan, the store layout, any persisted format.

## Tests (run on this worktree)
- Host `cargo test --lib native_`: 56 pass without the feature (includes the gate row `a_normal_build_records_nothing_and_reports_no_measure_block`), 58 with `--features measure` (window rolling, status row limit, `MeasuredOps` over a real streamed write).
- `cargo check --lib --target aarch64-linux-android` with and without the feature: see the PR's final report.
- Vitest: `nativeImport.test.ts` 65 pass (5 new rows: note format, cursor, malformed block, totals, release build reads none); `synth-bin-gen.assets.test.mjs` 5 pass; the source-scan set (areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, exportMeasureRelease, nativeImportRoute, nativeImportPlan, the readFileSync-scanning files) pass.

## Instructions for the device row N1 (owed, lane A queues it)
- Build the Note 9 APK with `VITE_RISU_MEASURE=1` and the Rust feature (`tauri android build ... --features measure`; the exact flag spelling of the Tauri CLI is not proven here, so check that the first status carries a `measure` block before the run: no `native stage` notes means the feature was not built in).
- Fixture: the generator command above, outside the repo; seed 1337.
- The import phase ring holds the newest 200 notes (`IMPORT_PHASE_RING_LIMIT`). 150k files give 150 window notes plus the totals, so the early notes (native route, check) can drop off the ring on a full run; read the ring while the run is going or lower the window.
- The finding's other N1 readings (`/proc/self/stat`, `/proc/self/io`, battery temperature, `mount` and `stat -f`) and the cells M1 to M4 are not built by this stage; M1 and M3 need only the existing copy plus this timing, M2 needs the page plan key change, M4 a source-read-only mode.

## Leftovers
- Gate 2 verdict and the final Android check results are in the PR.
- The `--features measure` spelling for the Android build is unproven (above).

## Gate 2 (fresh adversarial-reviewer, native Sonnet): [EDITORIAL], 0 substantive
Report: `%TEMP%\risu-1154-gate2-report.md` (dispatch 1154-n1-gate2c). Accepted limitations: the `MeasuredOps` host test proves only that some stage time was recorded for the entry (the Timing arithmetic is tested separately); `sourceRead` is also recorded for entries that are present or refused, so its per-file mean is overstated on a resume run (not the fresh N1 import); with workers above 1 a window's per-stage counts can differ from its file count by up to workers-1 entries; the status carries the last 8 windows, enough below about 16k files/s. The typo finding is fixed.
