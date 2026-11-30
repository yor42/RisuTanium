# #1089: files left in `assets/` after a force-stop in the middle of the native copy (2026-12-01)

Read-only investigation. Refs #1089, refs #1033 (stage B), DQ-R9 row D6 (`Agents/Findings-2026-11-30-device-run-dq-r9.md`). No application code, test or locale was changed. Snapshot: origin/main `f25d9ed78`, clean worktree; every `file:line` below is at that commit and was read in source (no execution, no device). Evidence labels: VERIFIED = lines read by the session itself; INFERRED = reasoned from the lines, not observed. The session's investigator report was an input; the claims that decide the answers were re-read by the session. CI note: this PR touches only `Agents/**`, which CI skips; no CI-covered file imports these two files.

## Answer in one paragraph

The 162 files are complete, final-named assets, not partial files. The native copy writes each entry to a temp file in the same directory, syncs it, and only then renames it to the final name, so a final-named file never holds a partial body. No data is lost and no state is wrong: the copy runs before the database commit, so the database stayed as it was (D6 observed this). The cost is wasted space, up to the whole planned asset size of the killed backup (1.46 GiB for the spike fixture). The existing unused-file sweep already treats such files as unreferenced and removes them (the Settings button at once after a confirm; the automatic pass after 24 h and two passes), and a re-run of the same backup reuses them as `present` when the page could compare them. No format, GC contract or MC-350 change is needed for correctness; whether to add a report or an earlier sweep is a product decision.

## Q1. What an interrupted copy leaves, and why 0 tmp were seen

- Target path: `prepare_put(base, "assets/" + the backup entry's name)`. The key is built in `src/ts/drive/nativeImportPlan.ts:90` and used by Rust at `src-tauri/src/native_import.rs:857`. Rust computes no hash: the on-disk name is the entry's name. Upstream names assets by content hash (64 hex), so the files are content-named by upstream convention, not by anything this code enforces (INFERRED).
- Write path, `write_one_streamed` (`src-tauri/src/asset_batch.rs:299-359`, VERIFIED): temp name `risu-write-<16 hex>.tmp` in the target's directory; a body of at most one piece (1 MiB, `native_import.rs:39`) is created and synced in one open (`create_synced`); a larger body is `create_empty`, appended piece by piece, then `sync_file`; only then `rename_with_retry(temp, target)`. A failure removes the call's own temp. So a kill leaves (a) every fully renamed file and (b) at most one `risu-write-*.tmp` per worker holding a partial body (one worker by default, `nativeImport.ts:77`; the stage A handoff gives the Rust clamp 1..=4 and MC-5610, `Agents/stages/1033/STAGE_HANDOFF.md`). A partial final-named file cannot occur.
- Why no `.tmp` after relaunch: two causes, both compatible with the source, and the device note cannot tell them apart (INFERRED).
  1. The kill landed between two files. With about 5 to 7 ms per file, a tmp exists for a fraction of each file's time.
  2. The relaunched process removes old temps at start. `StartupSweep` is spawned in `setup` (`src-tauri/src/lib.rs:683-697`), walks the base and the ten `STARTUP_SWEEP_DIRECTORIES`, which include `assets` (`src-tauri/src/app_fs.rs:75-76`), and removes every temp strictly older than process start minus 2 s (`app_fs.rs:78-87, 276-285`; VERIFIED). The killed process's temp is older than that, so it is removed. This is the likelier cause, because it explains the 0 even if the kill landed inside a write.
  - Settling observation for a later device run: after `am force-stop` and before relaunch, list `assets/` for `risu-write-*.tmp` (not done in DQ-R9).
- Directory durability: directory entries are flushed once at the end of the copy (`native_import.rs:914-930`, called at `:973`), not per file. A process kill keeps the OS state; a power loss could drop recent renames. That affects only whether orphans survive, not their validity.

## Q2. Can the next boot, import, sweep or re-run read, reuse, overwrite or double-count them

- Next boot: no recovery card. The Rust job slot is a process static (`native_import.rs:282-287`), empty in a new process; `nativeImportAtBoot` returns at `status.state === 'none'` (`src/ts/drive/nativeImport.ts:669-694`, VERIFIED). The reattach card exists only for a page reload inside the same process (D5). The page has no persisted marker of an import in flight (no store key found in the files read; INFERRED).
- Re-run of the same backup: per planned asset, `compare` is true only when the page judge observed the key and the listed size equals the entry length (`nativeImportPlan.ts:96`). With `compare`, Rust reads the existing file and compares byte for byte (`matches_existing`, `native_import.rs:777-823`); an identical file is counted `present` and not rewritten (`:871-877`, VERIFIED). Any doubt (different length or byte, not a regular file, read error) rewrites it by temp and rename, replacing it atomically. Without `compare` the file is always rewritten. So orphans are reused as `present` or overwritten with the same bytes; `written + present + invalid` equal the planned entries, so an orphan is never counted twice. The D5 second pick (`present 17070`) is this path.
- Same name with different bytes: content-hash names make equal names equal bytes. A backup with a literal, non-hash asset name that an existing profile also uses would replace that file before the commit. This was not tested here (UNCERTAIN, INFERRED).
- Existing unused-file sweep (store2 maintenance): an "orphan" is a name in the `assets/` listing that the closure keep-set over `{current}`, retained restore points and pins does not hold, and that the current page did not write and the resident database does not refer to (`src/ts/storage/store2/sweep/run.ts:21-61`; keep-set in `sweep/keepSet.ts`; header docs VERIFIED, the keep-set logic not re-traced). The sweep reads names only, never bytes. Automatic Tauri pass: the first pass records candidates, a pass at least 24 h later (`SWEEP_MIN_AGE_MS`, `sweep/params.ts:8`) deletes those still unreferenced; over `SWEEP_AUTO_LIMIT` (50,000 assets, `params.ts:23`) only the Settings button runs it. Manual "Clean Up Unused Files": a read-only plan, a confirm showing count and bytes, then a delete of exactly that set with no age wait on Tauri (`run.ts:394-399`, `store2/maintenance.ts:338`; VERIFIED). A running native copy holds both off (`native.nativeImportJobActive()` in `shouldStop`, `store2/maintenance.ts:90-93`, VERIFIED). The page's "written this page" protection is page memory, so after a relaunch it does not protect orphans from the sweep.
- The boot sweep of temps never touches final-named files (`is_temp_name` matches only `risu-write-<16 hex>.tmp`, `durable_write.rs:32-40`).

## Q3. Data lost or state wrong, or only space

- No loss, no wrong state. Assets are copied and the job closed before the database commit (`src/ts/drive/backuplocal.ts:2954` runs the copy; `commitBootImport` and the other commits come later, `:3034`, `:3073`; VERIFIED lines). D6's profile before the pick was the empty first-run profile and it was unchanged after the kill.
- What an orphan can do to the old profile: nothing, unless the same name carries different bytes (see Q2). Restore points and the live database name their own assets and the keep-set protects them.
- Worst-case size: every planned asset entry can be renamed in before the commit, so the orphan bytes are bounded by the backup's planned asset bytes: 1,563,824,386 bytes (about 1.46 GiB, 17,076 entries) for the DQ-R9 spike fixture; the maintainer's stated ceiling for a `.bin` is 32 GiB (project memory, not re-read here), which would be the bound for that case. With one worker the orphan set is the entries renamed before the kill, in plan order: D6 observed 162 files at the 8.6 MiB progress reading. A worker count above 1 (MEASURE knob, at most 4) leaves a set that can differ from the sequential one (note on `halt`, `native_import.rs:744-755`). Per entry the body is bounded by the container's length field (`data_len: u32`, about 4 GiB, `native_import.rs:158-165`; VERIFIED).
- Free-space checks before the next import were not read; whether orphans count as present bytes there is untested.

## Q4. Smallest coherent corrections (options only)

Each option lists risk to the persisted format and to MC-350 (data a build cannot read is kept, never overwritten) and whether it needs the maintainer. None is recommended here; any deletion rule is the maintainer's decision.

| # | Option | Format risk | MC-350 | Maintainer decision? |
|---|---|---|---|---|
| 0 | Status quo plus a note in the user-facing docs and the device checklist (killed copies leave unused files that the Settings clean-up removes) | none | untouched | no |
| 1 | After a killed copy, show a one-time notice at next boot that offers the existing manual clean-up. Needs a persisted "copy started, not committed" marker written before the copy and cleared at commit or close | a new persisted key: read rules for older and newer builds, MC-350 migration care | the marker is ours; an unreadable marker must be kept, not overwritten | yes (product: notice or not; format) |
| 2 | Run the existing automatic sweep sooner after a launch that finds orphans (for example a shorter age rule after an interrupted copy) | changes the age record contract (critical GC contract; opus-reviewer) | keep-set unchanged, so restore points stay protected | yes (new deletion timing rule) |
| 3 | A pre-import cleanup of unreferenced assets at the next import | none | risks removing assets another half-done import or a restore point names unless it reuses the keep-set | yes (new deletion rule) |
| 4 | A Rust-side journal of renamed keys under app data | a second source of truth next to store2; larger surface | same marker concern | yes |
| 5 | Copy into a quarantine directory (not listed by the sweep) and move at commit | the 17k renames move to commit time, one more directory flush; `assets/` format unchanged | untouched | yes (cost and complexity) |

Not an option: deleting by file-name pattern or age without the keep-set (it would delete assets a restore point still names).

## Decisions for the maintainer

1. Is a killed native copy's wasted space acceptable with the existing clean-up button and the 24 h pass (option 0), or is a notice or an earlier sweep wanted (options 1 to 5)?
2. If a notice or marker is wanted: the marker is a new persisted key (format and migration rules under MC-350); it needs opus-reviewer and a Gate 1 plan.
3. If an earlier sweep is wanted: the exact rule (what makes a file deletable, how soon) is the maintainer's; the existing keep-set rule is the safe base.

## Uncertain and not done

- Which of the two causes explains 0 tmp (Q1); needs a listing before relaunch.
- Overwrite of a literal-named asset with different bytes; no vector or run.
- Exact derivation of the D5 `17078` name count against `present 17070`; not traced.
- Not read: the native_import.rs tests, `importEstimate.ts`.
