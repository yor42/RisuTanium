STATUS: P1 ran, P2 ran (no START for the tap), P3 ran (no-app dialog; My Files log captured), P4 not run (our app did not open).
Lease myfiles-phone3, run folder runP4, fix.apk (FIX filter) installed by the helper start.

Setup: net-status wifi_enabled=off associated=no validated=no; reverse --list empty; push exit 0 (152085 bytes); ls -l shows 152085 bytes; `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` exit 0 (task brought to front). p1-a.png shows Download with myfiles-probe.rtb.

## P1
Tap time 2026-12-22T16:01:50.3+09:00, one `shell input tap 364 1650`, exit 0. p1-b.png (3 s later): Samsung dialog "Play 스토어에서 검색 / 이 형식의 파일을 열 수 있는 앱이 없습니다. Play 스토어에서 필요한 앱을 찾을 수 있습니다." with buttons 취소 (Cancel) and 검색 (Search). The no-app dialog appeared; our app did not come to front; no chooser.

## P2
(a) logcat -d lines with START u0 matching io.github.yor42, myfiles-probe or typ=: only the two older lines (15:53:37.674 VIEW from the previous run, and 12:53:30.261 host launch). No START line at 16:01:50-51 for this tap. 
(b) dumpsys activity activities: no line for io.github.yor42.risutanium with intent={ or mIntent (empty output).
My Files log (myfiles-log.txt, last 60 "myfiles" lines, 60 lines, COMPLETE for that filter) at the tap, verbatim key lines:
`12-22 16:01:51.425 ... I MyFiles : [3194/FileExecute         ] getOpenFileIntent fileType: 0  mimeType:`
`12-22 16:01:51.463 ... I MyFiles : [3195/PackageCheckUtils   ] isPackageInstalled, versionCode: 85421220, minVersionCode: 0`
`12-22 16:01:51.465 ... E MyFiles : [3196/FileExecute         ] There is no activity for this intent. type  scheme:content`
`12-22 16:01:51.474 ... I MyFiles : [3200/ListItemClickHandlerStore] LocalItem - handleItemClick() ] result : -1 , currentPageType : LOCAL_INTERNAL , isChoiceMode : false`
Observation: My Files built an open intent with empty mimeType, fileType 0, scheme content, found no activity for it (its own resolve check) and showed the Play Store dialog; it never started an activity.

## P3
No chooser. The no-app dialog appeared with the fix filter. One tap only (no variants). Dialog answered with 취소 (tap at 300,1950, exit 0); p4-a.png after.

## P4
Not run: our app did not open.

## Cleanup
rm of the fixture exit 0; reverse --list empty; net-status wifi_enabled=off associated=no validated=no; end helper output in handback.
