STATUS: P1 ran, P2 ran, P3 not applicable (no chooser), P4 partial (no restore confirm reached).
Lease myfiles-phone2, run folder runP3. Start helper was run by the orchestrator (ok).

Setup: net-status start wifi_enabled=off associated=no validated=no; reverse --list empty. Push of fixture exit 0 (152085 bytes), `shell ls -l` shows 152085 bytes. `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` exit 0: "Warning: Activity not started, its current task has been brought to the front".

## P1 (ran)
- p1-a.png: My Files already in Download; myfiles-probe.rtb listed (149 KB).
- Tap time 2026-12-22T15:53:36.9+09:00, one `shell input tap 364 1650`, exit 0.
- p1-b.png (3 s later): RisuTanium splash "Opening storage 1/7". No chooser, no "no app can open" dialog; our app came directly to front.

## P2 (ran), verbatim
(a) logcat -d, START u0 line at the tap (log clock is UTC, 12:53 = 15:53 KST):
`12-22 15:53:37.674  1040  1228 I ActivityTaskManager: START u0 {act=android.intent.action.VIEW dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/myfiles-probe.rtb typ= flg=0x1 cmp=io.github.yor42.risutanium/.MainActivity (has extras)} from uid 10130`
(The log printed that line's timestamp as 15:53:37.674; the other two matching lines are earlier, from a different time or file:)
`12-22 12:47:30.862 ... START u0 {act=android.intent.action.SEND typ=application/octet-stream flg=0xb080001 cmp=io.github.yor42.risutanium/.MainActivity clip={application/octet-stream U:content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/long-sealed.rtb} (has extras)} from uid 10130` (older, other file, not this tap)
`12-22 12:53:30.261 ... START u0 {flg=0x10000000 cmp=io.github.yor42.risutanium/.MainActivity} from uid 2000` (the host-side launch)
(b) dumpsys activity activities, io.github.yor42.risutanium line:
`intent={act=android.intent.action.VIEW dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/myfiles-probe.rtb typ= flg=0x10000001 cmp=io.github.yor42.risutanium/.MainActivity}`
Observation: action VIEW, data content URI from the My Files FileProvider, MIME type empty (typ= blank), flags 0x1 (FLAG_GRANT_READ_URI_PERMISSION) at start; the task intent adds 0x10000000 (NEW_TASK). The intent was explicit (cmp= set), so it was not routed through filter matching by My Files.

## P3
No chooser appeared. Not applicable.

## P4 (partial)
p4-a.png (about 8 s later): first-run welcome screen (language choice, "1 of 7 - Welcome") with an info dialog "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup file." with OK. No restore confirm or error about the file was visible. I did not tap OK and did not go further (fresh install state after the earlier signer-mismatch uninstall; no restore completed or attempted).

## Cleanup
rm of /sdcard/Download/myfiles-probe.rtb: exit 0. reverse --list: empty. net-status end: see helper output below in handback. End helper run (see handback).
