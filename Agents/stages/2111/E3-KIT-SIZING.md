# #2111 E3 kit sizing: a restore-timing log and a device profile as files, in a MEASURE build only

Refs #2111. Ticket session `claude/e3kit`, base `origin/main` `6191c6ef5`. Decisions: MC-12960, MC-12961 (`Agents/mc/e3kit.md`). Labels: READ (source read this session), INFERRED, UNVERIFIED.

## 1. What already exists (READ)

- T1 landed in #2124 (`df7ca9300`): `src/ts/drive/rtbCopyTimers.ts` sums nine page stages (`sourceRead`, `crc`, `entry`, `sink`, `addWait`, `yield`, `flightWait`, `batchCall`, `invoke`), keeps a series row every `RTB_COPY_SERIES_EVERY` = 5,000 entries, and exposes `globalThis.__risuRtbCopyTimers.snapshot()` = `{ page, native, series }`. `native` is the Rust `measure_asset_status` (create, write, sync, rename, dirSync, batch wall, with windows) from `src-tauri/src/native_measure.rs`, registered only under `#[cfg(feature = "measure")]` (`src-tauri/src/lib.rs`, handler list tail). `copyAssets` (`src/ts/drive/rtbRestoreCopy.ts`) resets both at its start; every call site is `if (MEASURE)`.
- `MEASURE` (`src/ts/process/memory/measureFlag.ts`) is a build-time constant: `import.meta.env.DEV || VITE_RISU_MEASURE === '1'`; a release build folds every branch away, and `util/checkReleaseDist.mjs` rejects measurement markers in a release `dist`.
- So T1's numbers exist but live only in page memory: reading them needs CDP over adb during or right after the run, which the Fold 7 rules out (MC-2776) and the maintainer does not want (request of 2026-12-18).
- File locations (READ, tauri 2.12.7 `mobile/android/.../PathPlugin.kt`): on Android `BaseDirectory.Document` / Rust `path().document_dir()` is `getExternalFilesDir(DIRECTORY_DOCUMENTS)` = `/storage/emulated/0/Android/data/<package>/files/Documents`: app-writable without a permission, readable by `adb pull` (shell user) and usually by USB file transfer, no root. The Android capability (`src-tauri/capabilities/android.json`) grants the page no fs write and no scope outside `$APPDATA/...`.
- Install (READ): `Agents/Tools/device/build-apk.ps1 -Kind release -Measure [-MeasureFeature]` builds an unsigned measurement APK and refuses the release signing source; `sign-install.ps1` signs it with the persistent TEST key. Same `applicationId` `io.github.yor42.risutanium` (`src-tauri/gen/android/app/build.gradle.kts`), so it cannot install over the Fold 7's release-signed app; uninstalling wipes the real data. The FileProvider authority is `${applicationId}.fileprovider`, so a suffixed id does not collide (other collisions UNVERIFIED, for the designer).

## 2. Decisions (maintainer, 2026-12-18, AskUserQuestion)

- MC-12960: E3 runs in a side-by-side measurement variant, package `io.github.yor42.risutanium.measure`, test key, own empty data; the real app is never touched.
- MC-12961: a MEASURE build writes the log and profile automatically to the app's external files dir (`Android/data/<package>/files/Documents/risu-e3/`), flushed every few seconds; no UI change.

## 3. Smallest change (no code written here)

| # | File(s) | Change | Contract touched |
|---|---|---|---|
| 1 | new `src/ts/drive/rtbRestoreLog.ts` (measure-only, same folding pattern as `rtbCopyTimers.ts`) | A recorder started at the copy's start and stopped at its end: holds a buffer of rows; a `setInterval` of about 5 s (never the copy loop) snapshots T1 page totals plus native status into a timestamped row every ~30 s, appends the 5,000-entry series rows, and flushes the buffer through one native call; a final flush at stop with outcome and error class. Visibility changes and battery (if `navigator.getBattery` exists) are recorded as events. | none: read-only of T1 totals |
| 2 | `src/ts/drive/rtbRestoreCopy.ts` | `if (MEASURE)` start and stop calls around `copyAssets`/`copyRtbEntries`; the start passes file name, size, entry count, asset count and source kind (path File, picked `content://` File, other) | restore lifecycle: calls only, no await on the log in the loop, no change to order, reads or writes |
| 3 | profile builder (in 1) | `appVer`, `import.meta.env.MODE`, measure flag, `navigator.userAgent` (Android version, model, WebView/Chrome version) and `userAgentData` high-entropy values where present, `hardwareConcurrency`, `deviceMemory`, `navigator.storage.estimate()`, screen size, start/finish timestamps. Never: keys, API settings, database fields, asset names, paths other than the `.rtb` base name | security: no secret fields (test) |
| 4 | `src-tauri/src/native_measure.rs` + `lib.rs` | `#[cfg(feature = "measure")]` command `measure_restore_log_write(file, text, append)`: `file` from a fixed two-name allowlist (`restore-timing.jsonl`, `restore-profile.json`), written under `document_dir()/risu-e3/`; no path from the page | native bridge, measure-only |
| 5 | `src-tauri/gen/android/app/build.gradle.kts`, `Agents/Tools/device/build-apk.ps1`, its README | Gradle property (e.g. `risuMeasurePackage`) sets `applicationIdSuffix = ".measure"` and a distinct label; `build-apk.ps1 -MeasurePackage` (only with `-Measure -MeasureFeature`) sets it; release default unchanged | build: release id must stay unchanged (check) |

Alternatives weighed: (ii) Downloads through the save picker needs a pick per write or a held document, and Android gives the app no writable public Download folder (`src/ts/downloadFile.ts`); (iii) an export button loses everything on a crash and changes UI. Both rejected by MC-12961. Page fs write through the fs plugin would widen the release capability; a measure-only command keeps the release surface unchanged.

## 4. Tier and gates

Tier 2 (MC-2746): five files across TS, Rust and Gradle, a new native command, and a build-variant switch. Critical contracts named for Gate 1 and Gate 2 (`opus-reviewer`): restore lifecycle and durability order (the hooks must not await, reorder or fail the copy; a failing log write is swallowed), the native bridge surface (release build registers nothing new, the command cannot write outside its folder), and the release build identity (no suffix, no marker). Required tests: log absent and no command call in a non-measure build (red-before-green with the gate mutated); per-stage sums in the log equal the T1 snapshot; no log write inside the copy loop (a spy on the write shows calls only from the timer and at stop, and a 0-interval fake timer run shows a copy of N entries makes no write per entry); the profile has no secret fields (fixture DB with keys present, serialized profile checked for them); Rust allowlist refuses any other name and `..`.

## 5. Not in scope

The restore itself, read-ahead (#2144), screen-off behaviour, the estimate dialog, signing or building a release. The E3 run is the maintainer's.
