# Findings: device rows owed by the nra batch (#2707: E1 `.rtb` marker, boot restores native, `.bin` marker)

Date 2026-12-22. Refs #2595, refs #2545, refs #2597. Observations only; no application code changed, nothing closed. Judgements are the orchestrator's; the runners (`device-tester`, one dispatch per run) recorded observations. Raw files stay in `%TEMP%\risu-b715\nradv\` (not committed): `run1`, `run1b`, `run2a`, `run2b`, `run2c` (each `result.md`, `adb-commands.log`, `shots\`), `end\` (end census and helper evidence), `build-debug\`, `pre-build-status.txt`, `post-build-status.txt`, `post-build-diff.txt`.

## Build identity

| Item | Value |
|---|---|
| Source | `origin/main` `969e2dac5c5b07af62374472f3f03a7dbe5fa9f4` (merge of #2707), isolated detached worktree under `%TEMP%\risu-b715\nradv\src`, `node_modules` junction, only the gitignored generated Android files copied in (`generated/`, `proguard-tauri.pro`, `tauri.build.gradle.kts`, `tauri.settings.gradle`); no source copied |
| Build | `build-apk.ps1 -Kind debug`, verdict pass, heavy slot A and the `android-build` lease held and released |
| Worktree state after build | `git status --short`: `AndroidManifest.xml` and `gradlew` (line endings only); `git diff --ignore-cr-at-eol --stat`: empty |
| APK sha256 (device `base.apk` read back by `apk-readback`, match yes) | `d7e56b19ca406f768539793c4bd2f4302c3d5ae230a31d0f47c2a175b6685a47` (373,940,456 bytes, versionName 0.1.3, versionCode 1003) |
| Phone | Note 9 phone 1, `SM-N960N`, serial `29f3cde9193f7ece`, ports 6270-6271, lease `nradv-phone` (helper `start` ok, helper `end` ok, census clean, released, `needsReset` false) |
| Fixture | synthetic `nradv-160m.bin` (`synth-bin-gen.mjs --seed 2595 --scale small --assets 40 --asset-bytes 4000000`, 228,498,102 bytes, 50 characters); the `.rtb` was made by the app from it (228,496,834 bytes) |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at start and end; `reverse --list` empty at the end; no Wi-Fi window |

Note: main moved to `3da5aff8c` (#2706) while the rows ran; the rows ran against the `969e2dac5` build named above.

## Route taken and why (read first)

The brief asked for the native file picker, pressed through the guard (`pick --name`, then `tap`). On phone 1 every native press was refused: `adbg pick --name local-20261222.rtb --wait-s 20` exited 4 ("the protected-node answer of the dump is malformed; not a no-match") on three attempts (run1 once, run1b twice after the guard README's two permitted transport retries), with the file visible in the first row of the Downloads list in the screenshot. No PICK-LOCK; Back once and the sweep each time (app in front, DocumentsUI adj 900). Per the STOP rule the native-pick legs are OWED. A guard `pick --id android:id/button1` had worked earlier in the same run on the save sheet, so the failure is specific to the open-document listing (the Downloads folder on this phone also holds other large files). Cause not established; **not a maintainer finger need as such, but a guard defect to file** (see Issues below).

The in-page rows ran through the CDP file-chooser intercept (standing policy MC-10710): the app receives an in-page `File`, not a native link. That exercises the JS arm of the marker (`copyRtbEntries`, the `backuplocal.ts` shared set point, the boot check) but **not** the native-link arms. Every row below says which arm it covered.

## Rows

| Row | Arm covered | Result |
|---|---|---|
| DV1 `.rtb` interrupted: notice once | page (in-page File) | PASS (try 6) |
| DV1 relaunch again: none | page | PASS |
| DV1 completed restore: none | page | PASS |
| DV1 native-link leg (picker) | native | BLOCKED, owed (guard exit 4) |
| DV2-1 `.bin` force-stop mid-copy: notice once, then none | page (in-page File) | PASS (run2c) |
| DV2-2 `.bin` reload mid-copy | page | OBSERVED, differs from the handoff wording (below) |
| DV2-3 completed `.bin`: none | page | PASS |
| DV2 native `.bin` with a captured link | native | BLOCKED, owed (guard exit 4) |
| DV3 `pm clear`, boot-screen `.rtb` pick: native copy | native | BLOCKED, not run (needs the picker; the destructive dispatch was not started) |
| DV4 reload during DV3's copy, re-pick, relaunch | native | BLOCKED, not run (needs DV3) |

### DV1 (`.rtb`, in-page File), PASS on the page arm

Route: Menu > Settings > Backup & Files > "Load Backup Locally" > two confirms > `adbg file-chooser ... --text YES --file .../files/nradv.rtb` (copied from the Download copy to the app files dir by `shell cp`, exit 0, 228,496,834 bytes). The task card ("Restoring a backup") shows steps and an `aria-valuenow` bar; it prints no byte count for the `.rtb`.
- Try 5: force-stop 1.9 s after the pick, in the first "Copy files" phase (bar 20, before the newer-data confirm). Relaunch: no notice (screenshot `run2a\shots\g0`). The earlier phase is before the marker's set point (the copy of entries); consistent with the design, not a failure.
- Try 6: pick, "Copy files" (bar 20), newer-data confirm, YES, then force-stop 0.73 s into the second "Copy files | Still working" phase. Relaunch: the page text held "The backup restore was interrupted. Restore the same backup file again to finish." exactly once (`occurrences=1`; screenshot `run2a\shots\i0-relaunch-a.png`, bottom sheet with OK); dismissed.
- Step 3: force-stop and relaunch: none at 5 s and 9 s (`i2-relaunch-b.png`).
- Step 4: a completed restore (home at 8.4 s, 50 characters), force-stop 3 s later, relaunch: none (`j1-relaunch-c.png`).
- DQ-R9 check: `run-as ... ls assets` after each stop: 320 entries, `risu-write-*` 0, `*.tmp` 0 (guard allowed `shell run-as io.github.yor42.risutanium ls assets`).
- Runner slips: tries 1, 2 and 4 misread the progress bar (no stop sent), try 3b's stop never reached the device (a PowerShell variable clobbered the log variable, guard exit 1); the brief's 3-try cap was exceeded (6 starts). No state hand-edited.

### DV2 (`.bin`, in-page File)

- DV2-1 (run2c, one start): stop sent at the first reading with bar 60 and "Finish copying files 125.1 MiB / 217.9 MiB" (10.5 s after the pick). Relaunch 1: the notice text once (`run2c\shots\c0-relaunch1.png`), dismissed. Force-stop and relaunch 2: none (`e0-relaunch2.png`). PASS.
- DV2-2 (run2b): after a `location.reload()` (a `Runtime.evaluate`, not `Page.reload`; no `beforeunload` dialog appeared) at 125.6 to 141.3 of 217.9 MiB in "Finish copying files", the interrupted text was already on the page 146 ms later, count 1, with **no** "Finishing an interrupted restore" card (`reattach` false) and no progress element; the app pid was unchanged; about a minute later it was still the one sheet (`run2b\shots\h0-after-reload-late.png`). After OK, two force-stop and relaunch cycles showed none. This differs from the handoff's DV2 wording ("reattach card, one text, then none"): on the in-page arm no reattach card exists, because no native job was running (the card belongs to the native arm). The text appearing right after an in-process reload (not only after a process kill) is by the design of the boot check; not judged as a defect here. The native-link reattach card leg remains OWED.
- DV2-3: a completed `.bin` restore (home at about 20 s, 50 characters), force-stop and relaunch: none (`dv23-poll.txt`, `j1-relaunch.png`). PASS.
- Observed while running: after a completed `.bin` restore, an app notice sheet ("To keep memory use low, this app now stores each character's full data separately ...", button OK) covers the page, and **while it is up a restore started from Backup & Files shows no task card** (`[aria-valuenow]` count 0) although the restore runs; with the sheet dismissed the card shows (`run2b\shots\d0-mid.png`). Not part of this batch; listed as an observation for the owner of that notice.
- The newer-data confirm did not appear in any `.bin` start (it appeared in the `.rtb` runs).

### DV3 and DV4 (boot screen, native copy)

Not run. They need a first-life boot screen after `pm clear` and a native `.rtb` pick, which the guard route could not press (exit 4). No `pm clear` dispatch was started because the destructive row could not have answered its question; the helper `end` ran `pm clear` as every end does. **Open from the handoff, still owed:** whether the host bridge is bound at the boot screen (the `KeepAliveService` "Restore line shown" and card bytes), the Welcome first-run `.rtb`, the MC-15041 and MC-15044 behaviours.

## Maintainer-only rows

None that need a real finger. DV3 and DV4 can run once the guard's `pick --name` works on a Downloads folder that holds these files; if the maintainer prefers, the same two rows can be tapped by hand on a Note 9.

## Issues to file (failures become issues, not fixes)

1. (#2718) Guard `pick --name` exit 4 "protected-node answer of the dump is malformed" on the DocumentsUI Downloads list of phone 1 (build `969e2dac5` debug APK run, guard r26 or later), three times in a row, with the target name on screen; `pick --id android:id/button1` worked on the save sheet in the same run. Blocks every native-pick row (DV1 native leg, DV2 native leg, DV3, DV4).
2. In-page restore: the task card is not shown while an app notice sheet is in front (observation above).

## Cleanup

`/sdcard/Download/local-20261222.rtb` removed by exact name (guard `shell rm`, then `ls` no such file); `nradv.rtb` and `nradv-160m.bin` in the app files dir are gone after the end helper's `pm clear` (`ls` no such file). The phone keeps the debug build under test (`d7e56b19...`), not the stock APK; no stock reinstall was requested for this run.
