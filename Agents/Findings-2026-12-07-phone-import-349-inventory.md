STATUS: COMPLETE (read-only; no adb, no device touched; no repo write). Snapshot: worktree 349-phone-import at 8bb5ce790. gh read-only used for issue/PR text.

# #349 phone import batch: row inventory

## Summary (read first)
Refuted premises in the tracker wording:
1. DV-S8-1, DV-S8-3, DV-S9-2, DV-S9-3 are NOT phone rows. Row text (device-rows-s8-s9.md in b61/c128): S8-1 = Tauri desktop, S8-3 = Node server page on plain HTTP, S9-2 = PC Chrome web build, S9-3 = Tauri desktop. Only DV-S8-2 and DV-S9-1/4 were phone rows. S9-2 PASSED and S8-3 was observed on PC at fe8fe9580 (rtb1/rows/pc/result.md:1). Only S8-1 and S9-3 (Tauri native dialogs) remain, and both are PC rows. The S9 button/confirm text that S9-2/S9-3 quote ("Save RisuTanium Backup (.rtb)") is gone from the new Settings screen (same file, line 58), so these rows need re-wording.
2. #260 timing is already answered: threshold min(20%, 5 s) PASSED on 2026-10-29 on all 6 cells, both routes (dev1029/phone1/result.md:16,23-30), and again on cell C after CHORE-601 (c601-final/result.md:1,27).
3. Back on the .rtb password prompt is already answered with 2 reps on phone 2 (pr376c result.md:1, 16-17; pr376 result.md:12-13), not "partly".
4. DV11 was RUN (rtb1/rows/phone/result-s3.md:2,15): PASS with caveats (kill landed at the first 33% text, not proven mid-asset-copy; "skips copied assets" not observed). Tracker says NOT RUN/unticked.
5. D3 leg 1 and D10 dismiss leg were marked NOT RUN only because the runner chose the guard `file-chooser` verb (which intercepts the picker). The Note 9 profile does not block Back over a picker (the picker-visible input block is for restricted serials only, adbg.mjs:1116-1126, README r19). So "no route" is arguable; see rows.
6. SEND_MULTIPLE cannot be built through `am`: UNCERTAIN, from my knowledge of Android's `am` (no Uri-array extra). Verify against Android 10 am source before relying on it. Consequence: DV-7 mixed share and DV-S13-3 "together" have no adb route.

Verdict table

| Row | Proposal |
|---|---|
| #258 DV-7 mixed share | NOT RUN-no-route via am (SEND_MULTIPLE); RUN-partial via picker multi-select or My Files |
| #258 DV-8 .bin + photo | same as DV-7 |
| #260 CharX timing | STALE (answered 2026-10-29 and 2026-11); optional regression re-time |
| #274 copy as card | RUN on Note 9 (CDP available on test-key release); Tab S9 only if maintainer asks |
| DV11 | STALE-with-caveat; optional narrow RUN with F2.rtb (250 MB) |
| DV3 (>2 GiB open-with) | RUN (F6.rtb exists, via am VIEW + MediaStore URI) |
| DV-S13-1 | NOT RUN-no-route for agent (needs real provider share); maintainer by hand |
| DV-S13-2 | RUN via am VIEW (router test, not provider test) |
| DV-S13-3 | NOT RUN-no-route (multi-item share); cross-batch approximation possible |
| DV-S13-4 | RUN via am VIEW |
| S14a D3 leg 1 | RUN with a brief that allows one Back keyevent over the picker (else maintainer by hand) |
| S14a D5 | NOT RUN-no-route (cloud provider; network off by rule) |
| S14b D10 dismiss leg | same as D3 leg 1; en label read is also owed |
| S14b D11 | RUN-optional (timing window); NOT RUN acceptable |
| DV-S8-1 | PC Tauri row; NOT RUN (native dialog); not a phone row |
| DV-S8-3 | STALE (observed 2026-11-21) |
| DV-S9-2 | STALE (PASS 2026-11-21); row text partly outdated |
| DV-S9-3 | PC Tauri row; NOT RUN (native dialog) |
| DV-S8-2 step 2 | RUN (phone 1, needs SAF save dialog driven by guard pick+tap) |
| Back on password prompt | STALE (PASS 2 reps, 2 legs) |
| #372 TalkBack focus | RUN as Stage 0 diagnostic only; picker step needs guard pick+tap, feasible but fragile |

## Android import entry points (file:line)
- Manifest filters: src-tauri/gen/android/app/src/main/AndroidManifest.xml:34-41 (VIEW, scheme content, octet-stream/zip/x-zip-compressed), :42-48 SEND, :49-55 SEND_MULTIPLE (same three MIME types), :58-66 VIEW by pathPattern (.risum .risup .charx .byaf), :67-94 PNG/JPEG/JSON SEND/SEND_MULTIPLE/VIEW. launchMode singleTask (line 22). There is NO .rtb filter: a .rtb arrives only when the provider reports octet-stream or zip (result-s3.md:13).
- Host queue: OpenedFilesBridge.kt:97-141 (`enqueue`, `urisOf`: VIEW intent.data; SEND EXTRA_STREAM; SEND_MULTIPLE parcelable list; clipData).
- Page: src/ts/android/openedFiles.ts:389 `androidOpenedFilesImport` (called bootstrap.ts:503); rule header :5-8 (a backup restores only when it is the one backup of its batch and the drain imports nothing else, "in its batch or another"); restore: src/ts/drive/backuplocal.ts:2608 `restoreOpenedBackup`, :2657 `routeOpenedBackup` (backupRouter.ts:291).
- Settings picker: settingsRestore.ts:49 -> backupRouter.ts:347 `loadBackupFromPicker`; Welcome: settingsRestore.ts:114 (firstRun: true); boot/recovery picker: backuplocal.ts:2565 -> backupRouter.ts:200 `routeBootPickedBackup`.
- Character picker: src/ts/util.ts:273 `selectFileByDom`; opened-source import characterCards.ts:144-165 `importOpenedFiles` / opened sources.
- Export: src/ts/drive/rtbExport.ts:432,515.

## Which rows can bypass the system picker
Guard facts (Agents/Tools/device-guard/README.md, adbg.mjs):
- `file-chooser` verb (README:11): feeds the app's own `<input type=file>` over CDP; Note 9 serials only; file must be `/sdcard/Download/<name>` or `/sdcard/Android/data/io.github.yor42.risutanium/files/<name>`. Proven for Settings router, Welcome, boot offer, DV9, DV2/F6. It never shows the system picker, so it cannot test picker-return behaviour.
- `push` to `/sdcard/Download/<exact name>` and `rm -f` by exact name; names must avoid danger words (call, phone, sms, account, realm, recovery, wifi, contact...). Note: fixtures named c128-* worked.
- Open-with/share via `am start`: the restricted-serial templates are adbg.mjs:550-571 (VIEW with -d/-t, SEND with -t and one `--eu android.intent.extra.STREAM`, `--grant-read-uri-permission`, `-n io.github.yor42.risutanium/.MainActivity`; URI must be one `content://media/external/(images|video|audio)/media|file/<id>` or externalstorage document; MIME in a closed set incl. application/octet-stream, application/zip, image/png, image/jpeg, application/json). On the two Note 9 serials plain `am` is full control inside the danger zones plus the r17 closed character rule for `am` lines (letters digits space . _ : / % + = @ -), README:38. Evidence it works on a Note 9: #295 rows (phone 2 result.md:9,13-16) and pr376 route 1 (VIEW content://media/external/file/6019 -t application/octet-stream, result.md:7).
- MediaStore index step used by both: `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/<name>`, then `content query` for that name only to read `_id` (pr376 result.md:7; #295 result.md:9). An externalstorage document URI cannot be granted from the shell (SecurityException UID 2000, #295 result.md:9).
- Limits: the VIEW/SEND path tests the app's router with the display name from MediaStore (the file name), not a real provider's MIME/name. A SEND via `am` with a bare `_id` URI produced a name-less item ("6018") that failed format detection (#295 phone result.md:15); VIEW does not. Use VIEW for named-file rows, and prefer VIEW everywhere.
- Real file-manager route: r17 Samsung My Files helpers (phone 1 only; README:38). In the s3 run My Files' Downloads category stayed empty after MediaStore indexing and "내장 저장공간" is not an accepted pick text (result-s3.md:12), so that route is unreachable at present.
- Real system picker: guard `pick --name`/`pick --id` + `tap` (DocumentsUI) work (earlier 471b run, MC-2303); PICK-LOCK after the first no-match; the briefs' STOP rule prescribes one Back keyevent over a stuck picker (run-rules.md:42-48), so Back is not guard-refused on a Note 9.
- Phone state now: phone 1 holds the F6 synthetic profile with the stock APK (result-s5.md:52, then stock reinstalled). PC fixtures are on disk (below). Any run needs a fresh test-key release APK of current main (the last rtb APK is fe8fe9580; Settings Data page and export sheet changed since).

Common fixture sources (all exist now on the PC):
- fx\ = C:\Users\yor42\AppData\Local\Temp\risu-b715\b61\laneb\rtb1\rows\fx : F1s.rtb 4,671,978 B, R2.rtb 4,671,981, B.bin 4,389,173, F5s.bin, F4.jpg, N.png 73 B.
- fx2\ : c128-F1s.rtb, c128-B.bin, c128-backup.bin (F1 bytes = F7), c128-backup.rtb (B.bin bytes = F8), F2.rtb 250,907,524 B (500 chars, 514 assets, 210 MiB video inlay).
- fx3\F6.rtb 2,715,082,950 B (4x640 MiB inlays); F3src.bin 25 MB.
- Generators: Agents/Tools/save-gen/synth-bin-gen.mjs (.bin), rtbM6Fixture.harness.ts, the app's own .rtb export from a throwaway source profile (c128 s12r brief), mk.cjs/seed*.js in fx dirs. Do not run save-gen across the whole folder (rewrites goldens).
- CHORE-471 card fixtures: b61\stalled\amedia\laneb-471b\gen\make.mjs (c471-card.png/json/jpg/charx, c471-photo.png/jpg, c471-data.json, c471-bigphoto.png).

---

## #258 DV-7, DV-8 (CHORE-471, Android Share / Open with)
Source row text (plan-471-r2.md:376-377, b61/stalled/amedia): "DV-7 mixed share. Cards plus a photo: the cards import and the summary names the photo." "DV-8 (disposable profile). A .bin with a photo: the .bin is refused as not alone, the photo is 'not a card', and nothing is restored." Plan preamble :363: Note 9, synthetic profile, "Just once" in every chooser, destructive .bin probes only on a disposable profile.
Earlier answers: laneb-471b/result.md:25 "DV-7 and DV-8: NOT RUN. The picker needs a long-press for multi-select; adbg hold refused with exit 93 ... DV-8 also wants a disposable profile and the not-alone drain is the intent route." The rest of CHORE-471 (DV-1..6, 9, 10) was run later per issue #258 text ("most phone picker checks have passed"); DV-9 NOT RUN by maintainer (MC-2302), DV-D deferred (MC-2268). Issue #258 comment 2026-11-20: "DV-7, DV-8 moved to #349".
Code since: Android import code changed (progress popups, S4 background keep-alive, #173 F-ARCH stage 2, PR #1516 era UI). The notice/summary wording is not unchanged; recheck against src/ts/android/openedFiles.ts and characterCards.ts before running.
Status proposal: NOT RUN-no-route for a true intent multi-share via adb; RUN-partial as below.
Steps:
1. DV-7 on the picker route (since `adbg hold` over DocumentsUI is now allowed by r15, MC-2273, and `pick --id` for the multi-select confirm, MC-2303): push c471-card.png, c471-card.json, c471-photo.png into /sdcard/Download; Home or Characters add -> Import (selectFileByDom, multiple) -> long-press first file (hold), pick the others, confirm via `pick --id ...action_menu_select`; read the summary text over CDP. Caveat: this exercises the picker batch path (importOpenedSources), not the intent drain.
2. Intent approximation of DV-7/DV-8 (UNCERTAIN equivalence): two single-item `am start -a VIEW -d content://media/external/file/<id> -t <mime>` calls issued while the first drain is deferred (for example while a result card is up, as in #295 result.md:14, where the second share was held until OK). openedFiles.ts:5-8 says a backup is refused when anything else is imported "in its batch or another", so queued batches [B.bin],[photo.png] should produce the not-alone refusal. This is the only adb way to reach the intent drain; whether it equals the maintainer's "shared together" is a maintainer call.
3. DV-8 on a disposable profile (Note 9 playground; phone 1 holds F6 profile: record that a failure would restore over it, which is the point of the probe).
4. Real share from My Files multi-select (r17 `hold --myfiles`, `pick --myfiles --name RisuTanium`) is the true route; blocked at present by the My Files listing problem (result-s3.md:12). Real Gallery share needs the maintainer's finger (MC-2302).
Fixtures: make.mjs cards and photos; B.bin (fx\B.bin) or c128-backup.bin for the .bin.
Runtime: 45 to 60 min (steps 1-3, plus APK build/install ~15 min separately).

## #260 CharX import timing on two routes (CHORE-394)
Source (issue #260 body): "time two cards on two import routes on a test phone". Rule from the CHORE-396 plan (lane G chore396-plan.md:247-257 via b5session/result.md:20): per cell, MAIN minus BASE <= min(20% of BASE, 5 s); routes = picker (character picker, selectFileByDom, whole File with windowed reads) and open-with (opened-source content URI, header walk); cells A (chore394-timing-a-5000x8k, 41.9 MB) and B (500x200k, 102.5 MB), plus cell C (100 x 4 MiB, picker only) and interleaved (picker only); BASE = 79a9d7186.
Earlier answers (verdict lines):
- dev1029/phone1/result.md:16 "wall time, MAIN-fix vs BASE ... PASS all 6 cells"; table lines 25-30: A open-with +2.89 s (+10%), A picker -0.69, B open-with -1.70, B picker -2.99, C -9.60, interleaved -5.34. Line 17: PSS bound NOT MET strictly on 4 cells (a separate memory criterion, accepted as the MC-1023 known limit, Maintainer-Context.md:21072-21086).
- c601-final/result.md:1,27 (after CHORE-601 S1/S2, 284df29e6): "MC-918 verdict: PASS", FIX minus BASE reading -0.355 s vs limit +0.715 s, picker cell C only, n=4.
- The failing run before CHORE-601 (b5session/c396rerun/result.md:1,5) led to that fix.
Code since 284df29e6 in the import path (git log 284df29e6..HEAD): 810ac32be CHORE-399 (processzip.ts +42, many small entries, 2026-11-14), 8bababd46 (charx Read step counts assets, 2026-11-20), progress popups 26f60fdd0/c880ff657/68cbcaf0d, #173 F-ARCH stage 2 a3a4e3345 (old character-archive path deleted), e2fe44da2. So the area is NOT unchanged.
Status proposal: STALE as an owed row (threshold met twice with the tracker's own wording); an optional regression re-time is justified only because CHORE-399 and the progress-popup work touched the cell-A/open-with path after the last A/B measurement (2026-10-29). If the maintainer wants it: RUN.
Steps if run: build BASE-vs-current APK pair (or reuse c601-final BASE APK 83F98FFE...81D), clean install per run, push card by exact name, 150 ms CDP poller of the alert text, reading = first "Loading... (Reading)" to first "Saving Assets", picker route by tapping the add-menu import row with file-chooser or DocumentsUI pick, open-with route by am VIEW of the MediaStore URI of the pushed card; 3 interleaved runs per arm per cell; Wi-Fi 0; device-prep for stay-on.
Fixtures: b5session\phone1\push396-*.charx (cell A/B variants, cell C `b5-396-cellC-100x4m.charx`, interleaved `b5-396-interleaved-512k-9m-x40.charx`), generator build-timing-variants.mjs in lane-G scratch (risu-lane-g\android\c394-cards), c601-final fixture of cell C 419,455,226 B. Tools: Agents/Tools/device (build-apk, sign-install, device-prep, fixture-push per procedure); poll.mjs in c396rerun.
Runtime if re-run: 100 to 130 min (36 imports) or ~50 min for cells A/B only, n=3.

## #274 Copy as card (CHORE-68, PR #83)
Source row (issue #274): "re-run the three uncaptured labels and paste into an app that keeps data: images."
Earlier answer: Tab S9 run 2026-11-18, build abadf63e0 (tree = PR #83 head cacccfefc): b61/bringback/ui/c68-device-verdict.md:10 "Overall: INCONCLUSIVE". Observed M1 "Copied" (2 MiB inlay), M3 "Copied (simple card)" (18 MiB over 15 MiB cap), M6 "Copied". UNOBSERVED labels: M2 inlay 10 MiB, M4 asset 9 MiB, M5 two small (line 7-8: label fades, no CDP on that release build). Paste into Samsung Notes: HTML pasted with no images (line 9, inconclusive: Notes drops data: images).
Code: Chat.svelte:450 and ShellMessage.svelte:382-395 (status text: copied 3000 ms, simple 5000 ms, text 5000, failed 10000, loading). After abadf63e0, chatCardReadGate.ts exists; Chat/ChatShell paths changed in #1484/#1466 (2026-12-07 commits touched src/lib/ChatScreens). Not "unchanged"; recheck the labels. The label lifetime is now 3 s for "Copied", so a 150 ms CDP poll is mandatory.
Status proposal: RUN, on a Note 9 test-key build (WebView debugging works there: rtb1 runs used CDP on a release test-key APK), not the Tab S9 (personal device, asked: MC-2776).
Steps:
1. Install test-key release of current main on phone 1 (synthetic only); import fixture via file-chooser (Settings Load Backup Locally; fixture is a .bin).
2. Open chat of "C68 Card". For M2, M4, M5: tap Copy as card (message menu), poll the row status text over CDP at 150 ms and save every value, plus a screenshot after the tap (no picker, no keyboard).
3. Verify the card content directly: with a user gesture, read the clipboard HTML over CDP (`navigator.clipboard.read()` in the page, or the clipboard-write capture hook if present) and count `<img src="data:image/jpeg` plus byte sizes (expected: M2 embedded via queue grant, M4 embedded via grant, M5 both embedded). This answers "do the images exist in the card" without a paste app. Interpretation: this replaces part of the paste check; label it as proposed.
4. Paste into an app that keeps data: images: needs a decision. Candidates: a contenteditable page served from the PC by `adb reverse` and opened in Chrome on the phone (Chrome keeps data: images), or the app's own desktop analogue. The guard's tap scope on other apps and `am start` of Chrome may need the maintainer's allowance; if not allowed, report NOT RUN-no-route for the paste half and keep the CDP clipboard read as the evidence.
Fixtures: b61\bringback\ui\dev\fixture\c68-fixture.bin (41,161,146 B), manifest c68-fixture-manifest.json (per message expected outcome), generator make-c68-fixture.mjs, verify-c68-fixture.mjs. Message map: M1 inlay 2 MiB, M2 inlay 10 MiB, M3 inlay 18 MiB, M4 asset 9 MiB, M5 two small (2 MiB inlay + 300 KB asset), M6 text only.
Runtime: 40 to 60 min (APK build and install ~20 more).

## #276 rows

### DV11 (S12: force-stop during the asset copy, then resume)
Source (s12r/device-brief-s12.md:40-42): kill the app (`am force-stop`) during C, the asset copy; next start opens the old profile normally; a re-run completes and skips hash-named assets already copied.
Earlier answer: rtb1/rows/phone/result-s3.md:2,15: "DV11 PASS with caveats (release build, F1s.rtb, ~0.3 s copy window)": kill at 1.96 s after YES at the first "Restoring the backup (33%)", old profile intact, re-run completed (15.7 s reload). Caveats: window about 0.35 s; skip-copied-assets NOT observed (no counter, no rtbRestoreCopiedKept notice).
Status proposal: STALE-with-caveat (first half answered). Optional narrow RUN to close the caveat: use F2.rtb (250,907,524 B): the copy phase lasts ~55 s (result-s4.md:23, "stayed at 1% for ~52 s") so a kill at ~20 s after "Restoring (0%)" is mid-copy for certain.
Steps (if run): Settings -> Backup & Files -> Restore from a backup file (Load Backup Locally) -> two confirms (plain tap) -> `file-chooser` F2.rtb (pushed to /sdcard/Download or the app files dir, 7.3 s) -> extra memory confirm YES -> CDP poll 80 ms; at "Restoring (1%)" + 20 s `am force-stop`; relaunch: expect old profile, no recovery screen; run again, read the rtbRestoreCopiedKept notice / counter text. Rationale: record temp files; keep the old profile marker (a small distinct profile) so "old profile opens" is checkable.
Fixtures: fx2\F2.rtb (exists). Old profile: any prior restore.
Runtime: 25 to 35 min.

### DV3 (S13: open a .rtb over 2 GiB through open-with)
Source (device-brief-s13.md:41-44): open F6; verification, install and finish complete or stop as "could not read" with nothing replaced; record phase times and peak PSS.
Earlier answer: none for open-with (result-s5.md:2 "DV3 NOT RUN (S13 ruling)"; the F6 restore through the Settings router PASSED: 2.53 GiB, 12 min 33 s, peak PSS 521,160 KB).
Status proposal: RUN. Code: the opened-file restore path (backuplocal.ts:2608) and the content URI read path were not exercised with a >2 GiB source; this is the only coverage.
Steps: push fx3\F6.rtb as /sdcard/Download/c128-F6.rtb (~75 s, device sha256), MEDIA_SCANNER_SCAN_FILE broadcast, `content query` for `_id` of that name, `am start -a android.intent.action.VIEW -d content://media/external/file/<id> -t application/octet-stream --grant-read-uri-permission -n io.github.yor42.risutanium/.MainActivity`; the named confirm appears; answer with plain taps; CDP poll + `dumpsys meminfo --package` every ~1 s (as in result-s5.md); free storage >= 8 GiB before push; Wi-Fi 0; remove the file by exact name. Peak PSS bound reference: 521,160 KB.
Fixtures: fx3\F6.rtb 2,715,082,950 B (sha256 C8AD9374...57CB3).
Runtime: ~30 min (12.5 min restore + 2 min push + setup).

### DV-S13-1 (which providers deliver a .rtb; decides Android registration, MC-2415 Q3)
Source (device-brief-s13.md:33-35): open F1 with "open with" or a share from Samsung My Files, another file manager, a Drive or Gmail share; record whether RisuTanium is offered and the MIME type and display name each provider reports.
Earlier answer: NOT RUN (result-s3.md:12): My Files Downloads category empty, "내장 저장공간" refused by the guard. A manifest read was recorded (result-s3.md:13): filters octet-stream, zip, x-zip-compressed (+json, jpeg, png); no .rtb filter.
Status proposal: NOT RUN-no-route for the agent. adb `am start` cannot show the provider's MIME/name. Drive/Gmail forbidden (network off, run-rules.md:26-29). Maintainer by hand: one "Share" of a pushed c128-F1.rtb from My Files and one from another file manager; the agent can read the delivered `typ=` from `logcat` (`ActivityTaskManager: START`) and the item name from the app after. 5 to 10 min of maintainer time.
Code: the manifest has not changed for .rtb since (grep of filters above).

### DV-S13-2 (open F1: named confirm, restore; decline leg)
Source (device-brief-s13.md:36-38). Earlier: NOT RUN (result-s3.md:12).
Status proposal: RUN (am VIEW of the MediaStore URI of c128-F1s.rtb, MIME application/octet-stream). It tests the app, not the provider.
Steps: push, scan, query `_id`, VIEW; confirm names "c128-F1s.rtb" with the "current data replaced" text (pr376 result.md:9 shows the wording pattern); YES: restore runs, reload, data present; second leg NO: data unchanged; then send a second file and confirm it is still taken ("the next opened file is still taken"). The older-backup confirm may appear (result-s3.md:16).
Fixtures: fx2\c128-F1s.rtb. Runtime: 20 min.

### DV-S13-3 (share F1 and F3 together; share F1 together with a card)
Source (device-brief-s13.md:39). Earlier: NOT RUN (result-s3.md:12; no card made).
Status proposal: NOT RUN-no-route via am (needs SEND_MULTIPLE). Approximation as in #258 step 2 (two queued VIEW/SEND batches while a result card holds the drain); equivalence is the maintainer's call. True route = My Files multi-select share (blocked, see above) or the maintainer's hand.
Fixtures: F1s.rtb, B.bin (F3 shape), c128 card: c128\s13\fixtures\card-synthetic.charx 41,858,039 B.
Runtime: 20 min approximation.

### DV-S13-4 (F7 .bin-named .rtb restores as .rtb; F8 .rtb-named .bin restores as .bin)
Source (device-brief-s13.md:40). Earlier: NOT RUN.
Status proposal: RUN via am VIEW of c128-backup.bin (F1 bytes) and c128-backup.rtb (B.bin bytes). Check the restore kind from the confirm/notice and the resulting profile (F1 profile has ui-prefs risutanium.grid.sort=name; B.bin has none: result-s3.md:15).
Fixtures: fx2\c128-backup.bin, fx2\c128-backup.rtb. Runtime: 20 min (combine with -2).

### S14a D3 leg 1 and D5
Row text (device-brief-s14a.md:41-45): D3 "Back or swipe out of the picker. Welcome unlocks about 2 s after the return. Reopen and pick a file: Welcome stays locked through the confirmations and the restore." D5 "A slow content:// file at Welcome ... Welcome stays locked from the pick to the first .rtb prompt or the restore."
Earlier: D3 leg 2 PASS, leg 1 NOT RUN, D5 NOT RUN, "no cloud provider" (rtb1 result-s1c.md:21-23; tracker line 53 agrees).
D3 leg 1: status proposal RUN, with a brief amendment: reach the Welcome buttons by plain `tap` after `locate-css` (no file-chooser verb), so the real picker opens; then `input keyevent KEYCODE_BACK` via the guard (not blocked on a Note 9; the S12-S14 briefs' own STOP rule uses Back); read the Welcome `disabled` state over CDP at 0.5 s steps until ~2 s after the return; then repeat with a real pick via `pick --name <exact c128-* name>` + `tap` (DocumentsUI). Needs fresh Welcome: `pm clear` (names the profile destroyed; only synthetic). If the maintainer prefers, the Back press is a hand action. Uncertainty: whether the briefs' "stop at the picker, never tap it" language forbids even a Back; the brief must say so explicitly.
D5: NOT RUN-no-route (cloud provider on the playground phone absent; network and accounts are danger zones DZ-3/DZ-8).
Fixtures: fx\F1s.rtb, B.bin, N.png. Runtime: D3 leg 1 about 25 min (with APK and pm clear).

### S14b D10 and D11
Row text (device-brief-s14b.md:54-60): D10 "Picker dismissed at boot. Pass: the offer screen returns. The button reads '(.bin or .rtb)' in en, and in ko". D11 "force-stop the app while the reloading text shows. Pass: the next start opens the restored profile. NOT RUN is acceptable if the timing cannot be reached."
Earlier: D4, D6-D9 PASS on debug build 2026-11-20/21; D10 PARTIAL: ko label read from DOM, en label read only from source, Back-dismiss leg NOT RUN (result-s2b.md:17); D11 NOT RUN (:18). Release-only caveat: result-s2b.md:19.
Status: D10 en label: RUN (switch UI to English, read button text over CDP at the offer screen; only 1 min once the boot-offer state exists, which needs U placed on a DEBUG build: "U cannot be placed on a release build", Handoff-2026-11-19-laneB.md:488). So D10 needs the debug APK again. Dismiss leg: same plain-tap + Back approach as D3 leg 1.
D11: RUN-optional on debug or release: the "reloading" text window for R1 (4.6 MB) was ~50 s on the debug build (result-s2b.md:12 "백업을 불러오는 중... ~50 s"); but the reload text proper is short; poll 80 ms and kill when the reload text appears. NOT RUN acceptable.
Fixtures: U = Agents/Tools/save-gen synth-bin-gen (61 files in `U\main`, rtb1 fx dir; mkU.mjs), R1 = fx\F1s.rtb, B.bin, N.png.
Runtime: D10 25 min (debug APK, U placement via run-as cp), D11 15 min extra.

### DV-S8-1, DV-S8-3, DV-S9-2, DV-S9-3 (what they are)
Row text: device-rows-s8-s9.md (b61/c128): S8-1 Tauri desktop sandbox: export .rtb, list in 7-Zip, classify (manifest source.device.label, unsavedExcluded absent). S8-3 Node server page on plain HTTP: export through the streamsaver helper then with it blocked (memory-fallback notice; must not fail silently). S9-2 PC Chrome web build: Cancel during assets phase closes with no failure notice; rerun shows "Download started..." and saves local-YYYYMMDD.rtb. S9-3 desktop Tauri: close the save dialog -> silent; full run -> "Backup saved to the location you chose."
Earlier answers: rtb1/rows/pc/result.md:1 "DV-S9-2 PASS (Cancel branch: 'backup cancelled' notice), DV-S8-3 observed (no silent failure), DV8 / DV-S8-1 / DV-S9-3 NOT RUN (Tauri, native dialogs)" at fe8fe9580. A Tauri desktop run on 2026-12-07 (PR #1514, main 5c6e63327, Findings-2026-12-07-pc-rows-349 by title) did DV8 by driving the app's native dialog with window messages; DV-S8-1/S9-3 not in its title.
Status: DV-S9-2 STALE (PASS); row text outdated since the S9 button is gone (result.md:58; check the new export sheet's Cancel behaviour if the row is to be re-asked). DV-S8-3 STALE (observed, no silent failure). DV-S8-1 and DV-S9-3: PC rows, not phone; NOT RUN-no-route for CDP-only agents; they could use the window-message technique of #1514 on the Tauri desktop build. Not phone work: move to the PC batch.

### DV-S8-2 step 2 re-run (target deleted mid-export must now fail, MC-2812, CHORE-841 / PR #53)
Source: laneb-phone/result.md:42-45: the earlier run deleted the target mid-export; the app reported success on a document 7.78 MB shorter. PR #53 (merge 1f04bd591, 2026-11-17) added the size check.
Status proposal: RUN. PC cannot analogue it (rtb1 pc result.md:57). Code path: rtbExport.ts (export), SAF save through the Android download bridge.
Steps: phone 1 currently holds the F6 profile (500 chars, 4 inlays: a long export, a wide window; better than the 40 MB profile of 2026-11-17). Settings -> Data -> backup export sheet (.rtb) -> Start -> Android save dialog: drive with guard `pick`/`tap` on DocumentsUI (allowed by r15/r17-era rules; if the guard refuses, NOT COVERED with the refusal text); name e.g. c128-fail.rtb; once the progress dialog shows the assets phase, `adbg shell 'rm -f /sdcard/Download/c128-fail.rtb'`; expected now: a failure notice, not "Backup saved"; record the notice text; remove leftovers by exact name. Observation, not product design.
Fixtures: none to push; the profile is the fixture.
Runtime: 20 to 30 min.

### Back on the .rtb password prompt (from #348; partly PASS in #376c leg A)
Source: tracker line 57; #376 results above.
Earlier answers: pr376/rows/phone/result.md:1,12-13 (route 1 VIEW, phone 2, PR #376 c41d16570): Back with keyboard up closes keyboard only, second Back closes the prompt, app stays on Home, 2 reps. pr376c/rows/phone/result.md:1,16-17: "PASS for Leg A (Back x2, right password)": over the new Settings Data page, the prompt closes, page stays, nothing imported; right-password restore worked. Not run: exported-file restore (save dialog).
Status proposal: STALE (answered twice, two backgrounds). The remaining half in the tracker row ("partly") is the Settings-behind check, which pr376c covers (Data page). Code since: unverified here (I did not diff the password prompt after 2026-11-20); if the maintainer wants certainty run a 10-minute re-check through route 3 (in-page File over CDP) with the t38 fixture (b61/laneb/b348/t38/run2 encrypted .rtb, 18,524 B).
Fixtures: t38-encrypted.rtb (sha F6B42162...544B3B).

## #372 TalkBack focus does not move to 취소 after the import file pick
Source (i372.md): after picking a file for import, a11y focus stays; "Done when: on a Note 9 with TalkBack, after a pick, a11y focus lands on 취소 in at least 2 repetitions (tbdriver automation)". Maintainer ruling 2026-11-28 (issue comment): an agent may run the Stage 0 diagnostic (window vs DOM vs accessibility focus after the picker returns) on a Note 9 release APK, synthetic data; the miss must reproduce first, else park; if no web-layer option moves focus, choose announce-only, Tier 2 native bridge, or park.
Mechanism and history: commits 94f626d41 (announce task cards, return focus after pickers) and 129cc1e01 (2026-11-20, "wait longer before the post-pick refocus", 300 -> 600 ms; the Home Import button uses aria-disabled while importing). Current code: src/lib/Nexus/pattern/patternFocus.ts:100 `PICK_REFOCUS_SETTLE_MS = 600`, `afterFrameSettle` :106-120. `git log 129cc1e01..HEAD` on patternFocus.ts and HomeEmptyHero.svelte lists only unrelated changes (#395 sheets, #396 focus-trap radio groups, #234 Home layout, #1062 font). The refocus mechanism is unchanged since the issue; the issue text itself already records the 600 ms tune as failed. No Stage 0 result found in Agents/ or the scratch greps (UNCERTAIN: absence in the files searched only).
Automation present: Agents/Tools/tbdriver (README): AccessibilityService companion; `tb.mjs next/prev/activate/explore/tree/focus/events/speech`, `session.ps1 -Action on/off`. Rules (README:28-37): never `input`/`uiautomator dump`/adbg `pick` before a TalkBack check in the same process (a dump drops TalkBack ~1.1-1.4 s and resets focus to the top); read the a11y tree with `tb.mjs tree/focus`. Memory note reference-note9-input-traps.md:14: "Whole-screen TalkBack leg closed as not reproducible under automation; reopen only on a new sighting with no dump and no agent driving."
Is the picker step possible without a human: the guard `file-chooser` verb cannot be used (it bypasses the picker; the bug is about return from the system picker). Real picker route: `tb.mjs activate` on the Home Import control (dispatchGesture, counts as a TalkBack action), the DocumentsUI picker opens, then guard `pick --name <exact>` + `tap` select the file; both use uiautomator dump / `input tap`, which would disturb TalkBack's state exactly during the measurement. The dump happens BEFORE the return and TalkBack state after the return is what is measured, so it is workable but compromised (a dump while the picker is up resets focus to the top; the picker is a different window, so the effect on the app window's refocus is UNKNOWN, observation needed). Alternative picker selection without a dump: `input tap` at a coordinate — forbidden by the PICK-LOCK rule. So: feasible for a Stage 0 diagnostic with a clear caveat, not for a clean 2-repetition acceptance without a human tap in the picker (maintainer can tap the file with a finger once per repetition; 2 reps = 2 taps).
Fixtures: any small card (c471-card.png from make.mjs) pushed to /sdcard/Download; tbdriver APK (Agents/Tools/tbdriver/android build, slot A, JDK 17); Korean release APK of current main.
Runtime: 45 to 70 min (TalkBack setup, build the tbdriver APK, 2 reps, teardown readback).
Status proposal: RUN as Stage 0 diagnostic only (maintainer ruling above); acceptance row ("focus lands on 취소 in 2 reps") is NOT RUN-no-route without a human tap or a change to the guard (needs maintainer decision).

## Blast radius / counts
- Rows asked: 22 listed (#258 x2, #260, #274, DV11, DV3, DV-S13-1..4, D3L1, D5, D10, D11, S8-1, S8-3, S9-2, S9-3, S8-2s2, Back, #372). Proposed STALE: #260, DV-S8-3, DV-S9-2, Back-on-password (4), plus DV11 first half. NOT RUN-no-route: D5, DV-S13-1 (agent), DV-S13-3 (true form), DV-7/DV-8 true intent form. PC rows mislabelled phone: 4.
- Counts above are from named files read in full (device briefs, result files); the scratch tree is large and several greps timed out. COMPLETE for the named result files, PARTIAL for "any record elsewhere" (c128-remaining.md already warned results could exist outside the folders searched).
- Not verified: the S9-2/S9-3 Tauri desktop 2026-12-07 findings file (PR #1514 body only), the password-prompt code diff since 2026-11-20, `am` SEND_MULTIPLE absence, Android 10 DocumentsUI Back behaviour under the guard.

## Scratch artefacts
None created by this run beyond this report.
