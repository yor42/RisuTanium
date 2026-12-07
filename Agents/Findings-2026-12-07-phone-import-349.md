# Findings: #349 phone import batch and #372 TalkBack diagnostic (Note 9, release APK of origin/main b2a512ed8), 2026-12-07

Refs #349 and #372. Record only: no application code changed. Lane A ticks the tracker rows. Observations are as the runners recorded them; this file adds no PASS or FAIL beyond the row text.

## Run identity

- Build: the pinned release APK from the previous batch (test-signed, device `base.apk` SHA-256 `f174781e8b92d835f65d1a31e03507803b75e7510cf165386c37ee0e4267618c`, checked with `apk-readback --expect-sha256` at the start of every run: `match=yes`). It was reused, not rebuilt: the orchestrator recorded that `git diff b2a512ed8..origin/main` touched only `docs/` and `Agents/` at the time of the check (orchestrator-side check, not in the raw runner files). The `android-build` lease was therefore not taken.
- Device: Note 9 phone 2 (`2ac80128013f7ece`, SM-N960N), lease request `p349-imp`, lease renewed by the orchestrator and released once through `workflow-device-reset.mjs end` (`released`, `needsReset: false`; census start and end in the session scratch; orchestrator-recorded, the runners say "lease untouched"). Wi-Fi off in every run (`net-status`: `wifi_enabled=off associated=no validated=no`). Own ports 6311 and 6312 only. A foreign `forward` entry for serial `29f3cde9193f7ece` (tcp:6271) was listed in most runs (not in runs 3 and 3c) and never touched. Never the Fold 7 or Tab S9.
- Data: synthetic only (`Agents/Tools` fixture generators; fixtures F1s.rtb 4,671,978 B, F2.rtb 250,907,524 B, F6.rtb 2,715,082,950 B, B.bin 4,389,173 B, the C68 fixture 41,161,146 B, a 519 B card PNG, a photo PNG, a card JSON). Every pushed fixture was removed by exact name (`rm -f`, then `ls` read back "No such file or directory") in each run.
- Roles: one `investigator` (row inventory), 15 `device-runner` or `device-tester` runs (registered `349i-dev1` to `349i-dev83`; runs 3, 3b, 3c, 4, 7, 7b, 8 were partial or stopped and were re-run with a corrected brief). Raw result files: `Agents/Findings-2026-12-07-phone-import-349-raw.md` (all runs, verbatim) and `Agents/Findings-2026-12-07-phone-import-349-inventory.md` (the inventory). Screenshots are named below and not committed: they show the phone's file picker.
- Deviations common to the runs: (1) the APK was reused (above); (2) the `offset` verb only records the WebView offset given to it (`--x 0 --y 62..64`, measured from a screenshot); (3) `file-chooser` was pointed at the app files folder `/sdcard/Android/data/io.github.yor42.risutanium/files/` for restore fixtures, after the page-side read of a file in `/sdcard/Download` failed with `NotReadableError` (run 3b; cause not investigated) while a push to the app files folder loaded (run 3c); open-with and picker routes still used `/sdcard/Download` after `touch` and a `MEDIA_SCANNER_SCAN_FILE` broadcast; (4) the final phone state is not the original F1 profile (see "Phone state left").

## Row status

Status words follow the issue: done (run, with observations), NOT RUN, STALE (already answered, or the row no longer exists in that form; reason given). "Answered earlier" means a record exists only off-repo under `%TEMP%\risu-b715\...` (see the inventory).

| Tracker row | Status | Where |
|---|---|---|
| #258 DV-7 mixed share | done as an intent approximation (two VIEW intents); true SEND_MULTIPLE share NOT RUN-no-route | R2 |
| #258 DV-8 .bin + photo | done as an intent approximation (both orders); true multi-share NOT RUN-no-route | R2 |
| #260 CharX import timing, two routes | STALE (answered 2026-10-29, cells A, B, C and interleaved on both routes, and after CHORE-601); optional re-time NOT RUN | inventory |
| #274 copy-as-card, uncaptured labels | done for M2, M4, M5, M6 (labels); clipboard read NOT RUN (`NotAllowedError`); paste half NOT RUN-no-route | R3 |
| #276 DV11 force-stop during asset copy, then resume | done (kill 8.0 s into "Copy files"); assets-dir listing NOT CHECKED; "kept/skipped" notice not seen | R4 |
| #276 DV3 open a .rtb over 2 GiB through open-with | done (F6.rtb, 2,715,082,950 B) | R5 |
| #276 DV-S13-1 which providers deliver a .rtb | NOT RUN-no-route (needs a real provider share by hand) | inventory |
| #276 DV-S13-2 open-with .rtb, named confirm, decline | done (both legs, plus a .bin declined) | R1 |
| #276 DV-S13-3 share F1 and F3 together; F1 with a card | NOT RUN-no-route (SEND_MULTIPLE); queued-intent approximation seen in R2 | R2 |
| #276 DV-S13-4 F7 .bin-named .rtb, F8 .rtb-named .bin | done | R1 |
| #276 S14a D3 leg 1 (Back out of the picker) and the pick leg | done (leg 1 in run 7, pick leg in run 7c after two failed attempts) | R7 |
| #276 S14a D5 slow content:// file at Welcome | NOT RUN-no-route (no cloud provider; network off) | inventory |
| #276 S14b D10 picker dismissed at boot, "(.bin or .rtb)" label | NOT RUN (the boot offer screen was not reachable on a release build) | R7 |
| #276 S14b D11 force-stop while the reloading text shows | NOT RUN (optional; the reload text lasts about 1 s here) | R1, R7 |
| #276 DV-S8-1 | NOT RUN: PC Tauri row, not a phone row | inventory |
| #276 DV-S8-3 | STALE (observed on PC 2026-11-21; Node server page row) | inventory |
| #276 DV-S9-2 | STALE (answered 2026-11-21, PC Chrome web build; the S9 button the row text names is gone) | inventory |
| #276 DV-S9-3 | NOT RUN: PC Tauri row, not a phone row | inventory |
| #276 DV-S8-2 step 2 (target deleted mid-export) | done with a deviation: deleted at "Add other app data", not "Add assets" | R6 |
| #276 Back on the .rtb password prompt | STALE (answered twice on phone 2, PR #376 and #376c, 2 reps each) | inventory |
| #372 TalkBack focus lands on 취소 after the import pick | done (2 reps, TalkBack on, tbdriver): focus not on 취소; 취소 never on screen in any sample | R8 |

Mapping corrections from the inventory (verified against the earlier off-repo result files named there): DV-S8-1, DV-S8-3, DV-S9-2, DV-S9-3 are PC rows (Tauri desktop, Node server page, PC Chrome), not phone rows; "Back on the .rtb password prompt" was answered with two reps, not "partly"; DV11 was run once before (PASS with caveats: the kill landed at the first 33% text, not proven mid-asset-copy), so it is not "NOT RUN".

## Observations per row

### R1 #276 DV-S13-2 and DV-S13-4 (open-with, run 1)

- Slips: one read-only `shell wm density` (accepted by the guard, not an allowed form) and one 0-match `locate-css` followed by `tap` exit 99 (no input sent), recorded in run 2.
- Install: `install -r` kept the app data, so the app opened on an existing synthetic chat, not Welcome or Home (deviation from the brief; open-with ran with that chat in front). Screenshot `s0-launch.png`.
- DV-S13-2: `am start -a android.intent.action.VIEW -d content://media/external/file/<id> -t application/octet-stream --grant-read-uri-permission -n io.github.yor42.risutanium/.MainActivity` (exit 0, "intent has been delivered to currently running top-most instance"). The `_id` came from `content query --where "_display_name=\"<name>\""`.
  - Confirm text: "Restore c349imp-F1s.rtb? All current data will be replaced." with NO and YES (`v1-a.png`).
  - NO: the dialog closed, page unchanged (`v1-b-afterNO.png`). A second open-with after the decline, of `c349imp-B.bin`, showed the same confirm with the .bin name (`v1-c-B.png`); declined again.
  - YES: a second confirm appeared: "Your current data was saved at 12/7/2026, 9:04:07 PM, which is later than this backup (11/21/2026, 12:22:11 AM). The backup came from the device "Browser". ... Continue?" (`v1-d-yes.png`); YES. Progress about 12 s; the page reloaded to Home with "Characters (19)", `risutanium.grid.sort` = `name` (`v1-e-after.png`).
- DV-S13-4:
  - F7 (F1 bytes named `c349imp-backup.bin`): confirm "Restore c349imp-backup.bin? ..." (`v2-a-bin.png`), older-backup confirm (`v2-b-older.png`), restore, Home with 19 characters, "Continue your story" starting "Synthetic 3 16 days ago", `risutanium.grid.sort` = `name`.
  - F8 (B.bin bytes named `c349imp-backup.rtb`): confirm "Restore c349imp-backup.rtb? ..." (`v3-a-rtbname.png`); no older-backup confirm this time; after the restore a notice about storing each character's full data separately at startup appeared (`v3-c-after.png`); Home with 19 characters, "Continue your story" starting "Synthetic Group 0 Nov 15, 2023" (the F1 entry "Synthetic 3 16 days ago" absent). `risutanium.grid.sort` still read `name` after this restore, which differs from the brief's expectation that the F1 marker would be absent; the runner did not check whether those localStorage keys are part of the restored data.
- DV-S13-3 and D11: not exercised here. The reload text ("Loading... Loading RisuTanium...") was visible for about 1 s (orchestrator judgement: D11 not pursued).

### R2 #258 DV-7 and DV-8 and the DV-S13-3 approximation (run 2)

Method limit: no `SEND_MULTIPLE` route exists through `am`, so each row ran as two single VIEW intents 0.4 to 3 s apart. This is an approximation of a multi-item share and the maintainer decides whether it stands in for it. Notices were read over CDP (150 ms poll, `notices-*.txt`).

- DV-7 A (card.png then photo.png, second VIEW 3 s later with the first summary still up): card summary "Imported 1 item / Imported Character / Undo import / OK". The photo VIEW produced no visible change while that summary was up. After OK: "Couldn't import c349imp-photo.png ... Your data wasn't changed. This is not a character card file." So the photo ran as a separate second batch and was not named in the card's summary. Screenshots `7A-1-afterCard.png` to `7A-4-photoNotice.png`.
- DV-7 B (photo.png then card.json, 0.4 s apart): the photo notice first ("not a character card file"), the card queued; after OK "Imported 1 item ... c349imp-card.json". Characters 19 to 21 after both. Names not read (first-page text did not show them).
- DV-8 A (B.bin then photo.png, 0.4 s apart): "Confirm / Restore c349imp-B.bin? All current data will be replaced." then, 0.64 s later, "Error / Something is still running (a chat reply, an import or export, an image or asset being added, a clean-up, or a plugin request), so the backup was not loaded. Wait for it to finish or stop it, then try again. ..." After OK the restore confirm came back; declined with NO. No photo notice appeared in this order. Characters stayed 21.
- DV-8 B (photo.png then B.bin): the photo notice first, then after OK the restore confirm for B.bin; no "not alone" or refusal text; declined with NO; nothing restored; characters 21. (Cleanup ran before the dialog was declined, so the forward was re-made once to decline it; recorded by the runner.)
- The wording the DV-8 row names ("the .bin is refused as not alone, the photo is 'not a card'") was not seen in either order. Two imported synthetic cards remain in that profile (Undo not used).

### R3 #274 copy-as-card labels (runs 3, 3b, 3c, 3d)

- Run 3 stopped at PICK-LOCK (the runner tapped the first YES with `file-chooser` and the later `pick` returned no-match; the brief's restore sequence was then corrected); run 3b stopped at `NotReadableError` for a file in `/sdcard/Download`; run 3c restored the C68 fixture through `file-chooser` from the app files folder (`file-chooser ok name=c349imp-c68.bin size=41161146`) and found no Copy-as-card item (menu: Remove, Branch, Disable Message, Cut Messages for AI).
- Run 3d: setting "Use Chat Message Copy" (Settings > Display & reading > Chat display) read `checked=false` and was turned on by one tap (authorised for this run; left on in the synthetic profile). The message menu then listed "Copy, Remove, Branch, Disable Message, Cut Messages for AI, Copy as card".
- Labels at a 150 ms `Runtime.evaluate` poll, tapping `.button-icon-copy-card`: M2 (inlay 10 MiB) "Copy as card", then empty about 2 s, then "Copied" about 3.1 s; M4 (asset 9 MiB) "Copied" about 3.0 s; M5 (two small) "Copied" about 3.0 s; M6 (text only) "Copied". "Copied (simple card)", "Copied as text" and "Copy failed" were not seen in any poll. There was about 0.5 s with no status text between the empty and "Copied" samples. Which message each popup belonged to was read from the screenshots (`M2-after.png`, `M4-after.png`, `M5-after.png`, `M6-after.png`), not from a DOM link.
- Clipboard read (M2 only): `navigator.clipboard.read()` with `userGesture:true` over CDP returned `NotAllowedError: Failed to execute 'read' on 'Clipboard': Read permission denied.` NOT RUN. M1 and M3 were not exercised (not asked). Paste into an app that keeps data: images: NOT RUN-no-route (no allowed app).

### R4 #276 DV11 (force-stop during the asset copy, then resume; runs 4 and 4b)

- Run 4 polled the wrong text and the F2 restore (250,907,524 B, sha256 a801be23...722a, equal on host and device) ran to the end uninterrupted; no kill happened.
- Run 4b: first restored F1s (19 characters, "Synthetic 3") as the old profile, then started the F2 restore with a stepper poll (`li[data-part=pattern-task-step]`, 80 ms). "Copy files" was first seen active at epoch 1796650280486; `am force-stop io.github.yor42.risutanium` was issued 8017 ms later (exit 0) while "Copy files" was still current ("Load the backup" not reached).
- Relaunch (`am start`, new pid): the normal Home with "Characters (19)" and the old names; no recovery or offer screen, no notice text (`3-relaunch.png`).
- Re-run of F2 to the end: "Copy files" lasted 25.2 s, then "Load the backup", then "Restore other settings"; total about 162.7 s; "Characters (500)". The text of `rtbRestoreCopiedKept` ("Some images or chat media from the backup may already have been added or replaced...") never appeared in either poll log or the page text.
- NOT CHECKED: whether `risu-write-*.tmp` files or copied assets existed after the kill (the assets location was not established and `run-as` is not allowed through the guard).

### R5 #276 DV3 (open-with a .rtb over 2 GiB, run 5)

- F6.rtb 2,715,082,950 B pushed to `/sdcard/Download/c349imp-F6.rtb` in 73.3 s; host and device sha256 equal (`c8ad9374...cb3`). Indexed with `touch` and the scan broadcast; `_id` 6080.
- VIEW through the MediaStore URI. Confirm 1: "Restore c349imp-F6.rtb? All current data will be replaced." Confirm 2: the older-backup text. Confirm 3: "This backup holds 8 files. From now, importing it on this phone may take about 20 minutes, or longer. ... The import needs about 3.5 GB of free space on this phone. About 100.1 GB is free. The saved data in this backup, not counting images and other files, is about 77 MB, and reading it needs several times that much memory, so a phone may run out of memory and stop. ... Continue?"
- Phase times after confirm 1 appeared (confirms 2 and 3 waited for the runner's tap, about 100 s idle at confirm 2): "Save your current data first" 17.5 s, "Check contents" 18.8 s, "Copy files" 139.4 s (counter reached 2560.0 MiB / 2560.0 MiB), "Load the backup" 439.6 s, "Restore other settings" 561.4 s, notice 561.7 s: total 9 min 22 s. Peak PSS (`dumpsys meminfo`, 633 samples) 339,953 KB (soft number).
- Final notice: "The backup was imported. The data you had before is kept in the list of earlier saved versions, where it ages out like any other. Refreshing your app." After reload: "Characters (500)", the same names as before (the same synthetic set, so the page text alone does not show a change).

### R6 #276 DV-S8-2 step 2 (target deleted during the export, run 6)

- Profile: the F6 profile (500 characters). Settings > "Backup & Files" > "Save RisuTanium Backup (.rtb)" > confirm ("Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. ...") YES > the Android save dialog; default name `local-20261207.rtb` replaced with `c349imp-fail.rtb` through `pick` and `input text`; Save pressed at epoch 1796651986699.
- Deviation: the watcher fired `rm -f /sdcard/Download/c349imp-fail.rtb` (exit 0) when the step "Add other app data" became current (epoch 1796652000504), not at "Add assets". The progress stayed on "Add chat images, video and audio" afterwards; "Add assets" was never current in the polled window. The row is therefore not covered at the assets phase and should be re-run there if the phase matters.
- Result notice (DOM text, `r6-08.png`): title "Saving an .rtb backup", heading "Couldn't save the backup", body "Your data wasn't changed. The backup failed. The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again." "Backup saved" was not observed.
- `ls -l` afterwards: `/sdcard/Download/c349imp-fail.rtb` existed again, 2,692,622,049 B (the app kept writing to the path after the delete).
- Cause of the deviation: the runner's first watcher script was set to fire on "Add other app data"; it was replaced but had already fired. The first two taps of the run ran with offset y=0 (one landed on the Plugin page, harmless, closed again). Removed by exact name; `ls` then returned "No such file or directory".

### R7 #276 S14a D3 leg 1 and the pick leg, S14b D10 (runs 7, 7b, 7c)

- Run 7: `pm clear` (authorised, synthetic profile) gave Welcome step 1 with the notice "No saved data was found, so RisuTanium created a new empty profile. ..." and the buttons "Start setup", "Restore a backup", "Skip setup". Tapping "Restore a backup" does not open the picker at once: two web confirms come first, "Load this backup? All current data will be lost." and "Are you sure? All current data will be lost." (NO and YES each); the three Welcome buttons read `disabled` during them. After the second YES `mCurrentFocus` was `com.android.documentsui/.../PickActivity`.
- Leg 1: one `input keyevent KEYCODE_BACK` over the picker (command started 1796652515889, returned 1796652516450, exit 0). The 250 ms poll: disabled (`111|`) at 1796652515496 and in samples after it until the flip (the last disabled sample is not recorded), first enabled sample (`000|`) 1796652516516, i.e. the Welcome buttons enabled about 0.07 s after the Back command returned. The row text says about 2 s; the sampling granularity was 250 ms. `mCurrentFocus` returned to MainActivity (`2-afterback.png`).
- Runs 7 (second part) and 7b ended in PICK-LOCK. Run 7: `pick` was called before the picker was open (sequencing error). Run 7b: the picker was open and `pick --name c349imp-F1s.rtb` returned `no-match` (exit 3); the run pushed the file without `touch`, the scan broadcast or a `content query`, and the runner did not interpret `3-nomatch.png`; run 7c added those steps and the pick matched.
- Run 7c (after `touch`, the scan broadcast and a `content query` showing `_id=6073`): `pick --name c349imp-F1s.rtb` matched (`[189,740][569,810]`, exit 0), `tap` exit 0 (`3-picker.png` shows the file in the list at 4.67 MB). No older-backup confirm and no memory confirm appeared. Progress: "Restoring a backup" with a Cancel button during "Check contents", "Still working. Large files can take a while.", "Copy files" 0.3 to 3.8 MiB with the note "This step can't be stopped midway" and Cancel gone, "Load the backup", "Restore other settings", reload; first main-UI sample "Characters (19)" about 64 s after the pick tap. The Welcome buttons were disabled in every sample from the first confirm until the Welcome page was gone (`4-progress.png`, `5-end.png`).
- D10: the en Welcome button reads "Restore a backup" (no "(.bin or .rtb)" text on Welcome). The boot offer screen was not reachable in run 7 (the inventory adds that it cannot be placed on a release build), so the "(.bin or .rtb)" label and the dismiss leg were NOT RUN; the inventory notes this needs a debug APK.

### R8 #372 TalkBack focus after the import pick (runs 8 and 8b)

- Run 8 stopped before TalkBack: the Home "Import character" control (in `HomeEmptyHero.svelte`) is rendered only when the library is empty, and the profile held 19 characters (`0-home-en.png`; `[data-part=home-empty-hero]` absent over CDP). Emptying the profile by hand was not allowed.
- Run 8b: authorised `pm clear`, then Welcome in English, language radio switched to Korean (`input[type=radio][value=ko]`), "설정 건너뛰기", giving the empty Home with "캐릭터 가져오기" (`s0-home-ko.png`). Fixture: the 519 B card PNG under two exact names in `/sdcard/Download`.
- TalkBack on through `session.ps1 -Action on` (tbdriver; `tb.mjs ping` ok). The Import control was reached with `tb.mjs next` (17 steps in rep 1, 20 in rep 2) and activated with `tb.mjs activate`; speech "Downloads", "Showing items 1 to 11 of 57"; `mCurrentFocus` PickActivity (`rep1-picker.png`, `rep2-picker.png`). The file was chosen with guard `pick` and `tap`, which uses a UI dump while TalkBack is on; the dump ran before the return, but this is the known interference noted in the tbdriver README.
- Rep 1: the poll started 11,349 ms after the tap (tool-turn gap), so the first 11 s after the return were not sampled. a11y focus: none at every sample; input focus TextView "1개 항목을 가져왔습니다"; DOM `activeElement` H3 "1개 항목을 가져왔습니다". The string 취소 occurs 0 times in `events-rep1.txt` (4000 items).
- Rep 2 (after "가져오기 되돌리기" reset the library): poll started at the tap return. t+301 ms input focus TextView "캐릭터 가져오는 중"; from t+711 ms "1개 항목을 가져왔습니다"; a11y focus empty at all 19 samples through t+8852 ms; DOM `activeElement` H3 at about 1.4 s and 8.9 s. Screenshots `rep2-1s.png`, `rep2-8s.png`.
- Observation for the row: focus landed on 취소: no in rep 1 and rep 2. In rep 2 the import of the 519 B synthetic card finished within 711 ms of the return (rep 1 was sampled too late to say), so the pending card with a 취소 button was never in a sampled frame; whether focus would land on 취소 on a slower import is not answered. The row's "done when" (2 reps on 취소) was therefore not tested against a visible 취소.
- Caveats: the reset between reps tapped "가져오기 되돌리기" with a raw tap while TalkBack was on (runner: "setup bypass"); tbdriver, a second accessibility service (typeAllMask), was active during both reps; after teardown one more "확인" tap opened the imported character's chat and the app was left on its sidebar; the rep 1 focus log interval was about 450 ms for 8.5 s.
- Teardown: `session.ps1 -Action off` read-back equal to before (`enabled_accessibility_services` null, `accessibility_enabled` 0, `tts_default_synth` null, `wifi_on` 0); independent read-back through the guard equal. Pushed files removed by exact name. The UI language was not reverted (see below).

### Rows with no new run

- #260: the inventory found the row already answered (min(20%, 5 s) threshold on all 6 cells and both routes on 2026-10-29, and cell C after CHORE-601), so no re-time was run. The inventory notes the import path changed since (CHORE-399, progress popups, #173 stage 2), so the maintainer may still want a regression re-time of cell A open-with. NOT RUN.
- DV-S13-1 and DV-S13-3 (true share), D5, DV-S8-1, DV-S9-3: see the table.
- DV-S8-3, DV-S9-2, Back on the password prompt: STALE with the earlier answers named in `Agents/Findings-2026-12-07-phone-import-349-inventory.md`. Those records exist only off-repo; details such as which PC build each row used are the inventory's reading and were not re-checked here.

## Phone state left

The phone (phone 2) holds the empty profile created by the last authorised `pm clear` in run 8b, with one trashed imported synthetic card, UI language Korean (the starting value was English, browser default), "Use Chat Message Copy" ON in the profile that no longer exists, and the clipboard holds the run 3d M6 copy. TalkBack, tbdriver settings and the helper files are back to their pre-run values. The original F1 profile (19 characters) is gone. Lease released once, clean.

## Owed or leftover

- DV-S13-1: maintainer's hand (one real Share of a .rtb from My Files and another file manager; the provider's MIME and name).
- DV-S13-3 and a true multi-item share for DV-7 and DV-8: need `SEND_MULTIPLE` (no adb route) or a hand share.
- S14a D5: needs a cloud provider (network off by rule).
- S14b D10: needs the boot offer state (debug build); D11 optional.
- DV-S8-1 and DV-S9-3: PC Tauri rows.
- DV-S8-2 step 2: re-run at the "Add assets" phase if that phase is wanted.
- #274: clipboard read (`NotAllowedError`) and paste half.
- #372: a visible 취소 button is needed (slower import, a larger card, or a human tap); a longer card may be required.
- DV11: assets-dir listing after the kill was not checked.
