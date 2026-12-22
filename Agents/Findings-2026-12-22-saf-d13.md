# Findings 2026-12-22: SAF D-13 second-phone `.rtb` restore (#2592) and the phone 2 `pick --confirm` live check (#2729)

Refs #1920, refs #2592. Docs only; nothing closed. Source records: `%TEMP%\risu-b715\safd13\r1..r4\result.md` (each has the exact guard commands; `adb-commands.log` per run; screenshots in the same folders). Dispatch ids `safd13-r1..r4` (device-tester, Sonnet).

## Verdict

| Item | Result |
|---|---|
| `adbg pick --confirm folder --folder RisuSafSelftest --wait-s 30` on phone 2 (live check of PR #2729) | **PASS: exit 0 both times** (r1 setup bind, r4 re-pick after the restore). Output both times: `confirm folder=RisuSafSelftest done; app-level grant only (MC-14174)`. No exit 4 on phone 2. |
| D-13 second-phone restore (phone 1 `.rtb` to phone 2) | **PASS**, with the limits below. |

## Build identity

- Commit: origin/main `3512f15b3c0cd123e808c8e343c3f35f1d5055ca` (merge of #2729). Build worktree `%TEMP%\risu-b715\safd13\src` (detached; `node_modules` junction; only the gitignored generated Android files copied in). `git status` showed only the known `AndroidManifest.xml` and `gradlew` eol churn and `git diff --ignore-cr-at-eol --stat` was empty (`git-status.txt`, `diff-ignore-eol.txt`).
- `build-apk.ps1 -Kind release -Measure -MeasureFeature`, then `sign-install.ps1 -SignOnly` (test key). Signed APK SHA-256 `696B6CB2296340F3B637BC6989C413799A7621DD5BB033B0EFEED86DD93D99FB`. The device `base.apk` read back equal on both phones (`apk-readback ... match=yes`, r1 and r2).
- Phones: Note 9 SM-N960N x2, Android 10, DocumentsUI versionCode 29. Phone 1 `29f3cde9193f7ece`, phone 2 `2ac80128013f7ece`. WebView: r2 on phone 1 read 156.0.8078.47; r1 on phone 2 printed two `versionName` lines (159.0.8154.107 and 81.0.4044.138) and did not separate the active provider.
- Leases: build slot `safd13-build`; phones `safd13-p1` (served phone 2) and `safd13-p2` (served phone 1). Both phones ended with the helper `end` (baseline equal, released clean).

## What ran

1. **r1, phone 2 setup.** Helper start, fixture `/sdcard/RisuSafSelftest/foo.txt` (13 bytes, synthetic), workspace `d13-ws` through CDP, Choose folder, one `pick --confirm`: **exit 0** (`pick-confirm-output.txt`); workspace showed bound (`s05-bound.png`).
2. **r2, phone 1 source.** Same setup, mock connection, task preset, workspace `d13-ws` bound by `pick --confirm` (exit 0), one model write `d13/note.txt` through the approval card (Allow once; sha256 on the phone equals the host hash of `d13-from-phone-1` plus LF; the step showed Undo, not tapped). Settings, Backup & Files, Save RisuTanium Backup (.rtb). The system save sheet was in front and was pressed through `pick --id android:id/button1` then `tap` only. File `/sdcard/Download/local-20261222.rtb`, 19,817 bytes, SHA-256 `69258347a1061153eaa40929a2a7c0741780db26f6cec8a46c019433af822e23`; pulled to the host with the same hash.
3. **r3, phone 2 restore, first attempt: STOP.** The `.rtb` was pushed as `/sdcard/Download/safd13-d13.rtb` and the restore reached the system file chooser. `pick --name safd13-d13.rtb` exited 3 `no-match` with the chooser in front (file present, hash equal). Per the STOP rule: no tap, Back until the sweep read 900 (2 Backs), app in front, no data change, file removed by exact name. Cause not investigated (the chooser view was deliberately not screenshotted).
4. **r4, phone 2 restore through the guard `file-chooser` verb.** A different documented guard verb that hands one pushed synthetic file to the app's own `<input type=file>` over CDP and never operates the system picker (`file-chooser` verb, guard README). The file went to `/sdcard/Android/data/io.github.yor42.risutanium/files/safd13-d13.rtb` (sha256 equal), and the verb was pointed at the second restore confirmation's YES button (`button[data-variant=confirm]`, offset record from the guard's `offset` verb). Output: `file-chooser ok name=safd13-d13.rtb size=19817 head=19817 mode=selectSingle`, exit 0. No system picker came up.

## Observed after the restore (r4)

- The app reloaded in place (same pid, no restart prompt) and showed the phone-1 data: Utility conversation "write note", workspace `d13-ws`, preset `d13preset`, connection `127.0.0.1:6272`.
- **Not bound on this device.** Workspace `d13-ws` folder section: `RisuSafSelftest` and "This folder is not linked on this device. Choose it to use it here."; buttons Choose folder and Forget all folders only (no Remove folder); `workspace-folder-bound` absent. Nothing was bound without a pick (`s07b-folder.png`, viewed by the orchestrator). Phone 2's own earlier binding from r1 was cleared by the restore, as the plan says.
- **Journal hidden, as far as observed.** The restored conversation showed no step and no Undo control for the phone-1 write (`/undo/i` found nowhere in the page; `note.txt` appears nowhere in the page), before and after the re-pick. Limit: this does not separate "the journal entry is hidden by the not-bound reconcile" from "the page never carried the step"; no journal internals were read (no app state was read or edited).
- **Re-pick binds.** CDP Choose folder, the picker opened inside RisuSafSelftest, one `pick --confirm folder --folder RisuSafSelftest --wait-s 30`: **exit 0**; log lines `step=tree tap`, `step=allow tap`, `done`. The workspace then showed `RisuSafSelftest` with Remove folder and no "not linked" line (`s09-bound.png`, viewed).
- **Folder tools work after the re-pick.** A `folder_write` of `d13/p2.txt` through the approval card (Allow once): phone sha256 `a02bd1516f7102d718f1cfbb6461dd329fd5f00629aa02bc4a25ee7faad696bc` equals the host hash of `d13-from-phone-2` plus LF; the step showed Undo. A `folder_list` step ran (`folder_list | ran | .`), but the app does not show the tool result, so `foo.txt` was not seen in the UI.
- The phone-1 write's Undo entry was not offered after the re-pick either.

## Limits and disclosures

- The restore used the `file-chooser` verb, not the native chooser, because `pick --name` found no row (r3). So D-13 proves the restore, the unbound state and the re-pick; it does not prove that a user can pick the `.rtb` in Android's own chooser on phone 2 (r3 shows the guard's name match failed there). Not investigated further.
- Scripted SAF rows prove the app-level grant only (MC-14174).
- The restored connection card has no URL field, so a second connection `127.0.0.1:6312` was added through the UI and `d13preset` was pointed at it. The restore still carries a connection to port 6272 from phone 1; nothing else of the restored data was edited.
- Installs: both phones carried an app signed with another key. After `INSTALL_FAILED_UPDATE_INCOMPATIBLE` the runner did `uninstall` plus reinstall (BRIEF-TEMPLATE section 5, MC-3874, synthetic data only) once on each phone. The helper `start` stopped once on a census mismatch after the uninstall and passed on the rerun (the known runner-order note).
- **Overwritten file on phone 1.** The save sheet listed an existing `local-20261222.rtb` (228 MB, 6:44 PM, not from this run) and the app's save replaced it with the 19,817-byte backup. Phone 1 is a playground phone, but the earlier file is gone.
- **Leftover on phone 1.** My exact-name `rm` of the backup copy on phone 1 failed (Git Bash rewrote the path, exit 1, nothing deleted) and was not retried before the lease ended, so `/sdcard/Download/local-20261222.rtb` (19,817 bytes, synthetic backup) still sits there. The helper `end` ran `pm clear` but not that file. The fixture `/sdcard/RisuSafSelftest` (with `foo.txt` and `d13/note.txt`) also remains on phone 1, and the same folder with `d13/p2.txt` on phone 2.
- Unlisted guard calls (all allowed by the guard): `input keyevent KEYCODE_WAKEUP`, `shell dumpsys activity activities` (r3, output unused), `shell input text` into the app's own fields (r4). One screenshot each in r3 and r4 was taken while a picker might have been in front and was deleted unseen, so there is no picker screenshot. The r1 call with `--state` after `--` was refused by the guard (exit 2, nothing sent).
- Not run: Tab S9 smoke TS-1..TS-3 (not mine), D-22 and the S3 rows (already in `Findings-2026-12-22-saf3-device-rows.md`).

## Findings for follow-up

- Phone 2's native chooser did not list `safd13-d13.rtb` to the guard's `pick --name` (exit 3, `no-match`), although the file existed in Downloads. Unexplained; not filed as a defect because the chooser view was never observed (no screenshot by rule).
- Nothing in the S3 or restore code failed, so no defect issues.
