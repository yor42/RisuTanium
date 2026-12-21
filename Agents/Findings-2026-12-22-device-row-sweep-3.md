# Findings 2026-12-22: Note 9 device-row sweep 3 (#2555, umbrella #2305; F3 #2503/#2504/#2505; #2562, #2561, #2514)

Ticket session `claude/rowsweep3`. Raw per-run result files are in `Agents/stages/rowsweep3/` (`A1`, `B1`, `C1`, `C2`, `D1`, `D2`, `E`, plus fixture and card notes); screenshots stay in scratch `%TEMP%\risu-b715\rowsweep3\run*`. Verdicts are mine, taken from the runners' result files, mock logs and guard-log lines they quote; a runner's handback is not evidence. Runners cannot hear: the audible rows rest on the maintainer's own listening, asked through AskUserQuestion.

## Build identity and limits (read first)

- Source: origin/main `441e20a1c03e1ddb5ea17b6209f33dede890055a` (contains #2562 open view, #2561 Iris E3, #2563 hybridmem S3), built in the scratch tree `%TEMP%\risu-b715\rowsweep\src` (detached HEAD).
- **Dirty state, both APKs:** the scratch tree carries the sweep 1 and 2 patch (`Agents/stages/rowsweep/scratch-patch2.diff`): a test CA root plus `mock.test` mapping in `streamed_fetch.rs`, a socket factory trusting that CA in `SchedTransport.kt`, the public cert `rowsweep_ca.pem`, and a line-ending-only change to `gradlew`. `git diff --ignore-cr-at-eol` is those three files, 57 insertions, 3 deletions. It touches no scheduling, claim, visibility, notification, TTS, restore or app-data code.
- **Debug APK** (`build-apk.ps1 -Kind debug`, 200 s): `rowsweep3-debug.apk`, sha256 `37745AB8B0AA0B1F74A2EA90BFFB30DDFBF593E3D56000197397779CBF160D5C`. Used for runs A, B, C, C2, E.
- **Release `.measure` APK** (`build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned, then `sign-install.ps1 -SignOnly` with the persistent test key): signed sha256 `A372CE5B79DE545BC16725DBF83E3DC6BBA1B7C5FC5F4248F6E22C469B601EF5` (unsigned build `11DA1C91...C7E1`). Minified release JS, Rust measure feature on. Used for runs D1, D2.
- Phone 1 (`29f3cde9193f7ece`) ran B, D1, D2, E; phone 2 (`2ac80128013f7ece`) ran A, C, C2; both Android 10, leased through workflow-control, one `device-tester` subagent per run, each ended with the reset helper (baseline equal, released). Wi-Fi was off (`net-status` off/no/no) at the start and end of every run; windows only in run A. Fold 7 and Tab S9 untouched. Build slot released before the phone leases were taken.
- Signer mismatch (MC-3874): phone 1 took the MC-3874 `uninstall` then `install -r` twice (debug to test-signed release, and back); synthetic data only. No device `base.apk` hash was read back for run E (no allowed guard form), so run E's APK identity rests on the install exit codes.
- Runs A, C, C2 started on an empty app (the helper `pm clear`s), so each built its synthetic characters, preset and mock connection through the UI.

## Verdict table

| Row | Source | Verdict | Evidence |
|---|---|---|---|
| F2-1 `Restore line shown` once, `Restore line ended` at the end | #2504 pending claim (blocking) | **PASS** | `D2`: logcat tag `KeepAliveService`: `Restore line shown` 08:08:42.087, `Restore line ended` 08:13:39.293, one each (297 s apart) |
| F2-2 wake lock `risutanium:nativeImport` held during copy, not after | #2504 | **PASS** | `D2`: host sampler every about 6 s: `NONE` before; first held 08:08:46.690, held in every sample through 08:13:39 (also while the screen was Dozing); `NONE` at 08:13:53, 08:14:13, 08:14:19 |
| F2-3 percent low at first sight, higher later | #2504 | **PASS** | `D2`, shade screenshots of our card only: 12 % (08:09:07), 18 %, 45 %, 72 % (08:12:09); in-app 1515.6 / 1953.0 MiB at 08:12:22, 1918.4 at 08:13:30. Rising, so the two exports are not swapped. The card title is localized by the phone (Korean) |
| F2-4 no `Native restore progress unavailable` | #2504 | **PASS** | `D2`: 0 matches in a 10.2 MB `logcat -d` covering the whole restore |
| F3-b hidden over 70 s during copy, return and commit | #2505 D7 | **PASS** | `D2`: HOME at 08:09:18, hidden about 3 min; 18 % (08:09:25) to 45 % (08:10:48), 83 s apart, both hidden; back in front at 08:12:20; library showed the restored character at the end |
| F3-c screen off over 60 s during copy | #2505 D8 | **PASS** | `D2`: `KEYCODE_SLEEP` 08:10:57, `mWakefulness=Dozing` with the lock held at 08:12:03 (66 s off); 72 % at 08:12:09; copy finished 08:13:39 |
| F3-a native route taken (driver line with counts, no `put_assets_batch_b64` during assets) | #2505 D6a | **INCONCLUSIVE** | `D2`: release build, no CDP, no console. The native signals (restore line, wake lock, native card, byte counter in MiB) show a native copy ran; the driver line and the absence of page-side asset batches were not observable |
| F3 Settings-picker route (D6a proper) | #2505 D6a | **OWED** | `D1`, `D2`: the app's picker opens on DocumentsUI Recent and never listed `long.rtb` (also after one `MEDIA_SCANNER_SCAN_FILE` broadcast); the pre-seed `OPEN_DOCUMENT_TREE` did not move the tree picker; no allowed guard route reaches a file below the storage root. The restore that ran came from Share > RisuTanium in Samsung My Files (an `ACTION_SEND` content URI), not from the Settings picker |
| F3-e opened-file route (D6b) | #2505 D6b | **PARTIAL** | `D2`: Open from My Files says "no app can open this file type" (Play Store offer); Share works and starts the restore. VIEW was not tried by hand. See #2573 |
| F3-d reload mid-copy: reattach card | #2505 D9 | **OWED** | `D2`: no CDP on a release build, so no `Page.reload` |
| F3 desktop real-IPC row (D12) | #2505 | **OWED** | not attempted: needs a desktop Tauri build and its synthetic sandbox profile; no desktop run in this session |
| F3 open-to-start time and large-backup confirm | #2505 D13 | recorded | `D2`: the large-backup confirm read "200000 files ... about 15 minutes ... needs about 2.8 GB"; the copy phase took 297 s for 1953 MiB (about 6.6 MiB/s, 200,000 stored files of 4 to 16 KiB). The estimate is about three times the measured copy time on this phone; the whole restore from the last YES to the library took about 5 min 45 s |
| DV-13 open view during a native run | #2562, #2305 | **PASS** | `A1` R1 (run K4): hidden, app opened at ARRIVE + 15.2 s: the open conversation showed "Scheduled reply being written" with a red Stop, and the user turn and the reply appeared at DONE + 5 s without leaving the conversation; one mock ARRIVE |
| DV-13b Stop on the mirror line | #2562 | **PASS** | `A1` R2 (K2): Stop at ARRIVE + 28.5 s; the line went, the turn stayed with "No reply was received", no reply stored, no running job left for our package, the row reads `Last: failed` |
| DV-13c slot with the conversation already open | #2562 | **PASS** | `A1` R3 (K3): ARRIVE 0.6 s after the slot; "being written" with Stop at +8 s; the reply appeared by itself at DONE + 6 s; row `Last: done` |
| DV-16 job timing, Android 10 | #2305 | PASS (10) / OWED (16) | `A1` R4: hidden K4 69.6 s behind the slot (Wi-Fi validated); K3 0.6 s (app in front). K1 and K2 were 5 min 51 s and 3 min 49 s late only because "Scheduled runs" was still off on the fresh install (see observations). No Android 16 phone |
| DV-11 `bmgr` backup excludes `no_backup/sched` | #2305 | **INCONCLUSIVE** | `A1` R6: `bmgr list transports` exit 0 (Google transport current); `bmgr backupnow io.github.yor42.risutanium` was allowed, exit 0, "Transport error": no backup data was produced, so exclusion is unproven. A restore leg was not run |
| DV-15 job-only process | #2305 | **OWED** | `A1` ran out of time; `C2` could not run it (the Wi-Fi window never associated; `net-status` never read associated, cause not investigated) |
| DV-8, DV-10 reboot and unlock, DV-12 overnight, natural Doze | #2305 | **OWED** | the guard refuses reboot; DV-12 needs an overnight Samsung device; natural Doze was not waited for (forced idle was recorded in sweep 2) |
| E3-1 open-character binding | #2561, #2374 | **PASS** | `C1`: after picking the assistant on the open character, the chip "Reading Synthetic Alpha" with an X; the scripted read of Alpha ran with no question (the next mock request carried the result about 250 ms later); the Beta read asked `Let this assistant read "Synthetic Beta" for this reply?` with NO, Stop reply, YES; Yes returned Beta's data; clearing the chip made the next Alpha read ask again |
| E3-2 Stop reply on the question | #2561, #2552 | **PASS** | `C1`: at 360 dp NO and Stop reply share one row, YES full width below, no clipping; Stop reply removed the sheet, marked the step "stopped", the mock saw no follow-up request (ARRIVE count unchanged 8 s later); the Back key answered No and the run continued with the refusal text |
| E3-P private card asks the private question | #2561, #2374 | **PASS** | `C2`: imported `private-card.json` through the CDP file chooser (in-page file); bound as the open card the question was `"Synthetic Private" is private. Let this assistant read its content, attached modules and chat for this reply? What it reads may be kept in this conversation and in the assistant's memory.` with NO, Stop reply, YES; NO returned `Error: that character is private and its content is not readable.`; a second send answered YES returned the card data; "Synthetic Plain" bound asked nothing |
| TTS D3 English Test voice and Stop, audible | #2514 | **PASS** | `E` S1: maintainer heard the speech; focus `GAIN_TRANSIENT_MAY_DUCK`, track started and stopped, Stop at 08:41:07 ended it |
| TTS D4 Korean and mixed Read aloud | #2514 | **PASS** | `E` S2 and S3: the maintainer heard both and judged the language right in each. `B1`: the Samsung engine's own log named `ko-KR-default` for both texts. `E`: the same engine log line (`ko-KR-default`, `kor-KOR-f00`) appears for every step including the English S1 and S4, so the engine log names the phone's default voice, not the text language; the maintainer heard English read correctly |
| TTS D5 auto reading after a reply, bar Stop, audible | #2514 | **PASS** | `E` S4: reading began 1.5 s after the Send click with no tap; the maintainer heard it; bar Stop at 08:44:26 ended it |
| TTS D11 `__risuTaniumHost` and `speechSynthesis` | #2514 | **PASS** | `B1`: `"object"` and `"undefined"` |
| TTS D10 engine disable then enable | #2514 | **OWED** | `B1`: the Disable button of `com.samsung.SMT` is greyed out in app info; nothing was disabled. `pm disable-user` stays refused (DZ-6) |
| TTS D12 TalkBack | #2514 | **OWED** | `B1`: the only tbdriver recipe needs `settings put secure` forms the brief does not allow |
| TTS D14 ducking | #2514 | **OWED** | `B1`: the only sounding source the guard-allowed forms produced, the built-in Samsung player, requests a permanent GAIN; our reading got `AUDIOFOCUS_LOSS`, stopped its track and abandoned focus within 6 ms, focus stack empty afterwards. That is a loss case, not a may-duck case |
| TTS D13 Android 11+ `<queries>` | #2514 | **OWED** | the maintainer allowed the Tab S9 for this row; no run was staged on it in this session (no Tab S9 runner path was prepared). Phone 1 and 2 are Android 10 |

## Observations and disclosures

- **"Scheduled runs" is OFF after a fresh install.** Runs A started saving schedules (K1, K2) that never ran until the master switch in Settings > Reminders and scheduled runs was ticked and the confirm answered; no job existed and no request arrived for 400 s. This is how the setting is shipped; recorded because every row that schedules a run after `pm clear` needs it first. Not a defect claim.
- Hybrid refused to start an assistant until a persona was typed (`C1`, `C2`). Recorded, not judged.
- `D1`: the guard's `pick` and `exec-out screencap` need `--out` before `--`; `pick` needs `--state`. `C1`: the guard `pick` exited 4 ("protected-node answer of the dump is malformed") on the Android card picker, so the card import for E3-P was redone by the CDP file chooser in run C2.
- Runner input slips (own app only, corrected): wrong fields filled on connection and Language forms (`B1`, `E`), two accidental native picker openings in `C2` closed with one guard Back each, no selection. A forward `tcp:6311` that no run of mine created was left alone.
- Guard forms used beyond the brief's list: one unfiltered `shell dumpsys alarm` (`A1`, output discarded); `forward`, `dumpsys audio`, `logcat -d`, `date` (`E`, all exit 0); `am broadcast MEDIA_SCANNER_SCAN_FILE` and two `am start` of My Files (`D2`, the first with a wrong class name, no side effect). The guard passed all of them.
- `D2` shade screenshots showed other apps' synthetic cards on the phone ("DuckTest"); they were not read or used. Other `dumpsys notification` reads were filtered to our package.
- Fixture: `long.rtb` (2,089,491,008 B, 200,000 stored assets) was left on phone 1 after `D1` (the remove omitted `-AllowLarge`) and removed by `D2`. Pilot copy was not needed: the long copy gave a 297 s window.
- Left on the devices: the restored synthetic library from run D2 was cleared by the end helper's `pm clear`; nothing else of mine.

## Issues filed

#2573: opening a .rtb from Samsung My Files by tap finds no app, while Share works (question for the maintainer).

## Still owed (for #2555)

- #2505 D6a Settings-picker route (no allowed guard route to a file under a folder), D9 reload mid-copy (no CDP on a release build), D12 desktop real-IPC row, F3-a driver line.
- #2305 DV-8, DV-10, DV-12, natural Doze, DV-15 job-only process, DV-11 backup-and-restore leg, DV-16 on Android 16.
- #2514 D10 (engine cannot be disabled), D12 TalkBack (settings forms), D13 (Tab S9 allowed by the maintainer, not run), D14 may-duck ducking.
