# Findings: phone rows 1204 (#1171, #148 D3, #1172, #1173, #1145 G0, #1155 row 2, #1154 N1)

Date 2026-12-02. Session: phone-rows-1204 (phone device session 3, Sonnet orchestrator; one `sonnet-coder` device runner at a time, one dispatch at a time, observations only). Refs #1171, Refs #148, Refs #1172, Refs #1155, Refs #1173, Refs #1145, Refs #1154. No closing keyword.
Raw files, per-dispatch result files (`pr1204-<run>-result.md`), result dirs, sampler series, ring unions and screenshots stay in `%TEMP%\risu-phone-rows-1204\` (not committed). Runners recorded observations; lines marked JUDGEMENT are this session's, everything else is an observation. Lane A judges acceptance.

## Builds, device, lease

| Build | Source | sha256 unsigned (as built) | sha256 signed (test key, installed) |
|---|---|---|---|
| NORMAL head | origin/main `e7029c078338e1782d457de719207fd971c35415` | `7C34C3F0...CB00` | `C2BEA178FD5470BCE8FB19562F8DE46EEB3B5E9B3575DF98172BC31CAE4B292B` |
| NORMAL pre-#1177 | `a23196b9d99c152907855dadb6d61f78690b0026` (= `4bcdb198c^1`) | `F9D19F173B266924FBB532D4983C3A88522CE04043E1C7B5277F2BCE3F8ACA8A` | `63062534a5c7c00ef16c3247fe46cc9ceff4071212172e8c310dc40803f53f71` |
| MEASURE head (`VITE_RISU_MEASURE=1`) | `e7029c07` | `48875425183E8A0FAF2C0B657A4D60001803DA8B1E4E62F9DD0AC0D9E34507BA` | `D8B0BB0F509637D45591316E26479B51B30DED90A55A5BB91F13357EE13B9EE6` |
| MEASURE + Rust feature `measure` (`--features measure`) | `e7029c07` | `632734C2671D6364CCBE399820E7D3D4BD5DF087B697A5D0DE57925C1A556587` | `3C9B3E988D5C7D9704EE5B1DDAEDE8DE73E947E90BEA66456C4F5AFC17392C2E` |

MEASUREMENT builds are not for the release key. The MEASURE build `result.json` said `dirty: true`; the cause was tauri rewriting `AndroidManifest.xml` and `gradlew` line endings, `git diff --ignore-cr-at-eol` was empty. Scratch worktrees (detached HEAD, `node_modules` junction, gitignored generated Kotlin copied from the main checkout) were removed (junction first, non-recursive). Build 4 (feature) is judged proven (JUDGEMENT) by the `native stage w` and `native stage totals` notes in row G.

Device: phone 2, SM-N960N, serial `2ac80128013f7ece`, viewport 411x773 CSS px, Android 10, WebView Chrome/156.0.8078.47. Lease request `pr1204-p2b` (pool `note9`, ports 6310 to 6314 used, CDP 6311). Wi-Fi off (`wifi_enabled=off associated=no validated=no`) at every read; `reverse --list` empty at the start and end of every dispatch; `forward --list` empty at the start and end of every dispatch except g1 to g1d, which left the own CDP forward `tcp:6311` in place on purpose for the ring saver (removed in g1e). Fold 7 and Tab S9 not touched. The grant first gave phone 1; that request was released unused and phone 2 was requested again.

## Deviations (named)

0. Extra read-only `dumpsys activity` calls (service named, output discarded or unused): b1 end, dafter (`services`), g1e. The g1 confirm-3 poll loop delayed the third accept (T0 of the N1 series) by about 2 minutes after the notice appeared.

1. `fixture-push.ps1` writes only to `/sdcard/Download`, so every fixture went there, not to a sub folder; all removed by exact name, absence confirmed by exact `ls`.
2. Three lease tokens were lost at the start (an empty token file from a PowerShell `Set-Content -NoNewline` misuse); those leases (`pr1204-build`, `pr1204-phone`, `pr1204-phone2`) lapsed unreleased. Phone 1's later request `pr1204-phone1` was released; `pr1204-p2b` is the working one.
3. Close: the helper `end` has no `--clean` flag in this checkout (usage `end --request --token [--run]`); it ran with the same run folder as `start`, answered `status ok, needsReset false, released`.
4. Row C: two stray `dumpsys window` calls (c1) listed other apps; no input went anywhere else; later briefs forbade `dumpsys window`. In g1e one such call was denied by the classifier before it ran.
5. Row C2 imported instead of showing a cancelable confirm (see C), so the profile changed from 485 to 20 characters mid-run.
6. The `dafter` dispatch stopped at 27 minutes: caller 2 has 1 run AFTER against 3 BEFORE.

## A. #1171 (TS/page route forced: `risu-measure-native-identity=mismatch`)

Both restore runs (A1, A3) have `native route: sample mismatch` and no `native route: copy started`; the export (A2) has no route note.

A1 import, `mid.bin` (7,257,265,255 B, 40,177 entries, device sha256 `830900f0...e362`) on MEASURE head: read 6921.1 MiB in 77.7 s (about 89 MiB/s); third confirm stood about 30 s; copy 357.3 s (about 19.4 MiB/s; 41 to 49 s per 5,000 entries; 85, 87, 92 s per 10,000); accept to reload about 8.9 to 9.1 min (the confirm text said about 40 minutes); Home `Characters (485)`; assets 40,120 (backup walk said 40,177; the 57 difference is not explained), `risu-write-*.tmp` 0. Peak PSS (`dumpsys meminfo` TOTAL): 462,353 KiB at 10:08:20 (copy phase); sampler app peak 438,440 KiB, sandbox peak 607,845 KiB (10:05:44); minimum 133,922 KiB before the pick. Free space 96.2 GiB before, 82.4 GiB after the import.
A2 export (same profile, one export to `local-20261202.bin`): oversize confirm for two items (500.0 MiB `.onnx`, 200.0 MiB `.mp4`) shown; written and reopened size both 7,298,142,882 B, device sha256 `c864485e...da6e`; writer open to close 522.06 s (about 13.3 MiB/s), export start to close 560.48 s (about 12.4 MiB/s); peak PSS 316,924 KiB (meminfo TOTAL, 10:17:04), sampler app peak 299,579 KiB, sandbox peak 624,718 KiB. Per 5,000-asset marks 58.1, 64.9, 55.5, 49.2, 99.3, 54.0, 55.9, 51.4 s. Stub phase: `stubReadMs=4623 stubEncodeMs=594 store2BatchMs=21853`. The ring notes after `import commit start` were lost to the reload (A1 commit-phase timing unobserved); store-key `risu-write-*.tmp` count not measured in A1. App-root tmp count NOT MEASURED (`plugin:fs|read_dir` of the root answers `forbidden path`; `/sdcard/Android/data/<package>/files` does not exist).
A3 second restore (`mid2.bin`, 7,504,134,395 B, sha256 `77D46867...697B`) killed with `am force-stop` at 27.2 percent of the copy (1947.8 of 7156.5 MiB; ring: copy 10000 of 40177 entries). After relaunch: Home `Characters (485)`; no sheet, dialog or confirm at 7.8, 14.5, 19.8, 62.7 s; store keys 6,273 before and after, same sha256 `75320785...0567`; store `.tmp` keys 0; `risu-write-*.tmp` in assets 0; assets 40,120 to 51,732 (+11,612, a different sorted-name hash); app-root tmp count NOT MEASURABLE. Ring after boot: `store2 clean-up: status=done deleted=0 batches=0`.

## B. #148 D3 (restore point whose locked field differs from the slot)

Read of the restore-point contents without writes: IndexedDB `risuPresetKeep`, store `records`. `presetFieldLocks` is global (not per preset); the `["sampling"]` lock from B1 was still set when P2 was created.
B1 (preset `D3x-P1`): slot S and working copy W both 80/500; manual point M1 = 80/500; then W and S 120/600; lock Sampling; restore M1 (confirm `Restore "D3x-P1" to ...? The current settings are saved as a restore point.`). After: W temperature 120 (locked, kept), W maxResponse 500 (restored), S temperature 80 (the point's value; it read 120 before), S maxResponse 500. The `Before restore` point holds the pre-restore slot (120/600).
B2 (preset `D3x-P2`): with the lock on, an edit of the locked temperature to 90 was accepted (slider not disabled): W 90, S stayed 80. Point M2 stored slot 80/500 (equals the slot at restore time; JUDGEMENT: it therefore does not separate slot-restore from slot-keep for temperature). After restore: W 130 (kept) / 500, S 80 / 500; `Before restore` stored 80/700.
B2 setup: P2 was created while the global lock was still set (W 120, S 100); the order was reworked to unlock, set 100 then 80/500, then relock. The runner's remark that M2 equals the slot is an observation of equal values only.
Left behind (disposable): presets `D3x-P1`, `D3x-P1 Copy` (a mis-tap on the Copy icon), `D3x-P2`; one field (Max Context Size on P1) was mis-set to 500 and reset to 16000 through the UI before the rest of B1; no restore point was taken between the mis-set and the reset.

## C. #1172 count notice

C1 `a150k.bin` (150,027 entries, 633,974,247 B, sha256 `93a8c10e...74a1`): third confirm text, exact: `This backup holds 150027 files. Because of the number of files, importing it on this phone may take a long time. Keep the app open until it finishes.` / `The import needs about 1.3 GB of free space on this phone. About 85.7 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue?` (NO / YES). No minutes figure and no saved-data-size sentence. NO tapped: no card, assets 51,732 before and after.
C2 `a19999.bin` (19,999 entries, 86,297,466 B): no third confirm appeared after the two "All current data will be lost" confirms; the progress card (Read the backup, Copy files) was up at the first poll about 4 s after the pick. The import ran: Home `Characters (20)`, assets 51,732 to 71,730 (+19,998), picker tap to Home about 2 min 20 s. A sub-second confirm cannot be excluded (poll gap, about 4 s).
C3 `mid.bin` (7.26 GB, 40,177 entries; both triggers true, so it does not isolate the byte trigger): minutes notice `This backup holds 40177 files. From now, importing it on this phone may take about 40 minutes, or longer. ...` with the free-space sentence (`needs about 8.5 GB`, `About 85.6 GB is free`) and the saved-data-size sentence (about 32 MB). NO tapped: assets 71,730 before and after.

## D. #1173 per-caller wall time, before (pre-#1177 `a23196b9`) against after (head `e7029c07`)

Wrapper: `HTMLCanvasElement.prototype.toBlob` and `toDataURL` installed over CDP plus `addScriptToEvaluateOnNewDocument`; the pre build calls `toBlob` for these callers, the head build `toDataURL`. Output sha256 of caller 1 identical in all six runs: `324271a4d7cfb618a479a443fba82f541245db541ea39c2b346603a8b7b20b8c` (PNG, IHDR 1182x886, 1,700,907 B). Fixture `r1204-synth.png` (2,639,603 B).

| Caller | Build | runs | encode ms (wrapper) | end-to-end A ms (arm to inlay img) | end-to-end B ms (encode start to img) |
|---|---|---|---|---|---|
| 1 inlay attach | before | 1 (cold), 2, 3 | 13266.6, 13215.8, 4224.7 (median 13215.8) | 14565.1, 14333.5, 5445.6 | 13799.3, 13614.4, 4697.8 |
| 1 inlay attach | after | 1 (cold), 2, 3 | 197.5, 112.3, 151.9 (median 151.9) | 1126.7, 1159.9, 1342.8 | 415, 397, 574 |
| 2 charx jpeg export | before | 1, 2, 3 | 3.2, 1.7, 1.9 ms (4x4 canvas, 856 B JPEG) | SAVE tap to "Exported" about 54.2 s, 50.9 s (run 1 not timed) | n/a |
| 2 charx jpeg export | after | 1 only | 1.7 ms (4x4 canvas, same 856 B, same sha256 `a5f16ea3...8f80`) | export finished within about 40 s after SAVE (not timed finer) | n/a |
| 3 NovelAI director reference | both | NOT RUN | n/a | n/a | n/a |

Run 3 of caller 1 BEFORE was 3 times faster than runs 1 and 2 with the same input; no cause established. Column A includes the adb tap latency and the picker return (the marker is set before the adb tap); B is page-side (`Date.now` at the encode call and at the img mutation). BEFORE run 1 was cold, about a minute after launch. The `dafter` dispatch recorded 494 further 4x4 `toDataURL` calls in the caller 2 window (display path, not this row). Caller 2's canvas is the 4x4 synthetic portrait, so the large-portrait case is NOT RUN; caller 3 is only reached inside a NovelAI image-generation request with credentials (Wi-Fi off, no mock reverse allowed). Caller 2 AFTER runs 2 and 3 NOT RUN (27 minute cap).

## E. #1145 G0 (grant lifetime of a data URI)

e1 NOT RUN: `__risuTaniumImportPickHost` is `undefined` on the listener-mode APK (`__risuTaniumHost`, the WebMessageListener channel object, is the only interface object; about 20 other `__risuTanium*`/`__risu*` window properties exist, none of them a legacy `*Host` bridge; the source has both `addWebMessageListener` and `addJavascriptInterface(ImportPickBridge(), "__risuTaniumImportPickHost")` in `MainActivity.kt`, and the cause of the missing object was not investigated). e2 ran on the feature build with the channel helper from PR #1195's `STAGE_K_HANDOFF.md` (`take` only; no K code in the APK): knob `risu-measure-native-identity` removed (read null); arm + file input click in the same evaluate; picker "Downloads", search by exact name, `g0-64mib.bin` (67,108,864 B, sha256 `DE1AB3EA...DD7A`). `take(token)` replied in 19 ms with a string; shape `content://com.android.providers.downloads.documents/document/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2Fg0-64mib.bin` (118 characters, percent-encoded). `native_import_open_uri` / `native_import_sample`:

| Time after take | open_uri | sample |
|---|---|---|
| immediately | ok, 57 ms, size 67108864 | ok, 8 ms, 1 window, base64 length 5464 |
| about 30 s | ok, 35 ms | ok, 7 ms, first 64 chars equal |
| about 5 min 6 s | ok, 45 ms | ok, 7 ms, first 64 chars equal |

`native_import_close` ok, 21 ms, reply `null`. Second picker provider (media documents): not offered without listing folders; NOT RUN. No import was started.

## F. #1155

Row 1 (query-activities): NOT RUN. Every form contains the word `content`, which the guard's DZ-11 refuses; no variant tried; guard and manifest untouched.
Row 2 (f1): NOT RUN at the tap step. A `MEDIA_SCANNER_SCAN_FILE` broadcast with a `file://` URI was allowed (exit 0, `result=0`); after 60 s, Samsung My Files' own search, from the root and inside Downloads, showed no row for `r1204-synth-note` (64 B, sha256 `7FBCFFAA...4032`, present by exact `ls`). The same answer came in 1203 run6 and run6b. Step 2c (the app's own save dialog) was skipped because 1203 run6b already tried it. No tap, so action, dat, typ, flags, component and chooser are UNOBSERVED; "no START" is not established.

## G. #1154 N1: 150,027-entry assets-only file on the feature build (route native, workers 1)

Knob `risu-measure-native-identity` removed beforehand; `risu-measure-import=on`. The feature is proven (JUDGEMENT, from these notes): `native stage w` notes for all 150 windows and a `native stage totals` note. Ring notes: `native check: 18 headers, 18 reads, 794 ms`; `measure cross-check: agreed, 150027 entries`; `native route: copy started, 150027 entries, workers 1`; `native route: copy ended done, written 150026 present 0 invalid 0`.
`native stage totals files=150026 elapsedMs=6115779 dirSyncMs=4.3 sourceRead=0.03ms(max 6.5) create=9.44ms(max 34.0) write=0.08ms(max 1.4) sync=4.31ms(max 89.4) rename=26.79ms(max 83.4) other=0.11ms(max 6.5)` (per file).
Accept to reload about 6,159 s (about 102.7 min, +/- 6 s); copy phase 101.9 min; no further question after the copy. After: Home `Characters (20)`, assets 71,730 to 221,756 (+150,026), `.tmp` names 0. `mount` of `/data` (one guard-allowed try): `/dev/block/dm-3 on /data type ext4 (rw,seclabel,nosuid,nodev,noatime,journal_checksum,noauto_da_alloc,...)`. Battery 32.2 C at the start, maximum 39.6 C (never above 42 C); the CPU thermal zone was 32.1 C before the start (the 36.0 C gate was met) and read 45 to 48 C during the copy.

Per 10,000 entries (page ms; minutes from accept; window = the 1,000-entry window ending at the mark; last 5 windows = the preceding 5,000 entries; stage columns are per-file ms in that window):

| entries | page t ms | min | window ms | last 5 windows ms | create | sync | rename | batt C |
|---|---|---|---|---|---|---|---|---|
| 10000 | 1177062 | 3 | 18181 | 88586 | 3.63 | 2.60 | 11.78 | 33.2 |
| 20000 | 1365715 | 6.2 | 19687 | 96333 | 3.99 | 2.71 | 12.82 | 34.5 |
| 30000 | 1576429 | 9.7 | 24539 | 109823 | 5.13 | 3.51 | 15.72 | 35.8 |
| 40000 | 1868600 | 14.6 | 23658 | 116112 | 4.84 | 3.05 | 15.60 | 36.8 |
| 50000 | 2206731 | 20.2 | 25778 | 159568 | 5.24 | 3.24 | 17.12 | 37.4 |
| 60000 | 2580895 | 26.4 | 48237 | 235044 | 11.61 | 5.63 | 30.71 | 37.9 |
| 70000 | 2948404 | 32.6 | 51360 | 216679 | 12.47 | 5.69 | 32.91 | 38.4 |
| 80000 | 3360436 | 39.4 | 31813 | 160423 | 6.54 | 4.06 | 21.04 | 38.4 |
| 90000 | 3876554 | 48 | 40557 | 253678 | 9.26 | 4.31 | 26.76 | 38.2 |
| 100000 | 4227086 | 53.9 | 37906 | 176606 | 8.35 | 4.14 | 25.23 | 39.1 |
| 110000 | 4749532 | 62.6 | 64188 | 317656 | 15.94 | 5.71 | 42.24 | 38.9 |
| 120000 | 5333027 | 72.3 | 38233 | 257529 | 8.21 | 3.99 | 25.86 | 38.4 |
| 130000 | 5727530 | 78.9 | 40173 | 199598 | 8.62 | 4.01 | 27.37 | 39.5 |
| 140000 | 6435041 | 90.7 | 73754 | 365472 | 18.59 | 5.65 | 49.23 | 38.9 |
| 150000 | 7117415 | 102 | 77261 | 308258 | 19.51 | 5.62 | 51.85 | 38.5 |

`sourceRead` (0.02 to 0.03 ms), `write` (0.06 to 0.11 ms) and `other` (0.09 to 0.14 ms) per file stayed flat in all windows. Per 1,000 entries the window time was 16.6 s at the first window and 18.2 s at 10,000, 24 to 26 s near 30,000 to 50,000, then alternated between a low phase (about 23 to 40 s) and a rising high phase (about 51 s near 70,000, 64 s near 110,000, 74 to 77 s near 140,000 to 150,000). INFERENCE from the table: rename carries most of the growth (11.8 ms per file at 10,000 to 51.9 ms at 150,000), then create (3.6 to 19.5 ms) and sync (2.6 to 5.7 ms). The 150 per-window rows are in `g1e\windows-all.csv` and `g1\ring-union.jsonl` (169 records, none missing; the ring saver logged `timeout` entries around commit and reload, no record lost).

## State left

Installed: MEASURE + feature build (signed sha256 `3C9B3E98...2C2E`), test-key signed, app foreground with the disposable synthetic profile (20 characters, assets 221,756, disposable presets). Phone files removed by exact name (`mid.bin` by this session after the last dispatch, the rest by the runners): `mid.bin`, `mid2.bin`, `a150k.bin`, `a19999.bin`, `g0-64mib.bin`, `r1204-synth.png`, `r1204-synth-note.bin`, every export; forwards and reverses empty; `net-status` off. Lease `pr1204-p2b` released by the helper `end` (`needsReset false`); the renew loop stopped. Host fixtures and APKs stay in `%TEMP%\risu-phone-rows-1204\`.

## Open for lane A (not judged here)

- Row F row 2 and row 1 remain open (My Files search finds nothing; row 1 blocked by DZ-11).
- Row D caller 3 and the large-portrait caller 2 case; caller 2 AFTER runs 2 and 3.
- Row C isolating the byte trigger (a file above 1 GiB with fewer than 20,000 entries) and the 19,999-entry confirm (none seen).
- Row E: second picker provider; app-root tmp counts (A2, A3) are unreachable on a release build.
