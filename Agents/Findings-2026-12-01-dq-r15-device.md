# Findings: DQ-R15 device run (#1033 stages B and C, #1043, #1130, #1122)

Date 2026-12-01. Device session DQ-R15, one native release APK on phone 2 (Galaxy Note 9, SM-N960N). The runners only recorded observations; this file reports them and judges nothing (lane A judges). Raw files stay in `%TEMP%\risu-dq15dev\` (result files `dq15-run1a..run5-result.md`, per-run dirs, screenshots); none are committed.

Refs #1033, #1043, #1130, #1122. No closing keyword.

## Build, device, lease

- Source `origin/main` `a6f0884fa` (`dirty=false`), normal (non-MEASURE) release APK built in a scratch worktree, test-key signed, sha256 `785C45E6CAAD2FE6A558C0B2E61D97A09DDBB95251E2F93A58FCF4F8311F6AF0`. `apk-readback` on the installed `base.apk` matched at the start and end of every dispatch (and in a final read). wry in the build's `Cargo.lock`: 0.57.4.
- Phone 2 only (serial 2ac80128013f7ece, viewport 411x773 CSS px, DPR 2.625, about 95 to 96 GiB free; 94.8 GiB before the run5 push). Fold 7 and Tab S9 were not used. Wi-Fi was off throughout (`wifi_enabled=off associated=no validated=no` at every read). `reverse --list` and `forward --list` were empty at the end of every dispatch.
- Leases: `android-build` lease for the build, then one phone lease `dq-r15-phone2` held and renewed across six dispatches (`run1a`, `run1b`, `run2`, `run3`, `run4`, `run5`), one device-runner (sonnet-coder role) at a time. No runner released the lease.
- Normal build: no import phase ring, no invoke recorder, no `adb pull` of app files. Asset checks use `plugin:fs|read_dir` of `assets` and a name-set comparison (names without extension) against the fixture's name list.

## Deviations (named)

1. Heavy-job slot was released too early during the build (result file still said "running"); it was re-claimed and the build then finished. Build evidence is `apk\result.json` and `install\result.json`.
2. The first dispatch registration (`dq-r15-run1a`) carried backslash-lost paths; it was marked failed (`run1a-superseded.txt`) and re-registered as `dq-r15-run1b2`.
3. The helper `workflow-device-reset.mjs end` was run at the end without a prior `start` for this request. It returned `stop: no start baseline for this request and phone in the run folder`, released the lease without `--clean`, and `lease-status` now shows `device:2ac80128013f7ece` as `needsReset: true, reason: released-unchecked`. The next holder owes a reset (leftover for lane A).
4. Row D3 and D7 (MEASURE-only) were not run, as briefed.
5. The D1 copy-phase series: the first poller lost copy-phase counter lines (series `d1-series-b.json` starts about 30 s into the copy). dumpsys reads in run1a ran at 13 s and 9.7 s instead of 10 s and 5 s.
6. Picker screenshots `s11-picker-root.png`, `s12-picker-docs.png` (run1a) and `d2-02-documents.png` (run1b) show folder listings (only our own fixture folders in the Documents view; the root view of internal storage also shows other folder names). They are kept outside the repository. The run1a runner saw the picker's root and Documents views and recorded none of the names; the run4 runner looked at the D8 picker screenshot (one row only).
7. run1b: one scratch probe output (`d6a-ls-after-b.tmp`) was deleted by the runner by mistake; no row evidence lost.
8. run3: the start profile had 18 characters and 2 presets (left by run1a D1/D5 imports), not a clean profile; the setup import replaced it, as the brief's confirms say.
9. run4/D9: the guard's `am kill` exited 0 but the process stayed alive (same pid), so the runner used `am force-stop` for the real kill, which the brief allows only if `am kill` is refused. Run1b arm B had the same `am kill` result and ended without a real process death.
10. run4/D10: the reply finished within about 2 s (not 20 to 30 s), so the planned during-stream samples collapsed to one. run4/D8: samples after the copy are 15 s apart, not 5 s.
11. run5/D4: the maintainer declined the USB unplug (AskUserQuestion at about 12:50; `HAND-D4-SKIPPED.txt`). D4 as specified did not run. The run5 dispatch ran about 57 minutes (limit 40) because the copy could not be stopped midway and the fixture was kept until it finished.
12. run4/D9: the first scripted YES on the third confirm did not take; the dialog waited about 2 min until a second scripted tap at 12:34:25.67 (no state change). run4 says both "about 25 min" and "exceeded 30 minutes" for its length; its device work ran 12:26 to 12:46.
13. run5/D4: the T0+20 s and T0+40 s reads ran at about T0+10 s and T0+23 s; the first snapshot files were not written (`--out` is not honoured for `shell` verbs) and the output was recovered from the tool's persisted stdout.
14. Minor: run3 had an early unscoped `Stop prompt sending` match that hit an existing row behind the picker (refused, no input sent); run1a had one stray `cat /proc/net/unix` (socket listing, unrecorded) and two usage slips; in D8 the system screen lock left the wake lock list from 12:42:58.

## Row A: #1033 stage B (run1a, run1b)

### R1 / D1: hand pick, default mode (run1a)
- Path: Menu > Settings > Backup & Files > Load Backup Locally; two confirm boxes (YES); native picker opened (directly in the old folder at first, drawer "Open from"), `risu-dq15`, one row `spike.bin 1.56 GB`.
- Fixture `spike.bin` sha256 `9FEC7322E51FE2A483351DDC69CB6A88FBCF1C2BDE06B629880DA8CC88C9B502`, 1,563,824,386 bytes, 17,076 entries, 17,070 assets; push 44.9 s, device sha matched.
- Pre-state: `assets` 0, presets 5, characters 1.
- Progress sheet: "Restoring a backup"; read phase counter MiB / 1491.4 MiB (about 60 MiB/s, Cancel present); third confirm after the read phase ("This backup holds 17076 files ... about 2.3 GB of free space ... About 101.7 GB is free"; NO/YES; accepted after about 16 s); copy phase "Copy files / Finish copying files", counter / 1487.7 MiB, "This step can't be stopped midway", Cancel gone; counter reached 1487.7 MiB at 11:49:58.6 (about 117 s after accept); about 11.5 s "Finish copying files"; then the page reloaded itself and showed a start-up notice ("To keep memory use low, this app now stores each character's full data separately..."), then Home "Characters (18)". No written/present/skipped counts message was seen.
- `KeepAliveService` listed by `dumpsys activity services` in the read phase and in the copy phase; not listed after the whole D5 repeat. logcat pid 12455: 198 / 197 / 224 lines, 0 lines containing `native import`.
- End: `assets` 17,070, `risu-write-*.tmp` 0, missing 0, extras 0 against `spike-asset-names.txt`; database presets 2, characters 20.

### D5: reload mid-copy (run1a)
- Reset (`pm clear`), first run "Skip setup", repeat pick. Counter 304.8 / 1487.7 MiB at 11:52:58.2; `location.reload()` at 11:53:04.4 (no `beforeunload` dialog).
- 4 s after the reload: task sheet titled "Finishing an interrupted restore", step "Copy files", counter 449.6 / 1491.4 MiB and rising to 1479.8 MiB at 11:54:31, no Cancel. `KeepAliveService` listed 9.7 s after the reload; pid unchanged (28403).
- Terminal message 11:54:32: "The backup restore was interrupted. Your data is unchanged. Restore the same backup file again to finish." with OK. Home behind it: the empty profile.
- logcat pid 28403: `keep-alive service stop deferred (native import)` twice at 11:53:01.327 (KeepAliveBridge); `Instance gone` 0 right after the terminal message; later `Instance gone` at 11:54:37.839 and 11:56:11.227.
- End: `assets` 17,070, tmp 0, missing 0, extras 0; presets 1, characters 0 ("Your data is unchanged").
- Repeat pick (file still pushed): counter reached 1487.7 MiB about 14 s after the accept; the page reloaded itself about 33.5 s after the accept; same start-up notice; Home "Characters (18)"; `assets` 17,070, tmp 0, missing 0, extras 0; presets 2, characters 20.

### D6: kill mid-copy (run1b)
- Clean profile, pre-pick: presets 1 (first preset "New Preset"), characters 0, `assets` 0, tmp 0.
- Arm A (`am force-stop` at counter 155.6 / 1487.7 MiB, about 12.6 s after accept): `dumpsys activity services` "(nothing)", `pidof` exit 1. After about 19 s a relaunch (pid 30591): Home of the empty profile; no dialog, no task sheet, no reattach or recovery card. `assets` 1,850 names, tmp 0, non-64-hex names 0; a second listing 10 s later 1,850 (unchanged). Database presets 1, characters 0, first preset "New Preset" (same as before). logcat pid 30591: 95 lines, 0 lines matching `native import`, `recover`, `interrupted`.
- Arm B (HOME then `am kill`, guard exit 0): `pidof` = 30591 before and after (process not ended); the page was hidden (`visibilityState` hidden), the counter text stayed at 343.0 / 1487.7 MiB across four reads, while on relaunch (12:03:09) it read 1019.2 MiB and rose about 25 MiB per 2 s to 1481.2 MiB; the page reloaded itself and showed the start-up notice. End: `assets` 17,070, tmp 0, non-64-hex 0, missing 0, extras 0; presets 2, characters 20, first preset "Synthetic Preset 0". `Instance gone` 1 line; `native import` 0. No true process kill occurred in arm B, so the post-kill relaunch state was not observed there.

### D2: opened route from Samsung My Files (run1b)
- `cmd package resolve-activity --brief com.sec.android.app.myfiles` resolved `com.sec.android.app.myfiles/.external.ui.MainActivity`. Navigated by breadcrumb to `risu-dq15`, tapped the `spike.bin` row once.
- Result: system dialog "Search the Play Store?" ("You don't have any apps that can open this type of file ..."), buttons Cancel / Search; no "Open with" list; RisuTanium did not appear; the app did not open (same dialog as DQ-R9). Cancel tapped once (`d2-04-after-tap.png`, `d2-05-after-cancel.png`); no other route tried. App state afterwards unchanged (`assets` 17,070, tmp 0, presets 2, characters 20).

## Row B: #1033 stage C (run4, run5)

Format notes: `dumpsys power` lists `PARTIAL_WAKE_LOCK '<tag>' ACQ=-<age> (uid=.. pid=.. pkg=..)`; the tag text `risutanium:nativeImport` is readable on this build; app uid 10459.

### D10: chat reply, no import (run4)
- Profile imported from `dq15-chat.bin` (321,706 bytes, sha256 `c16c59e03758893f20eba9e7cb742746d102d9338b50eef42ca0e58a6fef5776`, 5 characters), mock endpoint on port 6312 (reverse), one chat message sent from `C664 N30`; mock log shows 1 POST (stream, 200).
- The reply text was already in the DOM at the first read about 2 s after the request. Samples (about 1 s, 7 s, 19 s, 29 s after the POST by the runner's labels; the last read, 12:29:27, is about 41 s after the POST by its timestamp): `KeepAliveService` listed in all (2 lines each); no `risutanium:nativeImport` lock and no PARTIAL lock with pkg `io.github.yor42.risutanium` at any sample. At 1.4 s `Wake Locks: size=1` was a PARTIAL lock held by `audioserver` (uid 1041) with `ws=WorkSource{10459}`; later samples size 1 (audioserver, no ws) then 0. logcat pid 749: `KeepAliveService` lines `Start accepted`, `Instance gone`, `Start accepted`, `Page notice generating`; 0 `native import`; 0 `Deferred`.

### D9: kill mid-copy (run4)
- Counter 150.7 / 1487.7 MiB at 12:34:37.69. Pre-kill `dumpsys power`: no PARTIAL lock of the package (only the system `SCREEN_BRIGHT_WAKE_LOCK 'WindowManager'`, size 1), although the copy had run about 12 s. Then HOME and guard `am kill` (exit 0): lock `risutanium:nativeImport` held by the package (uid=10459 pid=2199) at +4.9 s (`ACQ=-4s858ms`, acquired about 12:34:38.9, after HOME and the `am kill` call), still held at +8.4, +16.7 and +29.0 s; `KeepAliveService` listed throughout; `pidof` = 2199 throughout (the process was not killed).
- Deviation: `am force-stop` at 12:35:17 for the real kill. After it: `pidof` exit 1, `Wake Locks: size=0`, `KeepAliveService` not listed at +0, +5, +15, +30 s.
- Relaunch (pid 13423): Home of the empty profile ("Your first story starts here."), no dialog and no reattach/recovery card; `assets` 8,878 names, tmp 0, non-64-hex 0; a second listing 10 s later the same; presets 1, characters 0, first preset "New Preset"; no lock and no service after launch; logcat pid 13423: 95 lines, 0 `KeepAliveService`/`native import` lines.

### D8: reload mid-copy (run4)
- Counter 307.2 / 1487.7 MiB; `location.reload()` at 12:39:22.14 (no `beforeunload` dialog). After the reload the card read "Copy files" and the denominator was 1491.4 MiB; the counter kept rising (388.4 MiB at about +5 s, 461.4, 600.0, 795.9, 982.8, 1161.5, 1335.5 MiB at the t+75 sample, about 80 s after the reload; about 12 to 13 MiB/s).
- Samples at about +5, +10, +20, +35, +50, +65, +80 s after the reload: `KeepAliveService` listed and the `risutanium:nativeImport` lock held by the package in every sample (lock ACQ age 15.8 s at 12:39:28, growing to about 90 s at 12:40:43, i.e. the same lock, acquired about 10 s before the reload).
- At 12:40:57 the card was gone, a message dialog read "The backup restore was interrupted. Your data is unchanged. Restore the same backup file a..." and the package lock was gone while `KeepAliveService` was still listed; at 12:41:13 and all later 15 s samples to 12:44:58 the service was not listed and no lock of the package. Sample spacing was 15 s, not the 5 s asked. logcat `Instance gone` at 12:41:02.287 (device clock, about 3 s behind the PC). logcat lines (device clock): `12:39:18.764 KeepAliveBridge: keep-alive service stop deferred (native import)` at the reload, `12:39:19.150 KeepAliveService: Start accepted`; no `Deferred stop run (native import ended)` line; no `Early end deferred (native import)` line.
- End: `assets` 17,070, tmp 0, non-64-hex 0, missing 0, extras 0; presets 1, characters 0 ("Your data is unchanged").

### D4: hand pick, USB unplugged, screen off 5 min (run5): NOT RUN as specified
- The maintainer declined the unplug. Not in this record: the unplugged window, the replug reads, the sampler gap across an unplug.
- What was recorded, cable attached throughout: fixture `d4-150k.bin` sha256 `851B3B8581E6D7C1EAAC0174EC1BC800A778FA51B2E736B7D8E52873CF484984`, 647,507,107 bytes, 150,076 entries, 150,070 assets (150,000 tiny additional assets of 2 to 6 KiB plus 70 others); device sha matched; phone free 94.8 GiB; battery 100 percent, USB powered.
- The pick showed "Check contents" (20 to 584.2 / 617.5 MiB), "Read the backup", then "Copy files" with the counter / 597.0 MiB; no third confirm appeared in this pick, so T0 is the first copy counter sample (12:49:02.559, 1.9 MiB). 0.73 MiB/s over the first 58 s. The lock `risutanium:nativeImport` (uid=10459 pid=15282) was held with `KeepAliveService` listed at T0+10 s and T0+23 s.
- Screen off (`KEYCODE_SLEEP`, 12:49:59.09; `mWakefulness=Dozing`, `Display Power state=DOZE`, not fully off): lock held at 12:50:01 and at 12:50:51.9 (`ACQ=-1m42s946ms LONG`). Counter 44.7 MiB at 12:50:00.8 and the same 44.7 MiB in every 2 s sample to 12:50:57 (about 57 s); 76.1 MiB at the first sample after `KEYCODE_WAKEUP` (12:50:59). The sampler logged 1,598 lines and 0 errors. The runner states these reads do not determine whether the copy or only the page's display stalled. The largest counter-changing interval was 59 s (12:50:00 to 12:50:59).
- The screen stayed on for the rest. The copy lasted about 52 min (not the 13.5 min the early rate predicted): 79.9 MiB at 03:51:05Z, 276.1 at 04:00:51, 378.1 at 04:10:16, 451.5 at 04:19:04, 517.7 at 04:28:38, 578.0 at 04:38:03, 594.1 at 04:40:39; the sheet was gone at 04:41:11.99Z (13:41:12 local), and the page reloaded itself. Battery temperature 36.5 C at about 13:11.
- At the end: no lock of the package at any read at about +1 to +3, +5, +9, +13, +17 s (only a `GCoreFlp` lock of `com.google.android.gms` at the first read); `KeepAliveService` not listed; `Instance gone` logged 13:41:08.471 (device clock). End state: `assets` 150,070, tmp 0, missing 0, extras 0, non-64-hex 0; start-up notice then Home "Characters (18)"; logcat pid 15282 2,279 lines, 0 `native import` and 0 `Deferred` lines; no progress log in logcat on this build.

## Row C: Home look (run2): #1128 band, #1135 copy

- The phone's system `font_scale` was 1.1 at the start (not 1.0), so "default" is 1.1 (root font-size 17.6 px); there is no 1.0 sample. Profile: library mode, 18 characters, `document.documentElement.lang` `en`. The app language setting name through the database chunk and the painted band height in a screenshot were not obtained (reasons in `dq15-run2-result.md`).
- Band = `[data-part=home-topbar]`. Tiles are 3 `label` radios; held tiles (Hybrid, Utility) are `disabled`/`aria-disabled=true`, opacity 0.6; the "Coming later" tags are `sr-only` (1 px, clip-path inset(50%)) and each `aria-describedby` target reads "Coming later".

| case | viewport | root font | band height | tile height | distinct tile tops | Realm card horizontally inside viewport | Trash tab inside viewport |
|---|---|---|---|---|---|---|---|
| C1 font_scale 1.1 | 411x773 | 17.6 px | 116 | 44 | 1 | yes (374.5 x 296) | yes (55.9 x 31.5) |
| C2 font_scale 1.3 (system write allowed, exit 0) | 411x773 | 20.8 px | 120.7 | 48.7 | 1 | yes (374.5 x 312) | yes (62.8 x 35.5) |
| C3 emulated 360x740, 1.1 | 360x740 | 17.6 px | 116 | 44 | 1 | yes (323 x 296) | yes (55.9 x 31.5) |

- Clipping detector: 12 elements with scrollWidth > clientWidth and 14 with scrollHeight > clientHeight at C1, C2 and C3: the sr-only 1 px elements plus two visible logo spans (`Risu`, `Tanium`; 26 vs 24 at C1, 31 vs 24 at C2).
- B8 strings (C1, C2, C3): community titles Discord, Website, "Source and issues", Email all one line, no wrap, no clip; three `home-upstream-tag` elements read "Upstream"; `home-version` reads "Version 0.1.0-up2026.10.295"; "Source and issues" and "Upstream" appear verbatim, "Source & Issues" does not. The Hub load-failed message was not run (no request to RisuAI/Realm services).
- Restore: `font_scale` 1.1 written back and read back 1.1; after `location.reload()` root font-size 17.6 px (equals C1); emulation cleared (`innerWidth` 411).
- Screenshots: `c1-home-default-cdp.png`, `c1-home-default-guard.png`, `c2-home-large-cdp.png`, `c2-home-large-guard.png`, `c3-home-360.png`.

## Row D: row menu placement, keyboard closed (run3, #1142, Refs #1130)

Setup by UI: `r10-studio.bin` (sha256 `B0B0BCDF4B89C3C706D03020ABE1BB5BE015974C990BA9E6FC862F9B065D31C5`) imported; Studio (preview) turned on; E1 effects 3 to 6 (three `Stop prompt sending`); regex 1 to 7 (`dq15-rx1..6`); lorebook 4 to 10 (`dq15-lore1..6`). Menus are `position: fixed`, `overflow-y: auto`, `scrollHeight == clientHeight` in every case, every item 44 px, every item's centre hit-testable and inside `visualViewport.height`. The effect menu has 7 items, regex 6, lore 7, trigger-events 7. No "lore-bulk" row menu was found, so none was measured. No confirm appeared on the real delete of the lowest disposable effect (rows 6 to 5).

411x773 (vvH 773.7):

| case | anchor top-bottom | menu top-bottom | side | Delete item top-bottom |
|---|---|---|---|---|
| effects lowest (idx5) | 729.8-773.8 | 420.9-730.5 | above | 685.7-729.7 |
| effects 5th (idx4) | 681.8-725.8 | 372.9-682.5 | above | 637.7-681.7 |
| effects 3rd (idx2) | 585.8-629.8 | 276.9-586.5 | above | 541.7-585.7 |
| regex lowest (idx6) | 550.3-594.3 | 285.5-551.1 | above | 506.3-550.3 |
| regex middle (idx3) | 406.3-450.3 | 450.3-715.9 | below | 671.1-715.1 |
| lore lowest (idx9) | 658-702 | 349.1-658.7 | above | 613.9-657.9 |
| lore middle (idx5) | 482-526 | 173.1-482.7 | above | 437.9-481.9 |
| trigger-events (E1) | 464.7-508.7 | 155.9-465.4 | above | 420.7-464.7 |

360x740 emulated (vvH 740.2; effects idx5 no longer existed after the real delete, so idx4 is the lowest):

| case | anchor top-bottom | menu top-bottom | side | Delete item top-bottom |
|---|---|---|---|---|
| effects lowest (idx4) | 696-740 | 386.7-696.2 | above | 651.5-695.5 |
| effects 3rd (idx2) | 637.8-681.8 | 328.4-637.9 | above | 593.2-637.2 |
| regex lowest (idx6) | 602.3-646.3 | 337-602.5 | above | 557.8-601.8 |
| regex middle (idx3) | 458.3-502.3 | 193-458.5 | above | 413.8-457.8 |
| lore lowest (idx9) | 696-740 | 386.7-696.2 | above | 651.5-695.5 |
| lore middle (idx5) | 448.4-492.4 | 139.1-448.6 | above | 403.9-447.9 |

- Re-measure of the lowest effect row after the delete (idx4): identical to its pre-delete reading. Screenshots `d-effects-5.png`, `d-effects-4.png`, `d-effects-2.png`, `d-regex-6.png`, `d-regex-3.png`, `d-lore-9.png`, `d-lore-5.png`, `d-events-0.png`, `d-effects-after-delete-4.png`, `d360-*.png`. Menus were closed by Escape. Raw rows: `run3\d.jsonl`, `d360.jsonl`.

## Row E: effect sheet footer (run3, #1126, Refs #1122)

The footer (`studio-scripts-effect-sheet-actions`) is a child of the sheet outside the scrolling body (`studio-scripts-effect-sheet-body`, `overflow-y: auto`). Labels tapped: Add effect > "Chat" > "Quick search chat"; Add effect > "Lorebook V2" > "Create lorebook".

| case | vvH | sheet top-bottom | max-height | body top-bottom | footer top-bottom (Cancel, Save) | footer in band |
|---|---|---|---|---|---|---|
| 411 Quick search chat, keyboard closed | 773.3 | 223.8-773.3 | 657.333 px | 232.6-708.6 (476/476) | 716.6-760.6 | yes |
| 411 Value focused, keyboard up | 445 | 66.7-445 | 378.21 px | 75.5-380.2 (476/305) | 388.2-432.2 | yes, no scroll |
| 411 Depth focused after typing | 445 | 66.7-445 | 378.21 px | 75.5-380.2 (scrollTop 88.8) | 388.2-432.2 | yes |
| 411 Create lorebook, closed, not scrolled | 773.7 | 116.1-773.7 | 657.657 px | 124.8-709 (628/584) | 717-761 | yes |
| 411 Create lorebook, prompt focused | 445 | 66.7-445 | 378.21 px | 75.5-380.2 (scrollTop 192.8) | 388.2-432.2 | yes |
| 360 Quick search chat, closed | 740.2 | 190.7-740.2 | 629.162 px | 199.4-675.4 (476/476) | 683.4-727.4 | yes |
| 360 Create lorebook, closed | 740.2 | 111-740.2 | 629.162 px | 119.8-675.4 (628/556) | 683.4-727.4 | yes |

- With the keyboard up at 411: the focused Value input 196.3-240.3 and Depth 328.3-372.3 are inside the band; Cancel x 250-327.5, Save x 335.5-398.7 (heights 44). Guard screencap `e-valuefocus-guard.png` and `e-valuefocus-cdp.png` taken back to back.
- Under 360x740 CDP emulation the soft keyboard did not change `visualViewport.height` (740.2) although the guard screencap shows the keyboard up (`e360-valuefocus-guard.png`, `e360-lorebook-kbd-guard.png`); the 360 keyboard-up rows therefore show the unchanged viewport.
- The Depth field holds a default `3`; `Input.insertText` `2` after a touch focus gave `32`; the Save leg selected the text first, giving `2`. Save stayed enabled.
- Cancel through the footer closed the sheet, effects 5 to 5. Save through the footer added the effect (5 to 6), re-opened via More actions > Edit it read Value `dq15-q`, Depth `2`; then Delete (no confirm) 6 to 5.
- Cleanup: E1 effects back to 3, regex back to 1 (`cu0-0`), lore back to 4 (`g0-c0..3`), by database read; no original item deleted. An "Undo" toast over the page bottom refused some cleanup taps (elementFromPoint check) which were retried.

## Row F: end of run

- Forwards and the reverse 6312 removed by exact port; the mock process stopped by its PID; the fixtures `spike.bin`, `dq15-chat.bin`, `d4-150k.bin`, `r10-studio.bin` removed by exact name (runners confirmed `ls` exit 1). The folder `/sdcard/Documents/risu-dq15` stays. System `font_scale` restored to 1.1 (its value at the start). Display override cleared. Studio (preview) was left on (device-local setting). Final reads: `net-status` off/no/no, `apk-readback` `match=yes`, `reverse --list` and `forward --list` empty, `font_scale` 1.1. The app is at Home with the `d4-150k` profile (18 characters), not an empty profile.
- Helper `end`: `stop` (no start baseline; deviation 3).

## For lane A

- Rows not run: D3, D7 (MEASURE-only, as briefed), D4 as specified (maintainer declined the unplug), the Hub load-failed message (not run per the row file), the "lore-bulk" row menu (none found), C1 at font_scale 1.0 (the phone started at 1.1).
- Leftovers: phone 2 shows `needsReset: true` in `lease-status`; the guard's `am kill` never produced a real process kill in run1b arm B or run4 D9 (see deviation 9; run1b arm A used `am force-stop`, a real kill, as briefed); D4's unplugged condition remains unmeasured. The build worktree `.claude/worktrees/dq-r15-build` (detached, `node_modules` junction, remove non-recursively) is for lane A to remove.
