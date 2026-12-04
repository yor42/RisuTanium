# Findings: #1145 stage B device rows DB-1..DB-7 on a Note 9 (PR #1294)

Date: 2026-12-04. Rows defined in `Agents/stages/1145/PLAN.md` "Device rows" plus amendment A1. Values were read by value from `__risuAssetSaveMeter.all()` over CDP `Runtime.evaluate` with `returnByValue`, never from the console. Raw run folders are outside the tree: `%TEMP%\risu-b715\b1145\dev\run1g`, `run2b`, `run3`, plus the stopped attempts `run1`..`run1f` and `run2`, none of which saved anything.

## Build, install, device, lease

| Item | Value |
|---|---|
| Source | PR #1294 head `84953a0428e1548102cd2a7058d190e44b377345`, built in a detached scratch worktree (`node_modules` junction; only the gitignored generated Android files copied in). `build-apk.ps1 -Kind release -Measure`: verdict pass, `commit.dirty` false, `measure_build` true |
| APK sha256 unsigned (as built) | `C3981670CDD24A0CFCDEF009EEFAAF0F2DE5D89F28E3A20CCA7B7B062A4BA12D` |
| APK sha256 signed (test key, installed) | `AB5B8F67FB227647CD1150DDAA830458D6FE7C2DC02C48F1D7F540DC739E6BD8`. `sign-install.ps1`: verdict pass, `debuggable=False`, no signer mismatch. The installer's `commit.dirty true` describes the ticket worktree it was started from (an uncommitted MC note), not the APK source |
| Device | Note 9 phone 2 (`2ac80128013f7ece`, SM-N960N, Android 10). Synthetic profile with the legacy chat screen. Wi-Fi off (`net-status`) at the start and end of every run |
| Leases | `android-build` request `b1145-build` (released after the build) and heavy-job slot A (released). `note9` request `b1145-phone`; the reset helper `start` ran once (status ok, no stranded or removed packages) |
| Profile changes | MC-7321: the runner turned on "Show Unrecommended Settings" (Advanced Settings) and "Use Chat Sticker" (Display & Audio > Others) through the UI. Nothing else changed |
| Picker | Android DocumentsUI, operated with adb taps per MC-7320: single tap, plus a long-press (`input swipe x y x y 800`) to start a multi-select, then "Select". Documents means the "Galaxy Note9" root > Download (`com.android.externalstorage.documents`); the media provider means the "Audio" root |
| Fixtures | 20 synthetic files of random bytes, each with a unique size and its sha256 in a manifest. Pushed with `fixture-push.ps1` (device sha256 verified) and removed by exact name at the end |

## Results

All 21 saves read from the meter (the 19-record ring after run 2b, plus the two 256 MiB saves) were checked against the manifest by the PR session: each record's `size` and the sha256 in its `key` equal the file picked for that save.

| Row | Observation | Verdict |
|---|---|---|
| DB-6 (MC-6605, MC-6609) | Nine 64 MiB saves, Documents, interleaved native / page 4 MiB / page 8 MiB. Native `ms` 361, 345, 359 (median **359**; `rust.total` 195-205). Page route at main's default 4 MiB pieces (`forcedOff`, `pieceBytes` 4194304): 10833, 10945, 11395 (median **10945**). Page route at 8 MiB (`pieceBytes` 8388608): 7352, 7352, 6656 (median 7352). **Ratio native/page4 = 0.033** (pass needs at most 0.5); native/page8 = 0.049 (margin only) | **PASS** |
| DB-1 | (a) single 17 MiB, Documents: native, `reason` null, 202 ms. (b) one 3-file pick of 17 MiB files, Documents: three records, all native, 150 / 157 / 179 ms. (c) single 17 MiB `.mp3` through the media provider (Audio root): native, 153 ms | PASS (engagement proven on Documents and on a media provider) |
| DB-7 | DB-1 (b): the three records come in pick order (d1-a, d1-b, d1-c), and each size and key matches its own file | PASS |
| DB-4 | One 3-file pick of 64 MiB files, Documents: three records, all native, 298 / 314 / 353 ms | PASS |
| DB-2 | Switch `off`: `{route:'page', reason:'forcedOff'}`, 1867 ms, key K. Switch removed, same file again: `{route:'native', reason:null}`, 160 ms, the same key K. Both outcomes ok | PASS |
| DB-3 (MC-6602) | 256 MiB native save: native, `outcome` ok, 1245 ms. The page-side reload hook did not fire, because the app's invoke did not pass through the patched `__TAURI_INTERNALS__.invoke`. The fill finished before any reload, so no mid-fill temp was observed. `assets/` listed by value (plugin-fs `read_dir`, AppData): no `risu-write-*` after the save, and none after a force-stop and cold start | PARTIAL: the mid-fill reload was not achieved, since a 256 MiB fill lasts about 1.2 s; no stray temp seen |
| DB-5 (MC-6606) | 256 MiB native save with `KEYCODE_SLEEP` sent right after the Select tap: native, `outcome` ok, 1611 ms, `rust.total` 1461. Key matches the manifest. At 20 s, `dumpsys power` showed `mWakefulness=Dozing`, `mHoldingWakeLockSuspendBlocker=false`. The overlap of screen-off and fill is not established, because the record has no absolute timestamps. No temp left | RAN; the save completed and no wake lock was held |

## Incidents and disclosures

- Runs 1 to 1f stopped before any save, because of brief defects: the in-app sticker option was off and not allowed, fixtures were removed at each run's end, the brief text was contradictory, the route was for the new chat shell instead of the legacy screen, and the option was hidden behind "Show Unrecommended Settings". Run 2 stopped at the picker's "Select" control. Each stop sent no further input. Run 1d made one mis-targeted tap on a message row, which opened the in-app message menu; it was closed with one Back, nothing was selected, and no data changed.
- After run 2b's last pick, the system picker app crashed ("Files keeps stopping"). Run 3 dismissed it with "Close app". The test app was not affected.
- A forward on the other Note 9's serial (`tcp:6270` / `tcp:6271`) was seen and never used.
- Runner slips with no effect: one guard call with a misspelled `--own-package` value (accepted; the exact fixture was hashed), and one `net-status` with a wrong flag form (exit 2, no adb call).
- DB-3's meter array was not saved to a file before the cold start cleared the ring; its one record is quoted in the run 3 result.
