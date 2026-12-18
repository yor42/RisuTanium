# #2111 E3 kit plan (r2): restore-timing log and device profile written to files by a MEASURE build, in a side-by-side `.measure` package

Revision r2, after Gate 1 r1 `[REJECT]` (`risu-b715/e3kit/reports/g1-r1.md`) and the Orchestrator's arbitration. The designer cannot write to the repository, so this file is in scratch and the Orchestrator places it.

## Summary

- Ticket #2111 E3 kit, worktree `claude/e3kit`, base `origin/main` `6191c6ef5`. Scope: `E3-KIT-SIZING.md`, MC-12960, MC-12961, MC-12962. Tier 2, measure-only.
- A measure-only recorder, `src/ts/drive/rtbRestoreLog.ts`, wraps the single choke point `copyRtbEntries`. It reads the T1 totals and the native status only from a ~5 s timer, through one serial invoke chain.
- It writes JSON lines and a profile through one native command. The command body is compiled for every `measure` target but registered only on Android, and it writes one of two fixed names under `document_dir()/risu-e3/`.
- r2, F1: every recorder entry point, timer callback, listener and detached promise is total (fault swallowed and counted). A new fault-injection test, T7b, proves it.
- Gradle adds a property-gated `.measure` suffix, label and an empty shortcuts overlay. `build-apk.ps1 -MeasurePackage` is accepted only with `-Measure -MeasureFeature`. `sign-install.ps1 -SignOnly` signs without a device.
- Release builds are unchanged. The `.bin` and `.rtb` formats are untouched.
- r2 simpler path: amendment (a) is dropped. There is no `rtbRestoreEntry.ts` edit, no source note and no `sourceKind`. The maintainer's hand-back line supplies the file name and the pick route (runbook).

## Requirements and scope

Requirements:
- R1. In a build with `VITE_RISU_MEASURE=1` and `--features measure` on Android, every `.rtb` restore copy:
  - appends one run to `restore-timing.jsonl`;
  - rewrites `restore-profile.json`;
  - writes both under `getExternalFilesDir(DIRECTORY_DOCUMENTS)/risu-e3/`;
  - flushes every ~5 s and at the end.
  There is no UI change and no switch (MC-12961).
- R2. The variant is `io.github.yor42.risutanium.measure`, signed with the test key, with its own data, the label "RisuTanium Measure" and no launcher shortcuts (MC-12960, MC-12962).
- R3. The signed `.measure` APK is produced without any agent touching a device.

User workflow (Fold 7):
1. Lane A builds with `build-apk.ps1 -Kind release -Measure -MeasureFeature -MeasurePackage`, then runs `sign-install.ps1 -SignOnly`.
2. The maintainer runs `adb install`.
3. The maintainer runs the S9 pre-flight.
4. The maintainer restores the synthetic `.rtb`.
5. The maintainer runs `adb pull .../Android/data/io.github.yor42.risutanium.measure/files/Documents/risu-e3/` and reports a hand-back line with the file name and pick route (`E3-RUNBOOK.md`).
6. The maintainer uninstalls the variant.

Boundaries:
- Not in scope: the restore's reads, writes, order and messages; read-ahead (#2144); screen-off behaviour; the estimate dialog; release signing; the E3 run.
- The log covers the copy phase and its outcome. It does not cover verification or commit.
- No capability change: `src-tauri/build.rs` is plain `tauri_build::build()`.

## Approach and stages

**Stage A: recorder (`rtbRestoreLog.ts`).**

The fold pattern is the same as `rtbCopyTimers.ts`: a module-level `MEASURE`, every export starting `if (!MEASURE) return`, no top-level side effect and no global.

Totality (F1):
- Each export is total: `startRestoreLog`, `stopRestoreLog` and `noteRestoreLogError`. Its whole body is in `try/catch`, which swallows the fault and increments a module `faults` counter.
- The interval callback body, each listener body (`visibilitychange`, `levelchange`, `chargingchange`) and every detached promise end in a catch, so no fault leaves the recorder. The detached promises are the `getBattery()` chain, the profile build and each chain step.
- `faults` is written in every `tick` and `end` row.
- The call sites in `rtbRestoreCopy.ts` add no try/catch of their own. The recorder's guard is the only guard, which keeps MU15 to MU18 killable.

Start: `startRestoreLog(meta, progress)`.
- `meta` is `{ assets, inlays, bytesTotal, sourceSize }`. `progress()` returns `{ entries, bytes }` and is read only in the timer.
- Synchronously: create `runId`, push the `header` row, register the listeners and start one `setInterval(RESTORE_LOG_FLUSH_MS = 5000)`.
- Start the profile build as a detached promise, `profileReady`. When it settles, the start profile write is enqueued on the chain.

One invoke chain (improvement 1):
- Every invoke goes through one promise chain, one step at a time: log appends, both profile writes and native status reads.
- The command is `invoke('measure_restore_log_write', { file, text, append })`, loaded through a lazy `import('@tauri-apps/api/core')`.
- Only log-append and profile-write failures count toward the cut-off; a native read failure gives `null` and is not counted. After 3 consecutive counted failures (a success resets the count), the run stops issuing steps and drops its buffer.
- A failed append puts its rows back at the front of the buffer, capped at `RESTORE_LOG_MAX_ROWS` with the oldest dropped.
- Profile writes are replace writes, so with one chain no two share `<file>.tmp`.

Tick (every 5 s):
- Tick-in-progress guard (improvement 2): if the previous tick's chain step has not finished, the tick only increments `skippedTicks` and returns.
- Otherwise, synchronously:
  - append the T1 series rows produced since the last tick (`rtbCopySeriesSnapshot()`);
  - every 30 s (`RESTORE_LOG_ROW_MS`), append a `tick` row with `page = rtbCopyPageSnapshot()`, `progress()`, `faults`, `skippedTicks`, `dueAt` and `pt` (improvement 8: expected against actual time).
- Then enqueue one chain step: read the native status (`readRtbCopyNativeStatus()`), append a `native` row, then flush the buffer. An empty buffer makes no append invoke.

Native rows (improvement 3, the cheaper option that keeps windows):
- Every 5 s read, the row carries only the windows whose `w` is above the last seen `w`, plus `windowsClosed`.
- `windowsMissed` records any gap. The status holds the last `ROWS_IN_STATUS = 8` windows of 1,000 files (`native_measure.rs:81-83,232-239`), so a gap happens only above about 1,600 files/s.
- Totals and `elapsedMs` are included only on the read that follows a 30 s `tick` row and on the final read.

Stop: `stopRestoreLog(end)` (F6).
- Synchronously:
  - clear the interval and the listeners;
  - append the outstanding series rows;
  - append the `end` row (`outcome`, `cause`, `errorClass`, `page`, `progress`, `faults`, `skippedTicks`, with no `native`).
- Then enqueue on the chain, without awaiting:
  1. the final native read, appended as a `native` row with `final: true`, or `{ native: null }` on failure;
  2. the final append;
  3. once `profileReady` has settled, the stop profile write with `finishedAt`.
- `copyRtbEntries` never waits for any of these.

`rtbCopyTimers.ts` gets two exports: `rtbCopySeriesSnapshot()` (the existing series copy) and `readRtbCopyNativeStatus()` (the existing `readNative('measure_asset_status')`, which already swallows). They do not change behaviour, and no timer is duplicated.

**Stage A2: wiring (`rtbRestoreCopy.ts` only).**
- Rename the current body of `copyRtbEntries` to a private `copyRtbEntriesUnlogged`.
- The exported `copyRtbEntries`:
  1. `if (MEASURE) startRestoreLog({ assets: plan.assets.copy.length, inlays: plan.inlays.copy.length, bytesTotal: plan.assets.copyBytes + plan.inlays.copyBytes, sourceSize: plan.source.size }, progress)`.
  2. `await` the body.
  3. `if (MEASURE) stopRestoreLog(end)`.
  4. `return end`. A throw from the body is recorded as outcome `threw` and rethrown, although the body does not throw today (`rtbRestoreCopy.ts:30-35`).
- `progress` reads a box the body fills once `state` exists (zeros before):
  - entries = `submitted + equal + skipped.length + inlaysWritten + inlaysSkipped.length`;
  - bytes = `doneBytes`.
- The body's catch-all gains `if (MEASURE) noteRestoreLogError(error)`. It records only a string `error.name` or `typeof error`, read inside the recorder's guard, never the message.
- No line is added inside the `copyAssets`/`copyInlays` loops.
- Every caller is covered: `rtbRestoreInstall.ts:217` and `rtbBootRestore.ts:149` call the exported function.

**Stage B: native command.**
- `native_measure.rs`, under `#[cfg(feature = "measure")]`, for every target (improvement 5):
  - `RESTORE_LOG_DIR = "risu-e3"`, `RESTORE_LOG_FILES = ["restore-timing.jsonl", "restore-profile.json"]`, `RESTORE_LOG_MAX_TEXT = 1 MiB`;
  - pure `restore_log_target(base, file)`: exact byte equality only, and the result is `base/risu-e3/<file>`;
  - pure `write_restore_log(base, file, text, append)`:
    - `create_dir_all` first;
    - append through `OpenOptions` create plus append;
    - replace through a fixed `<file>.tmp` and a rename;
    - text over the cap is refused;
    - no fsync.
  - The command `measure_restore_log_write(app, file, text, append) -> Result<Value, String>`. It is marked `#[cfg_attr(not(target_os = "android"), allow(dead_code))]` and resolves `app.path().document_dir()`. That is tauri 2.12.7 `getDocumentDir`, which calls `getExternalFilesDir(DIRECTORY_DOCUMENTS)` (`src/path/android.rs:102-104`, `PathPlugin.kt:73-74`, `Cargo.lock:4597-4598`). Its reply names `"command"`.
  - Host `cargo test --features measure` therefore compiles the command body.
- Registration: `lib.rs` gets one handler entry under `#[cfg(all(feature = "measure", target_os = "android"))]` in the measure tail, after the "Measurement builds only, and last" comment (`lib.rs:1084-1100`). Desktop measure builds register nothing (MC-12962, Q1).
- Markers:
  - `release-absence.mjs` adds `measure_restore_log_write` and `risu-e3` to both of its lists;
  - `checkReleaseDist.mjs` adds `measure_restore_log_write`, `restore-timing.jsonl` and `restore-profile.json`;
  - first, grep to confirm each marker occurs only in measure code.

**Stage C: variant and tools.**
- `build.gradle.kts`:
  - `measurePackage = findProperty("risuMeasurePackage") == "1"`.
  - When it is set, throw `GradleException` on `useSigningEnv || keystorePropertiesFile.exists()`, or when `VITE_RISU_MEASURE != "1"`.
  - In `release`: `applicationIdSuffix = ".measure"`.
  - `sourceSets.getByName("release").res.srcDir("src/measurePackage/res")` is added only when the property is set.
  - `applicationId` and `namespace` stay the same text.
- New overlay files:
  - `src/measurePackage/res/values/strings.xml` sets `app_name` and `main_activity_title` to "RisuTanium Measure";
  - `src/measurePackage/res/xml/shortcuts.xml` is empty (MC-12962, Q2).
- `build-apk.ps1`: `-MeasurePackage` is refused unless `-Measure` and `-MeasureFeature` are both given. It sets `ORG_GRADLE_PROJECT_risuMeasurePackage=1`, and `result.json` records `measure_package=true`. Add a README paragraph.
- `sign-install.ps1 -SignOnly`:
  - no `-Serial` (refused if given), no adb guard, no package allowlist check, no install;
  - it aligns, signs with the test key, verifies, and writes `signed.apk` and `result.json`.
  - Today a serial is asserted at `:27` and adb starts at `:83-85`, before signing.

## Expected files

New:
- `src/ts/drive/rtbRestoreLog.ts`
- `src-tauri/gen/android/app/src/measurePackage/res/values/strings.xml`
- `src-tauri/gen/android/app/src/measurePackage/res/xml/shortcuts.xml`
- `src/ts/drive/tests/rtb/rtbRestoreLog.test.ts`
- `src/ts/drive/tests/rtb/rtbRestoreLog.copy.test.ts`
- `src/ts/drive/tests/rtb/rtbRestoreLog.scan.test.ts` (the T9 source scan of Rust and Gradle)

Modified:
- `src/ts/drive/rtbRestoreCopy.ts`
- `src/ts/drive/rtbCopyTimers.ts`
- `src-tauri/src/native_measure.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/gen/android/app/build.gradle.kts`
- `Agents/Tools/device/build-apk.ps1`
- `Agents/Tools/device/sign-install.ps1`
- `Agents/Tools/device/README.md`
- `Agents/Tools/device/release-absence.mjs`
- `Agents/Tools/device/tests/Test-Runner.ps1`
- `util/checkReleaseDist.mjs`
- `src/ts/drive/tests/rtb/rtbCopyTimers.build.test.ts`

Not touched:
- `rtbRestoreEntry.ts` (r2)
- `AndroidManifest.xml`
- capabilities
- the `.bin`/`.rtb` readers and writers
- the locales

## Invariants and compatibility

- **I1 Release identity.**
  - Without `VITE_RISU_MEASURE=1`, `dist` has no recorder names and `copyRtbEntries` folds to the body.
  - Without `--features measure`, no command is added and `libalib.so` has no `measure_restore_log_write` or `risu-e3`.
  - Without `risuMeasurePackage=1`, the id, label and shortcuts are unchanged.
- **I2 Copy untouched.**
  - Nothing new runs in the copy loops.
  - The wrapper never awaits the log, and stop is synchronous.
  - No recorder fault can change the copy. That covers faults in start, stop, the error note, the timer, the listeners, the profile build, native reads and writes, including a write that rejects or never settles.
  - Such a fault cannot change the copy's `CopyEnd`, its facts or its messages (`deps.error`/`wait`/`bytes`), and it cannot reach `bootstrap.ts`'s global `error`/`unhandledrejection` handlers (`:752-771`, which call `alertError`).
  - Reads, writes, CRC-before-key order and CHORE-830 note-before-write are unchanged.
- **I3 No secrets.**
  - Only the listed fields are written.
  - None of these: API keys or settings, database fields, localStorage contents, asset or inlay names, file names or paths.
  - Errors are recorded as `error.name` plus `RtbCopyCause`, never as a message or stack.
  - Native rows are counts and microseconds only (`native_measure.rs:196-241`).
- **I4 Native confinement.** The command accepts two exact names only. It writes only `document_dir()/risu-e3/<name>` and `<name>.tmp`, with at most 1 MiB per call, and never under `app_data_dir`.
- **I5 Variant isolation.**
  - The test key only; Gradle refuses a release signing source.
  - Per-UID data, WebView and Keystore.
  - Rust identity checks use `config().identifier`, so the variant's own provider is still refused as "own" (G1 r1 contract-2 notes).
  - No format, persisted key or migration change (MC-175, MC-223, MC-350).
- **I6 No duplication.** T1 is read through its exports and never reset by the recorder.

Log format (`restore-timing.jsonl`): JSON lines, appended. A run starts at a `header` with a new `runId`. `t` is `Date.now()` and `pt` is `performance.now()`, both rounded.
- `header`: `{ type, v: 2, runId, t, pt, profile: "restore-profile.json", sourceSize, assets, inlays, bytesTotal }`
- `tick` (30 s): `{ type, runId, t, pt, dueAt, page: RtbCopyTotals, done: { entries, bytes }, faults, skippedTicks, writeFailures }`
- `native` (5 s): `{ type, runId, t, pt, files, windowsClosed, windows: [new rows], windowsMissed, totals?, elapsedMs?, final? }`, or `{ type, runId, t, pt, native: null, final? }`
- `series`: `{ type, runId, entries, at, totals }`
- `event`: `{ type, runId, t, pt, ev: "visibility", state }` or `{ ..., ev: "battery", level, charging }`
- `end`: `{ type, runId, t, pt, outcome: "copied"|"nothing-replaced"|"failed"|"threw", cause, errorClass, page, done, faults, skippedTicks }`. A missing `end` means the process died.

Profile format (`restore-profile.json`, replaced at start and at stop):
- `{ v: 2, runId, appVer, mode, measure: true, userAgent, uaData | null, hardwareConcurrency, deviceMemory, storage | null, screen: { width, height, dpr }, battery | null, startedAt, finishedAt | null }`
- `appVer` comes from a lazy `import('../storage/database.svelte')` (`database.svelte.ts:60`), or `null`.
- The key set is closed.

## Acceptance scenarios

- S1. With `MEASURE` false, the copy makes no command call, no interval and no listener, and returns the same `CopyEnd`.
- S2. With `MEASURE` true:
  - the run has a header, ticks, native rows, series rows and one end row whose outcome matches the `CopyEnd`;
  - `tick.page` deep-equals `rtbCopyPageSnapshot()` taken in that tick;
  - the native rows carry each window exactly once.
- S3. The write count is independent of the entry count N.
- S4. The profile's key set is closed and holds no fixture secret.
- S5. A write that rejects or never settles leaves the `CopyEnd` and facts unchanged, with no unhandled rejection.
- S5b (F1). Recorder faults leave `CopyEnd`, facts and messages unchanged, with no unhandled rejection or uncaught error.
- S6. Native confinement to the two exact names under `risu-e3/`.
- S7. Build identity, run by lane A when it builds (MC-12962 dispositions; not this session):
  - badging shows the release id and label without the switch, and the `.measure` id and its label with it;
  - `release-absence` passes in both modes;
  - `checkReleaseDist` passes.
- S8 (optional, lane A, Note 9 playground). Install the variant beside the app, run a restore longer than 30 s, pull the files, and force-stop once mid-copy.
  - The agent tools allow only the release id (`lib.ps1:16-17`, `sign-install.ps1:72,170`), so this row needs `-Package io.github.yor42.risutanium.measure` added to `AllowedPackages`. That belongs to lane A's run, not this PR.
  - Known limitation: without S8, the first native proof of mid-run flushes under the real event loop (`scheduler.yield`, G1 r1 brief answer 1) is E3 itself. T4 and T7c use an idealised fake-timer model.
- S9 (maintainer pre-flight, runbook). Install the variant, run a tiny restore, `adb pull`. This proves the files appear and that Android/data can be read on the Fold 7.

## Required tests

All are DESIGNED, NOT DEMONSTRATED. The base is `6191c6ef5`. Vitest's `DEV` is true, so `MEASURE` is mocked false where needed: `vi.mock('.../measureFlag', () => ({ MEASURE: false }))`, as in `ChatShell.hiddenSurface.svelte.test.ts:89`. A "MEASURE-false run" means the same fixture in a separate module graph, built with `vi.resetModules()` and `vi.doMock`.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S2 | regression reproducer | On `6191c6ef5`, `copyRtbEntries` with MEASURE true and a mocked `@tauri-apps/api/core` makes no `measure_restore_log_write` call. The header assertion fails on an assertion, not an import, because only existing modules are imported. | Synthetic `.rtb` built with `Zip64Writer` as the producer builds it (MC-329), with the `rtbRestoreCopy.svelte.test.ts` helpers, fake deps and fake timers |
| T2 | S1 | compatibility guard (passes before and after) | MEASURE false: no command call, no `setInterval`, same `CopyEnd`. Paired with T1. | As T1 |
| T3a | S1/I1 | compatibility guard (passes before and after) | Prod `vite build`: the new needles `measure_restore_log_write`, `restore-timing.jsonl` and `restore-profile.json` are absent. | `rtbCopyTimers.build.test.ts` |
| T3b | I1 | new-behaviour check: fails on base by missing names (not a reproducer) | The measure `vite build` contains all three needles. | Same |
| T4 | S3/I2 | compatibility guard (passes on base, with no writes) | For the same k advanced intervals, N=10 and N=200 give equal counts of `measure_restore_log_write` calls. The exact expected count follows the rules above: the start profile write (after `profileReady`), one append per tick with a non-empty buffer, and the stop's final append and profile write. | As T1 |
| T5 | S2/I6 | new-module guard (fails on base only by import) | Tick `page` equals `rtbCopyPageSnapshot()`. `dueAt = start + n * 30000`. Series rows cross a 5,000 boundary. Native rows from a mocked status whose `windows`/`windowsClosed` advance carry each `w` exactly once; a jump of 10 gives `windowsMissed: 2`. Stop appends the outstanding series rows and the `end` before the final native row. | Direct T1 calls; mocked invoke |
| T6 | S4/I3 | new-module guard | The profile key set equals the closed list. The JSON has none of the fixture secrets. An error row for `new Error('sk-FIXTURE /path')` has `errorClass: 'Error'` and no message. | `vi.mock` of `database.svelte` (`appVer` plus a db with `openAIKey: 'sk-FIXTURE'`), localStorage keys, fake `navigator`/`screen` |
| T7 | S5/I2 | compatibility guard (passes on base) | Invoke rejecting, then invoke never settling: `CopyEnd`/facts deep-equal the MEASURE-false run, with no `unhandledRejection`. After 3 counted failures, no further calls. | As T1, plus the `process.on('unhandledRejection')` recorder as in `assetBatchPipeline.test.ts:171-186` |
| T7b | S5b/I2 (F1) | compatibility guard (passes on base: no recorder exists) | Faults injected one per case: (a) `navigator.getBattery` rejecting; (b) `rtbCopyPageSnapshot` throwing, via `vi.mock` of `rtbCopyTimers` spreading the original; (c) `startRestoreLog` failing synchronously through a `document.addEventListener` stub that throws for `visibilitychange`; (d) `deps.store()` throwing a value whose `name` getter throws, which reaches `noteRestoreLogError`; (e) `navigator.storage.estimate` rejecting. In each case `CopyEnd` and facts deep-equal the MEASURE-false run with the same fault, `deps.error` is called as often as in that run, the mocked `alertError` of `src/ts/alert` is never called, no `unhandledRejection` is recorded, no uncaught error occurs (`vi.advanceTimersByTime` does not throw, and the `process` `uncaughtException` recorder stays empty), and `faults` > 0 in the end row. | As T1 |
| T7c | improvement 2 | new-module guard | `measure_asset_status` never settles. After k intervals there is exactly one status call, and the next tick row after release reports `skippedTicks` = k - 1. | Mocked invoke |
| T8 | S6/I4 | compatibility guard (Rust, session `cargo test --features measure`; CI compiles no Rust) | The allowlist accepts the two names and refuses `""`, `x.json`, `../restore-timing.jsonl`, `risu-e3/restore-timing.jsonl`, `restore-timing.jsonl/..`, `RESTORE-TIMING.JSONL`, a trailing space, `\0`, `/abs`, `C:\x` and `..\restore-profile.json`. Writes in a tempdir: append concatenates, replace replaces, only `risu-e3/<name>` exists, and over 1 MiB is refused. The same run compiles the command body (improvement 5). | tempdir |
| T9 | I1/I4 | compatibility guard (source scan, CI) | `lib.rs`: the handler entry sits in the measure tail with a preceding `#[cfg(` naming `feature = "measure"` and `target_os = "android"`. `native_measure.rs`: the command fn is preceded by `#[tauri::command]` and a `#[cfg(` naming `feature = "measure"`. Gradle: the `applicationId` text is unchanged, and `applicationIdSuffix` appears only inside `if (measurePackage)`. | Source text |
| T10 | S7 tools | compatibility guard (`Test-Runner.ps1`, session) | `-MeasurePackage` without `-MeasureFeature` or without `-Measure` is refused before building. With all three, the stub sees `ORG_GRADLE_PROJECT_risuMeasurePackage=1`; without the switch it does not. `-SignOnly` needs no `-Serial`, writes no adb log, and refuses `-Serial`. If the harness cannot stub apksigner (UNVERIFIED), an AST/parameter assertion stands in, as for `sign-release`. | `Invoke-MeasureBuildCase` stub |
| T11 | I1 | compatibility guard | `release-absence.test.mjs` runs over the extended imported lists. | Synthetic libraries |
| R0 | I2 | targeted regression runs (improvement 6) | The 24 existing suites that drive the copy now run the recorder (MEASURE true in vitest), and must pass unchanged. In `src/ts/drive/tests/`: `backupRouter.svelte`, `backuplocalAssetBatch`, `backuplocalEncryptedRefusal`, `backuplocalOtherTabsGuard.svelte`, `binRestoreCard.svelte`, `restoreAuditEntry`, `restoreClearsFolderConsent`, `restoreClearsScriptApprovals`, `restoreClearsStdioApprovals`, `restoreClearsToolGrants`, `restoreKeepsFolderJournal`, `restoreScriptClearOrder`, `restoreWaitText`, `rtb/rtbSealedRestore`, `rtbBlockInflateWiring.svelte`, `rtbBootRestore.svelte`, `rtbBootRestore`, `rtbRestoreCard.svelte`, `rtbRestoreCopy.svelte`, `rtbRestoreDeviceFull`, `rtbRestoreInstall.svelte`, `rtbRestoreReadAhead`, `rtbRestoreSweepNode.svelte`. Also `src/ts/connections/tests/restoredKeys.svelte`. Grep `copyRtbEntries\|installRtbRestore\|runRtbBootRestore\|rtbRestoreCopy` over `src/**/*.test.ts`: 24 files, COMPLETE. | Existing |

## Mutants to kill

| id | mutant | killed by |
|---|---|---|
| MU1 | The recorder ignores `MEASURE` (its own `if (!MEASURE) return` removed). Removing only the call-site `if (MEASURE)` is an equivalent mutant while the recorder keeps its own gate, so it is not listed (F4). | T2 |
| MU2 | A flush per entry, or from `progress` | T4 |
| MU3 | `await` of the final chain in `copyRtbEntries`/`stopRestoreLog` | T7 (never-settling case times out) |
| MU4 | The catch dropped from a chain step | T7 |
| MU5 | `tick.page` taken from a stale snapshot, or one stage omitted | T5 |
| MU6 | Series rows not copied, or stop not appending the outstanding series rows | T5 |
| MU7 | An extra profile field | T6 |
| MU9 | `error.message` recorded | T6 |
| MU10 | Allowlist through `ends_with`/`contains`/`file_name()` | T8 |
| MU11 | A `cfg(feature = "measure")` removed from the command or its handler | T9 |
| MU12 | Suffix applied unconditionally | T9 |
| MU13 | `-MeasurePackage` accepted without `-MeasureFeature` | T10 |
| MU14 | No cut-off after 3 failures | T7 |
| MU15 | Guard removed from `startRestoreLog` | T7b (c) |
| MU16 | Guard removed from the interval callback | T7b (b) |
| MU17 | Catch removed from the `getBattery` chain | T7b (a) |
| MU18 | Guard removed from `noteRestoreLogError` | T7b (d) |
| MU19 | Catch removed from the profile build | T7b (e) |
| MU20 | Tick-in-progress guard removed | T7c |
| MU21 | Native rows re-emit seen windows, or ignore gaps | T5 |

MU8 is retired along with the file-name field. Mutants run in scratch copies outside the repository. MU10 uses `cargo test --features measure`.

## Risks and trade-offs

- **Android/data reads on the Fold 7.** Whether they work is UNVERIFIED. S9 checks before the long run; if it fails, stop and ask the maintainer.
- **Timer delivery.** `scheduler.yield` continuations run ahead of timer tasks (`saveYield.ts:82-84`). Ticks therefore land in I/O gaps, so expect jitter. `dueAt`/`pt` and `skippedTicks` make jitter and throttling visible. Screen-off throttling is recorded through `visibility` events.
- **Package-bound strings.** `shortcuts.xml` is overlaid empty. Kotlin uses `packageName` dynamically; the action strings are internal constants (INFERRED). The FileProvider uses `${applicationId}`. The updater refuses a release APK as `WRONG_PACKAGE`.
- **Approximate entry count between drains.** Series and `end` rows are exact.
- **No fsync.** A power loss can drop the last seconds; a process kill does not.
- **`errorClass` under minification.** It is best-effort; `cause` is the reliable class.
- **No file name or route in the log (r2).** These come from the maintainer's hand-back. `sourceSize` lets the run be matched against the file.
- **`pnpm dev` and desktop measure builds.** The recorder runs and the command is absent, so three counted failures turn it off. Harmless.
- **MC-8040.** The Gradle and build-apk refusals protect the fixed release key and id (MC-12960) and restrict no user workflow.
- **Trade-off.** A native command was chosen over fs-plugin page writes, so the release capability surface stays unchanged.

## Finding dispositions

- **F1: ADDRESSED.** Stage A states the full totality: the three exports, the interval callback, the listeners, every detached promise and each chain step. There is no call-site try/catch. T7b injects the four named faults plus (e), with the asserted outcomes. Mutants MU15 (start guard) and MU16 (interval guard) are killed by T7b, and MU17 to MU19 likewise. `noteRestoreSource` no longer exists (simpler path).
- **F2: ADDRESSED.** T4 compares equal counts across N for the same k, with the formula from the stated rules (no empty-buffer append, start profile after `profileReady`). The "zero writes before the first interval" clause is dropped.
- **F3: ADDRESSED.** Split into T3a (guard, passes before and after) and T3b (new-behaviour check, fails on base by missing names, not a reproducer).
- **F4: ADDRESSED.** MU1 keeps only "the recorder ignores MEASURE". The call-site half is named as equivalent.
- **F5: ADDRESSED.** The P6 premise is corrected: the build has an `abi` product flavor dimension (`buildSrc/.../RustPlugin.kt:30-42`, `universal` plus one per ABI). `app/src/release/` holds only `java/`. Build-type resources outrank flavor and `main` resources, so the conditional `release` `res.srcDir` collides with nothing.
- **F6: ADDRESSED.** Stop appends the outstanding series rows and the `end` row synchronously, with no `native`. The final native read follows on the chain as its own `native` row (`final: true`), or `native: null`. S8 is assigned as optional to lane A, with a known limitation.
- **Improvement 1: ADOPTED.** One chain. The stop profile waits for `profileReady`. Profile write failures count toward the cut-off; native read failures do not.
- **Improvement 2: ADOPTED.** `skippedTicks` guard, tested by T7c.
- **Improvement 3: ADOPTED.** The native status is read every 5 s, carrying only new windows plus `windowsMissed`.
- **Improvement 4: MOOT.** The source note is dropped.
- **Improvement 5: ADOPTED.** The command body is compiled for every measure target and registered only on Android, and host `cargo test --features measure` compiles it.
- **Improvement 6: ADOPTED.** Row R0 lists the 24 suites.
- **Improvement 7: ADOPTED as orchestrator-arbitrated.** S8 is an optional lane A row, with the `AllowedPackages` note and the known limitation.
- **Improvement 8: ADOPTED.** `dueAt` against `pt` on tick rows.
- **Simpler path: ADOPTED.** Amendment (a), `rtbRestoreEntry.ts`, `noteRestoreSource`, `sourceKind`, `file.base` and the source test are all removed.

## Premises

- P1 REOPENED: the T1 API and fold pattern (`rtbCopyTimers.ts:27-142`).
- P2 REOPENED: the shape of `copyRtbEntries`/`copyAssets` (`rtbRestoreCopy.ts:187-199,350-402,527-565`). The callers are `rtbRestoreInstall.ts:217` and `rtbBootRestore.ts:149`.
- P3 REOPENED: tauri 2.12.7 `document_dir` on Android.
- P4 REOPENED: the handler tail and first-`]` scans (`lib.rs:1084-1100`, `restart_marker.rs:354-355`, `nativeReplyCommands.test.ts:45`).
- P5 REOPENED: the native status windows: `ROWS_IN_STATUS = 8`, `WINDOW = 1000`, row index `w`, `windowsClosed` = all rows (`native_measure.rs:81-83,196-241`).
- P6 REOPENED (corrected per F5):
  - Gradle `applicationId` and signing sources (`build.gradle.kts`);
  - the `abi` flavor dimension from `RustPlugin.kt:30-42`;
  - `src/release` holds only `java/`;
  - `shortcuts.xml:11,22` hard-code the release package;
  - the manifest's `${applicationId}` provider.
- P7 REOPENED: the measure refusals in `build-apk.ps1` (`:44-49,94-106`); `sign-install.ps1:27,72,83-85,170`; `lib.ps1:16-17`; the `Test-Runner.ps1` stub harness.
- P8 REOPENED: the marker lists; CI does not compile Rust (`ci.yml` `cargo fetch` only).
- P9 REOPENED: the unhandled-rejection recorder pattern (`assetBatchPipeline.test.ts:171-186`); the 24 suites (grep, COMPLETE).
- P10 INHERITED FROM SIZING: MC-12960/12961; Android/data is readable through `adb pull` (UNVERIFIED on the Fold 7); `getBattery`/`userAgentData` exist in WebView (UNVERIFIED, optional fields).
- P11 INFERRED: AGP build-type resource priority; the `ORG_GRADLE_PROJECT_*` mapping through `tauri android build` (lane A's S7 proves both).
- From G1 r1, not reopened by the designer: `scheduler.yield` ordering (`saveYield.ts:60-65,82-84`); `bootstrap.ts:752-771` global handlers; Rust identity checks on `config().identifier`.

## Open items

- None blocking. Q1 to Q3 are settled by MC-12962. The `sourceKind` part of Q3 is superseded by the r1 simpler path; see the dispositions below.
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-e3kit-design\E3-KIT-PLAN.md` (this file, overwritten). No repository file was written.

## Orchestrator dispositions (2026-12-18)

- Q1, Q2, Q3: the recommended options, recorded as MC-12962 (design choices inside MC-12960/12961).
- S7 and S8 (APK builds, Note 9 run) are not run by this session: the brief says to build no APK here and to ask lane A for a build. T9 and T10 carry the build-identity checks statically. S7 becomes lane A's build step and S9 the maintainer's pre-flight in `E3-RUNBOOK.md`.
- Placement: the designer's write was denied by the write-scope hook. The orchestrator copied the scratch file here unchanged except for this section and the removed status line.
- r2 (designer update after G1 r1 arbitration): F1 adopted in full (T7b, MU15 to MU19); F2 to F6 fixed; improvements 1, 2, 3, 5, 6 and 8 adopted; 4 moot; 7 recorded as an optional lane A row with a known limitation. Simpler path adopted: amendment (a) dropped, which supersedes the `sourceKind` part of Q3/MC-12962; the file name and pick route come from the maintainer's hand-back line in `E3-RUNBOOK.md`.

## Orchestrator amendments after Gate 1 r2 (2026-12-18; binding on the implementation)

Gate 1 r2 (`%TEMP%\risu-b715\e3kit\reports\g1-r2.md`) returned `[EDITORIAL]` with no SUBSTANTIVE finding; r1's F1 to F6 are closed. Gate 1 is passed. The following corrections and advisories are adopted without another design round. Where they disagree with the text above, they win.

- E1 + A9: stop enqueues the final append (outstanding series rows and the `end` row) **before** the final native read; the native read follows as its own row. A missing `end` row then means a process death, a reload before the chain drained, or the 3-failure cut-off (which drops the buffer). The runbook says so.
- E2: the exported `copyRtbEntries` begins `if (!MEASURE) return copyRtbEntriesUnlogged(...)`, so a release build is a tail call to the unchanged body.
- E3: T7b (e) injects a fault only the profile build's outer catch handles (a throwing `screen` or `navigator.hardwareConcurrency` getter), so MU19 is killable; per-field fallbacks stay.
- E4: runbook aligned with the r2 row layout (separate `native` rows).
- E5: the `sourceKind` part of Q3 is settled by MC-12962 (amended), not superseded. T1 is labelled a new-behaviour check that fails on base by assertion (base has no defect).
- A1: the start profile write is skipped once stop has run; each profile source is bounded by a short timeout (2 s) so one never-settling API cannot leave the run with no profile.
- A2: `startRestoreLog` resets every per-run cursor and counter. `rtbCopyTimers` exports a reset generation bumped in `resetRtbCopyTimers`; until the run's generation is reached, rows carry `page: null` and no native data. T5 gains a two-run case.
- A3: `measure_restore_log_write` is `pub async fn`, like its siblings.
- A4: a `getBattery()` that resolves after stop attaches no listener (stopped flag).
- A5: `build-apk.ps1` refuses an ambient or `-BuildEnv` `ORG_GRADLE_PROJECT_risuMeasurePackage` unless `-MeasurePackage` is given.
- A6: `-SignOnly` requires `-Kind release` and keeps the `-TestKeystore` release-location refusal; T10 asserts both.
- A7, A8: the log-format text says the `end` row is not positionally last (readers key on `type`/`runId`) and readers skip a line that does not parse.