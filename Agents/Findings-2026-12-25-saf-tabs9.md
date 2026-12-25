# Findings 2026-12-25: SAF Tab S9 smoke TS-1..TS-3 (#2592, MC-15037)

Refs #2592, refs #1920. The maintainer asked for this run on 2026-12-25 (MC-16370). Source record: `%TEMP%\risu-b715\safdocs\tabs9\result.md`, with `adb-commands.log` beside it.

## Verdicts

| Row | Verdict | Evidence |
|---|---|---|
| TS-1 write (D-15 first leg) | **PASS** | The card "Create new/sub/c.txt" showed the in-place line and the phone note; Allow once; the app's read-back hash equals the hash of the sent text (19 B). |
| TS-2 overwrite (D-16 first two legs) | **PASS** | Replace and Edit cards showed the in-place line; hashes equal; Undo restored the earlier hash both times. |
| TS-3 cut-off write (D-19 (b)) | **PASS** | With the `after-half` hold armed, the maintainer tapped Allow once, waited about 5 s and swiped the app closed (their report); `pidof` then found no process. After relaunch `a.txt` held the first 38 of 76 new bytes. Recent folder changes listed "Replace a.txt"; Undo showed the changed-file panel; Restore anyway brought back the pre-write hash. |

## Identity

- Device: Galaxy Tab S9 Ultra (SM-X916N), serial R54WA00L3WH, Android 16.
- Test app: `io.github.yor42.risutanium.measure`, side by side with the installed `io.github.yor42.risutanium` debug build, which was not started. Before the install, two read-only guard calls (`apk-readback`: `pm path` and `sha256sum` of its `base.apk`) confirmed it is the debug build of #2555.
- Source: commit 66924a127 (`origin/main`). APK SHA-256 `390ed7251d9f4bd45016092a3f654a4f3a9dfd1b574209e647e0a8cd206bf429`.
- Signing certificate SHA-256 `4db4a438535bab61732c454f6d7de3678418a78d3322752264cf9694359082bc` (test key, `%LOCALAPPDATA%\risu-test-signing\test-release.p12`, never the release key).
- Build (logs `build\child.err.log` and `gradle.log` in `%TEMP%\risu-b715\safdocs`): `build-apk.ps1 -Kind release -Measure -MeasureFeature -MeasurePackage` stopped at the Tauri CLI's jniLibs symbolic link (not allowed on this PC); `libalib.so` was copied into `jniLibs` and Gradle run without the Rust tasks. The `release-check` step of the script did not run on this APK. Two hardcoded JDK paths were changed in the throwaway build tree only (#2909).
- Guard scope file classes: `install`, `am-start`, `tap`.

## Folder and picker

- Folder: `/sdcard/RisuSafSelftest`, created and allowed by the maintainer by hand.
- Android 16's picker opened at the top of internal storage (the maintainer's answer; no agent saw the picker). Whether it named other folders was not reported.

## Method limits and observations

- The model was a local mock endpoint (tool calls read from a scripted file), and the app was driven by script over CDP with DOM clicks. The maintainer touched the screen only for the folder pick, the TS-3 "Allow once" and the swipe that closed the app. These are not hand-run touch tests.
- Bytes were checked by the app's own read-back hash; `adb` did not read or hash any file. No screenshots.
- D-15's "Undo removes the file" leg was not run on the tablet; the new file was removed with `folder_delete` in cleanup.
- Departures from the S3 plan's Tab S9 setup rules: the maintainer created the folder by hand in the picker (it did not open at that folder), and the folder is kept afterwards (maintainer: keep).
- In TS-2 the first Undo tap completed only around the app returning to the front: the script timed out and the page read hidden, with the file still unchanged. The cause was not determined.
- TS-3 does not show that "Restore anyway" saved the partial bytes first.

## Left on the tablet (maintainer: keep, 2026-12-25)

The test app and `/sdcard/RisuSafSelftest` with its access stay for the planned Tab S9 automation ticket. The test files were deleted; deletion is file-only, so the directories `new/` and `new/sub/` are expected to remain (not listed or checked).

## Disclosures

- (Session record, not in the run log.) Two direct `adb` calls were made before the guard was used: `devices -l` and `shell pm list packages io.github.yor42` on the Tab S9. Both only read.
- One `folder_list` call with a wrong root was refused `not-consented`; nothing was listed.
- The tablet is in no lease pool; `%TEMP%\risu-b715\device-tabs9.lock` was held for the run.
