# Run D result: STOPPED at the picker, F2-1..4 and F3-a..e all NOT RUN

Phone 29f3cde9193f7ece, lease rs3-d, pinned APK sha256 A372CE5B...601EF5 (hash read back on host).

## Setup
- First helper `start` with --apk: STOP, `install -r` exit 1. Direct guard install output (install1.txt): `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]`. No signer detail printed; apksigner not used.
- Per MC-3874: `uninstall io.github.yor42.risutanium` -> Success. Second helper `start` -> census mismatch STOP (package now absent in baseline vs present after install); third `start` -> status ok (resetDone printed false, no rows needed it).
- net-status start: wifi_enabled=off associated=no validated=no. `reverse --list`: empty. Free space 101 GB.
- Fixtures pushed with fixture-push.ps1 (-AllowLarge, RemoteDir fixed to /sdcard/Download, not a subfolder; the script refuses any other dir): pilot.rtb and long.rtb, both verified by device SHA-256.
- App launched fresh (onboarding; "No saved data" notice). Skipped setup, Settings > Backup & Files > Load Backup Locally; two confirms ("Restore from a backup?" then "Continue with the restore?") accepted by YES taps (synthetic device).

## Where it stopped
- Pre-seed `am start -a android.intent.action.OPEN_DOCUMENT_TREE --eu ...INITIAL_URI content://...primary%3ADownload`: output "Activity not started, its current task has been brought to the front"; the tree picker that was in front showed the Internal storage ROOT, not Download (s08.png). Back x2 closed it.
- The app's own file picker (after the second confirm) opened on DocumentsUI "Recent" (s11.png). pilot.rtb / long.rtb are not in the Recent list (top rows: local-20261211 (1).bin, local-20261211.bin, seed603i.bin ...). No folder navigation route exists (taps on picker controls forbidden, drawer not allowed), and `pick --name` on a row that is not visible would no-match and set PICK-LOCK. Not attempted. One Back sent; app back in front (s12 focus MainActivity). Sweep: 3 Backs total (2 after pre-seed, 1 after the picker), DocumentsUI pid 19998 oom_score_adj 900 at the end.
- Observation only: the picker did not honour the pre-seed and the app did not open it inside the target folder. Row owed.

## Rows
F2-1, F2-2, F2-3, F2-4, F3-a, F3-b, F3-c, F3-d, F3-e, pilot copy duration: NOT RUN (no restore started, so no logcat / wake lock / notification data exists). Logcat tag to use next time: KeepAliveService ("Restore line shown"/"Restore line ended"; source KeepAliveService.kt). Plain `shell logcat -d` and `shell dumpsys window displays` passed the guard.
Notes for re-dispatch: `pick` / `exec-out screencap` need guard-form `--out` before `--`; `pick` needs `--state`. A way to get the file in front of the picker is needed (e.g. a folder grant route / earlier-run approach that worked, or the file appearing in Recent).

## End
- Fixture cleanup: pilot.rtb removed from /sdcard/Download. long.rtb REMAINS on the device (2.09 GB, /sdcard/Download/long.rtb): my remove call omitted -AllowLarge (data-ceiling refusal) and I only noticed after the end helper had released the lease. Needs removal by the next holder (fixture-push.ps1 -Remove -AllowLarge ... -FixturePath long.rtb) or a re-push reuse (hash matches).
- net-status end: wifi_enabled=off associated=no validated=no; reverse list empty (none created). End helper: status ok, baseline equal, released, needsReset false. The installed app is the pinned measure-signed build, not the stock debug build.
- Screenshots: s01..s12.png in the run folder.
