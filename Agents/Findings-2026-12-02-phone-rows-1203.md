# Findings: phone rows 1203 (#1171 memory and kill-mid-write, #148 stage C device rows D1 and D3 to D5, #1155 My Files intent)

Date 2026-12-02. Session: phone-rows-1203 (Sonnet orchestrator; one Sonnet device runner at a time, role `sonnet-coder` as registered). Refs #1171, Refs #148, Refs #1155. No closing keyword.
Raw files, per-dispatch result files (`pr1203-run1-result.md` to `pr1203-run6b-result.md`), result dirs, samplers' series and screenshots stay in `%TEMP%\risu-phone-rows-1203\` (not committed). The runners recorded observations only; the judgement lines are this session's, marked JUDGEMENT.

## Builds, device, leases

| Build | Source | Kind | sha256 | Checks |
|---|---|---|---|---|
| MEASURE release (unsigned as built) | origin/main `f2133bca92c2fafa28cee61ddab2087f300e2d48` | release, `-Measure` (`VITE_RISU_MEASURE=1`), MEASUREMENT build, not for the release key | `072192056D0B86B05A15C7C501262B7D2714946C22B7BE498C7C5C610CD40E4B` | `commit.head` as listed; build `result.json` says `dirty: true` for this build (the cause was not recorded and the scratch worktree is gone, so it cannot be re-checked; the `git diff --ignore-cr-at-eol` empty check is UNVERIFIABLE now) |
| MEASURE, test-key signed, installed | same | `sign-install.ps1` | `F67888B6CD09A206BDA6F7E9DD02FE7FECB136E6A6EC34E1E857474C2719D369` (cert sha256 `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`) | `apk-readback` of the installed `base.apk` matched in run1b to run3b (run1 had no start readback and its end readback was the debug APK, the install having failed) |
| NORMAL release (unsigned as built) | same | release | `15CB3F4551AFB079D814618FCA5D8DF7FE390C6EA9125725A10D86A029796972` | same head; `dirty: false`; eol-only `AndroidManifest.xml` and `gradlew` in `git status`, `git diff --ignore-cr-at-eol` empty |
| NORMAL, test-key signed, installed | same | `sign-install.ps1` (update over the MEASURE build, same key) | `151EF0C3AED89B5932D6E91F6744E269F29BBB4E5ED6A06748F21C06103950D6` | `apk-readback` matched at start and end of run4, run4b, run5, run5b, run6, run6b |

Builds ran in a scratch worktree under `%TEMP%` (detached HEAD, `node_modules` junction, the gitignored `generated` Kotlin folder and `proguard-tauri.pro` copied from the main checkout, nothing else), heavy-job slot B, `android-build` lease `pr1203-build` (released before the phone lease). The scratch worktree was removed afterwards (junction removed non-recursively). The two APKs and the fixtures stay in `%TEMP%\risu-phone-rows-1203\apks\` and `...\fix\`.

Device: phone 2, SM-N960N, serial `2ac80128013f7ece`, viewport 411x773 CSS px, WebView Chrome/156.0.8078.47, Android 10. Lease `pr1203-phone` (pool `note9`, ports 6310 to 6329; only 6311 was used). Wi-Fi off (`wifi_enabled=off associated=no validated=no`) at every read; `reverse --list` and `forward --list` empty at the start and end of every dispatch. Fold 7 and Tab S9 were not touched.

Reset: the lease grant said `resetRequired=false` but the previous holder's debug base APK (signed with the debug key) was installed. The reset helper `start` ran with status ok and `pm clear` ran; the install then failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Under MC-3874 (Note 9, synthetic data, profile just cleared) the next dispatch (`run1b`) ran one guard `uninstall io.github.yor42.risutanium` and installed the test-key build. The mismatch output, the debug `base.apk` hash read back before (`5bef0af44ca806b8916dea1589c54fce67d3a216fba96b4c9810655fd6038eb9`) and the pinned hashes are in `pr1203-run1-result.md` and `pr1203-run1b-result.md`.

Close: helper `end` at the end answered STOP ("no start baseline for this request and phone in the run folder": the `start` baseline lives in `run1\reset`, the `end` was given another run folder) and released WITHOUT `--clean`, so the phone carries `needsReset` for the next holder. The phone holds the NORMAL build with the small profile (see "State left"). My error, recorded here; nothing was hand-edited to repair it.

## Deviations (named)

1. Ticket asks `fixture-push` to a scratch directory under the app's allowed test location; `fixture-push.ps1` writes only to `/sdcard/Download`, so all fixtures were there (`mid.bin`, `mid2.bin`, `risu-pr1203-export.bin`, `risu-pr1203-small.bin`). All were removed by exact name; absence confirmed by exact `ls` (run4 for the big ones, run5 for small, run5b for the `.rtb`, run6/run6b for the C fixtures).
2. Dispatches were registered with role `sonnet-coder` because the controller refuses a different native role than the registered route; the brief template names `device-runner` for the same work.
3. The 30 minute dispatch cap forced splits: run1 (reset, install failed), run1b (uninstall, install, push), run2 (import), run3 (export + push second fixture; about 40 min wall clock), run3b (kill-mid-write), run4 (D1), run4b (D3 + Korean), run5 (D4; D5 stopped at the cap), run5b (D5), run6 (C), run6b (C2 retry).
4. Row A `peak app PSS`: the Android 10 `dumpsys meminfo` of the package covers the main process only; the WebView renderer ("sandbox") is a separate process. Both are reported: `pss-sampler.ps1` columns (app, sandbox, about 1.6 s spacing in practice because each cycle makes guard calls) and a runner-written `dumpsys meminfo io.github.yor42.risutanium` TOTAL logger (about 1 Hz).
5. The `risu-write-*.tmp` count: the app's temp sweep runs on the app data root (`app_fs.rs`), and the page's `plugin:fs` scope refuses the root (`forbidden path`). Temps were counted in `assets` and as `*.tmp` store keys only. The root-level count was NOT read.
6. D4 method: the plan names none; a CDP-injected fault was used (named below). D5 route: the settings-only `.rtb` scope is only in the settings-shell backup chooser, reached through the "settings shell preview" toggle (turned on for the export and import, restored afterwards).
7. Restricted-folder rule: crops and screenshots in four dispatches showed other file names (run2 raw picker screenshot and drawer shot viewed to find the fixture; run3 crop `c01-bottom.png` and `c03-name-field.png` showed one other file name each; run6 a Downloads first-row crop showed one `local-...bin` name and a breadcrumb showed `risu-dq15`; run6b an over-tall save-dialog crop showed `home500.bin`). None of the names was recorded in a result file. Raw full-screen screenshots were saved and not deleted ("never delete raw run files"); later dispatches were told to use the picker's own search and crops only. Playground phone, synthetic data; recorded as breaches of the folder rule.
8. Stray calls: run2 sent `shell cat /proc/net/unix` and `shell dumpsys window` through the guard (no refusal, output discarded). run4 sent one malformed `adbg.mjs fixture-push` (no adb call). run4 also printed the dispatch JSON containing the lease token into the runner's console by a mistaken redaction regex; the token reached no file or guard log. The lease was released at the end, which ends its validity.
9. Run5 also made a disposable `D5-1 Copy` preset by mis-tap and created and deleted a probe IndexedDB database `x` in the page origin. Run3b's restore confirm said about 73.8 GB free and 8.8 GB needed. The lease grant's `resetRequired=false`, the Android version and the port range come from the briefs, not measured results.
10. CDP taps in run2 and run3 did not run `elementFromPoint` before each tap (one explicit check each); later runs checked before every delete or restore.

## Row A: #1171 (PR #1175) with the MEASURE build

Source: `Agents/stages/1171/STAGE_HANDOFF.md`, `Agents/mc/1171.md` (code bound `androidAssetPeakBytes(ANDROID_ASSET_BATCH_LIMITS)` about 227 MiB, upper bound with the bridge copy at one byte per character).

### Fixtures

`mid.bin`: `synth-bin-gen.mjs --scale mid --seed 1337`, 7,257,265,255 bytes, sha256 `830900F064E1D4F3733513D48B7D0A663CBBEC8143D918D05377730BB370E362`, 40,177 entries, 40,120 assets (a 200 MiB and a 500 MiB asset among them), 485 characters after import. Free space read before the push: about 95.9 GiB (`df /data`); the app's own confirm said about 8.5 GB needed and 95.7 GB free. This is the largest synthetic tier of the generator (`mid`); a bigger fixture was not made. `mid2.bin` (seed 1338): 7,504,134,395 bytes, sha256 `77D468673ED77BCAE7C7B0AF9569203D5BC9C4E34DDE3E3E5A8BAC11E98A697B`.

### A1 import (run2, MEASURE build, clean profile, `risu-measure-import=on`)

Accept to reload about 556 s (pick to reload about 656 s). Third confirm: "This backup holds 40177 files ... may take about 40 minutes, or longer ...". Phases from the MEASURE ring: read phase (pick to "scanned") 88.9 s for 6,921.1 MiB = 77.9 MiB/s (includes the native check and cross-check); copy phase 364.6 s for 6,883.4 MiB = 18.9 MiB/s; "assets copied" to commit start 18.5 s; commit start to reload about 167 s with no ring mark inside it. The ring shows `native route: copy started, 40177 entries, workers 1` and `copy ended done, written 40120`: the copy ran the Rust native-copy route, NOT the TS 8 MiB x 4 asset pipeline. Result: Home `Characters (485)`, `assets` 40,120 (all names 64 hex), `risu-write-*.tmp` in assets 0, no omission dialog, 40,120 written and 0 invalid by the ring.

Peak memory (KiB / 1000 as the runner wrote them; in MiB, divide the KiB by 1024: read 242, copy 233, load/commit 241, whole 291 for the sampler app column; sandbox 284, 288, 499. The "rest" cells are series minima, not a measured rest; the meminfo rest before the import was about 191 MB):

| Series | Series minimum | Read phase peak | Copy phase peak | Load/commit peak | Whole peak |
|---|---|---|---|---|---|
| Sampler app column | about 139 min | 248 MB | 239 MB | 247 MB | 298 MB (about 3 s after the reload, start-up) |
| meminfo TOTAL PSS | about 191 MB | 251 MB | 240 MB | 258 MB | 295 MB (after the reload) |
| Sampler sandbox (renderer) | about 151 min | 291 MB | 294 MB | 511 MB | 511 MB (load/commit, 16.7 s after the copy ended) |

Native Heap PSS peak 60.6 MB (read phase); Java Heap peak 15.2 MB.

### A1 export (run3, MEASURE build, the imported profile)

"Save Backup Locally" `.bin`; oversize confirm shown first ("2 items in this backup are larger than 100 MiB ..."), accepted. Output `risu-pr1203-export.bin` 7,298,142,811 bytes, device sha256 `778cd004abcddde19a91063a248a3d6f7a8ac3ffdc05ddcc4398632c943bf8cc`. Writer opened to closed 526.7 s = 13.2 MiB/s (13.9 MB/s); export start to closed 615.4 s including the confirm wait and the manual save dialog. Ring: 40,120 assets, `batched=39998 fallback=122 missing=0`, `database written`. Peak memory: sampler app column 338,839 KiB at about 276 s after the Save tap (assets 20,000 to 25,000); sampler sandbox 594,994 KiB about 15 s before the writer closed; meminfo TOTAL PSS 319,963 KiB at the moment the writer opened (about 2 s after the Save tap); pre-export baseline about 210 MB; Native Heap peak 98.2 MB; Java Heap peak 30.7 MB.

The export writer is the 4 MiB writer (`exportWriters.ts`, left alone by #1171), so the export row does not exercise the 8 MiB asset batch limits.

### A2 kill-mid-write (run3b)

Profile BEFORE: `Characters (485)`, assets 40,120 (sorted name sha256 `7528b8f5...cc30`), store keys under `store2/` and `database/` 6,272 (sha256 `2b28ad77...bd3`), `.tmp` keys 0. Restore of `mid2.bin` through "Load Backup Locally" (three confirms). `am force-stop` (exit 0, `pidof` empty) during the copy phase at counter 1,567.9 / 7,118.8 MiB (22.0 percent), about 130 s after the accept. Relaunch 24 s later: Home, same first and last character names, `Characters (485)`, no dialog, no "Finishing an interrupted restore" sheet at 6 s, 12 s or 107 s page time; store keys 6,272 with the same hash, `.tmp` keys 0, `risu-write-*.tmp` in assets 0; boot clean-up `deleted=0`. Assets 49,483 (BEFORE 40,120, +9,363), sorted name hash different. Only one kill was done (time limit); the row asked for roughly 15 to 40 percent.

### JUDGEMENT, Row A

- Peak app PSS against the bound: NOT TESTED. The import copy ran the native Rust route, and the export uses the unchanged 4 MiB writer, so neither run exercised the 8 MiB x 4 TS asset pipeline whose bound is about 227 MiB; the handoff's owed row 1 (8 MiB x 4 in flight, compared with the bound and with "the 4 MiB case about 70 MB lower") is therefore still owed and needs a restore that takes the JS route (the earlier phone-measure findings say it runs only when the native route is refused). What these runs do show: main-process PSS about 240 to 260 MB through the three import phases (about 100 to 120 MB above the series minimum of 139 MB, about 50 to 70 MB above the 191 MB at-rest reading), a 298 MB start-up peak after reload, renderer peaks of 294 MB in the copy phase (143.7 MiB above its 150.8 MB minimum, which alone is 62 percent of 227 MiB), 511 MB at load/commit and 595 MB in the export (inside its last asset leg, assets 35,000 to 40,000, by the ring's clock offset; the 98 MB native-heap peak fell between assets 25,000 and 30,000). One phone, one run each, no repeat.
- Transfer rates: import copy 18.9 MiB/s (native route, 40,120 files of mean about 171 KB) and read phase 77.9 MiB/s; export 13.2 MiB/s through the 4 MiB writer. These are NOT comparable with the `write_chunk` micro-measure (R2 in `Agents/Findings-2026-12-01-phone-measure-run.md`: 8 MiB x 4 in flight 34.7 to 41.8 MiB/s), which writes to scratch keys, so no regression is implied. Baselines that exist elsewhere and were not re-compared: R2's 1 MiB rows (4 in flight 10.6 to 31.1 MiB/s) and PSS rows (8 MiB 337 to 346 MB vs 4 MiB 249 to 263 MB, main process), DQ-R15's `spike.bin` read counter (about 60 MiB/s) and the copy windows in `Findings-2026-12-01-1154-native-copy-slowdown.md` (not read by this session). No before/after ratio is claimed.
- Kill-mid-write: previous profile intact (names, characters, store keys and their hash identical), no partial key found in the store key set, no `*.tmp` in assets or among store keys, no recovery sheet. NOT established: absence of `risu-write-*.tmp` at the app data root (outside the page's fs scope). OPEN: 9,363 asset files from the killed restore remain in `assets` after the relaunch (names all 64-hex). They were not read for references; whether the app's asset GC removes them later was not observed. Whether this is acceptable is for lane A (presumably the commit order writes assets before the database commit; not verified here).
- Row A part 1 is complete as a measurement (one run each) but does not answer the owed #1171 row. Part 2 (kill mid write) is done once at 22 percent; a second kill at another counter and the root-level tmp count are owed.

## Row B: #148 stage C device rows (NORMAL build, small.bin profile: 50 characters, 2 presets)

Sources: `Agents/stages/148/PLAN.md` ("D1..D5"), `Agents/stages/148/STAGE_HANDOFF.md` (C section).

### D1 (run4, classic and Studio)

Classic list (Settings > Chat Bot > Others > Presets; Recently deleted section) and Studio ("Manage presets" sheet, Studio preview toggled on in Accessibility). Disposable presets named `D1-classic-1/2`, `D1-studio-1/2`, each checked by name in the same read as the tap.
- Delete confirm text: "Do you really want to remove: <name>" with NO/YES; no "cannot be recovered" line (store available). Seen in classic and Studio.
- Delete, `am force-stop`, relaunch: the entry is still listed under Recently deleted ("Deleted today / Restore / Delete permanently") in both UIs; the main list lacks it.
- Restore: no confirm dialog; toast "Preset restored."; the preset is back in the main list with the same name (classic and Studio).
- Restore, then `am force-stop` 189 to 216 ms after the toast (touch to force-stop about 0.64 to 0.97 s), relaunch: the entry is listed again in Recently deleted and the preset is absent from the main list (classic `D1-classic-2`, Studio `D1-studio-2`).

### D3 (run4b, classic UI; lock group "Sampling")

Active preset `Synthetic Preset 0`. The Sampling lock stored as `presetFieldLocks = ["sampling"]`. Working copy W and slot S read through the database chunk (reads only). Sequence: lock; edit Max Response 500 to 600 (automatic point "Before editing" appeared); "Save restore point" (toast "Restore point saved."); Max Response to 700 and the locked temperature to 146 (the lock did not make the control read-only; the edit was accepted, W temperature 146, slot kept 80); restore the manual point: confirm text `Restore "Synthetic Preset 0" to Dec 2, 2026, 1:31 AM? The current settings are saved as a restore point.`; after: toast "Preset restored.", new point "Before restore"; W `{temperature 146, maxResponse 600}`, S `{temperature 80, maxResponse 600}`, locks still `["sampling"]`.

### D4 (run5, injected fault)

Method (not an app-state edit): over CDP, `Page.addScriptToEvaluateOnNewDocument` redefining `IDBFactory.prototype.open` (async error) and `databases` (reject), then `Page.reload`; confirmed in the page (`indexedDB.open("x2")` errors, the app called the injected open 7 times). With the fault: the Recently deleted section shows the notice "Restore points are not available right now."; the delete confirm for `D4-1` shows "Do you really want to remove: D4-1" plus the line "This preset cannot be recovered after deletion."; after YES only the "Saved" toast, the preset is gone, no Recently deleted entry. After removing the injected script and reloading the confirm for `D4-2` has no unrecoverable line. Earlier injection attempts without `Page.enable` or with a closed session did not take effect and are superseded.

### D5 (run5b)

`risu-pr1203-settings.rtb` (10,585 bytes, sha256 `fc61ac30...0faea`) exported through the settings-shell "Make a backup" chooser ("Settings only", `.rtb`); the native save dialog was driven by adb taps. After changing D5-1 Max Response 1000 to 1200 the merge was imported ("Restore from a backup file"; two legacy confirms, then the picker found the file by name search; merge confirm: "Restore the settings in this backup? 166 settings, 7 bot presets, 1 memory preset and 0 new translator presets will be merged ... The app reloads afterwards."). After the reload D5-1 read maxResponse 1000 (the file's value). The Restore points sheet then listed `Before import` (1:47 AM) and `Before editing` (1:45 AM). Restoring `Before import` (confirm text as in D3) brought W and slot to maxResponse 1200 (the pre-import state).

### Korean wording for the E3 point (reported, not changed)

On screen in Korean (language switched through the settings select, restored to en): the "Before import" point reads **"가져오기 전"** (not "임포트 전"). Other strings seen: sheet title "복원 지점: <name>", button "복원 지점 저장", point labels "복원 전" (before restore), "수동 저장" (saved manually), "편집 전" (before editing), actions "복원" and "삭제", heading "최근 삭제됨", entry actions "복원" and "영구 삭제", "모두 삭제". Source `ko.ts` has `presetPointKindBeforeImport` = "가져오기 전".

### JUDGEMENT, Row B

- D1: matches the plan's expectations in classic and Studio, including the restore-then-force-stop case. The force-stop came 0.2 s after the toast (the brief asked for within 2 s; the plan only says before a save); no earlier cut was tried.
- D3: PARTIAL. The plan says restore writes the point's slot into the slot, locked groups included, and the working copy skips locked groups (#149); the working copy kept its locked value (146), as expected. The slot read 80 before and after, and the point's own temperature (inferred 80, its contents were not read) equals the slot's pre-restore value, so the data cannot discriminate. Needed: a point whose locked field differs from the slot at restore time. Side observations: the lock UI accepted an edit to a locked group's working copy; after the D5 settings merge W temperature stayed 146 while the slot read 100 (the file's value).
- D4: PASS by the plan's wording (confirm shows the line with IndexedDB unavailable; the lists show the unavailable notice). The method is an injected fault, named above; no app state was edited.
- D5: PASS by the plan's wording (merge with a same-id preset creates a `Before import` point; restoring it returns the pre-import value).
- Not covered: D2 (done earlier). A Studio-side lock note and the points' contents were not exercised.

## Row C: #1155 My Files `.bin` (NORMAL build)

Source: `Agents/Findings-2026-12-01-1155-myfiles-bin.md`, owed rows 1 and 2. The manifest was not touched and no Option A or B was applied.

- C1: the three `cmd package query-activities --brief ...` forms (with `-t application/octet-stream`, without it, and an authority-shaped URI) were each sent once and each refused by the guard with exit 89 (DZ-11, "cmd of a network, location or identity service (content*)"), because the arguments contain `content://`. Nothing was sent to the phone; no variant or fallback was tried. Which activities resolve for RisuTanium in each case is UNOBSERVED.
- C2: a 64-byte synthetic file pushed with `fixture-push.ps1` (run6) was not found by My Files' global search nor by its Downloads search (adb push does not register it with the media index; interpretation, unverified). The retry (run6b) wrote `risu-pr1203-c.bin` through the app's own save dialog (so a system app registered it); My Files' search again showed no result row. No tap happened, so no `START` line, `dat`, `typ` or "no START at all" is established. `logcat -c` through the guard exited 0. The app's `.bin` export in run6b was the "Without character assets" kind: 17,527,656 bytes, the app warned "This .bin leaves out data only this app uses ... 1 preset field lock" (Details / Cancel / Make .rtb instead / Continue with .bin) and noted "Not in the last .bin file: Preset field locks". The third C1 form (authority-shaped URI) was added by the dispatch; the 1155 findings list two. Files removed by exact name where they were in `/sdcard/Download`.

JUDGEMENT: C1 cannot run through the guard; either the guard's DZ-11 gets a narrow exception for `cmd package query-activities` with a `content://example.invalid/` URI (a maintainer ruling on a protected tool), or the same query is made from a non-guarded system (the PC's Android SDK `adb` against a phone is not allowed by policy). C2 is blocked by My Files' index and by the folder rule (the file cannot be selected without looking at a list). The facts the findings ask for (authority, mime or none) remain unknown. Rows 1 and 2 stay owed.

## State left

- Phone 2: NORMAL signed APK installed (`151EF0C3...50D6`), pid 31407 in the foreground on Settings; profile = `small.bin` import (50 characters), presets `Synthetic Preset 0` (Sampling lock on, three restore points), `Synthetic Preset 1`, `D1-classic-1`, `D1-studio-1`, `D4-2`, `D5-1` (active, max response 1200, three restore points), `D5-1 Copy`; Recently deleted `D1-classic-2`, `D1-studio-2`; Studio preview on; settings-shell preview off; language en. My Files left running in the background. No forwards, no reverses, no display or font override, no fixture on the phone. The lease is released without `--clean`; the next holder owes a reset.
- Disposable state to clear by the next reset: all of the above (synthetic only).

## Owed rows and leftovers for lane A

1. #1171 row 2: a second kill at another counter; the root-level `risu-write-*.tmp` count (needs a route the page scope allows, or a debug build); decision on the 9,363 unreferenced assets left by a killed restore (file an issue or accept as GC's job: not observed to be collected).
2. #1171 row 1: a repeat run and a 1 MiB baseline on the same fixture would be needed for a throughput comparison; none exists.
3. #148 D3: needs a point whose locked field differs from the slot, then restore (see D3 above).
4. #1155 rows 1 and 2: owed, see Row C. The guard DZ-11 blocks row 1.
5. The folder-rule breaches of deviation 7 and the token console exposure of deviation 8.
6. Helper `end` mistake (baseline folder): the phone needs a reset from the next holder.
