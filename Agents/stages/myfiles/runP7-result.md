STATUS: P1, P2, P3 (no chooser), P4 (partial) ran. Lease myfiles-phone6, fix3.apk installed by the helper start.

Setup: net-status wifi_enabled=off associated=no validated=no; reverse --list empty; push exit 0 (152085 bytes); ls -l 152085 bytes; am start My Files exit 0 (delivered to running instance). p1-a.png: Download with myfiles-probe.rtb.

## P1
Tap 2026-12-22T16:14:44.9+09:00, one `shell input tap 364 1650`, exit 0. p1-b.png (3 s later): RisuTanium in front, splash "Reading your save 2/7". No chooser, no no-app dialog.

## P2 verbatim
(a) logcat START u0 (the 16:14 line is this tap; the 15:53 line is the earlier probe run):
`12-22 16:14:45.661  1040  3304 I ActivityTaskManager: START u0 {act=android.intent.action.VIEW dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/myfiles-probe.rtb typ= flg=0x1 cmp=io.github.yor42.risutanium/.MainActivity (has extras)} from uid 10130`
(b) dumpsys activity activities:
`intent={act=android.intent.action.VIEW dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/myfiles-probe.rtb typ= flg=0x10000001 cmp=io.github.yor42.risutanium/.MainActivity}`

## P3
No chooser appeared.

## P4 (partial)
p4-a.png (about 9 s after the tap, 4:15): first-run welcome screen (language choice, step 1 of 7) with an info dialog "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup file." and OK. No restore confirm and no file-specific error was visible. Nothing to answer No/Cancel; I did not tap OK and did not go further (the install is fresh and empty). Observation only: the app was started with the .rtb intent but showed first-run onboarding.

## Cleanup
rm exit 0; reverse --list empty; net-status wifi_enabled=off associated=no validated=no; end helper ok.
