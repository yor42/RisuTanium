STATUS: P1-P3 ran, P4 not run (our app did not open). Lease myfiles-phone4, fix2.apk installed by the helper start.

Setup: net-status wifi_enabled=off associated=no validated=no; reverse --list empty; push exit 0 (152085 bytes); ls -l 152085 bytes; am start My Files .external.ui.MainActivity exit 0 ("intent has been delivered to currently running top-most instance"). p1-a.png: Download with myfiles-probe.rtb.

## P1
Tap 2026-12-22T16:07:47.6+09:00, one `shell input tap 364 1650`, exit 0. p1-b.png: the same Samsung "Play 스토어에서 검색 / 이 형식의 파일을 열 수 있는 앱이 없습니다. Play 스토어에서 필요한 앱을 찾을 수 있습니다." dialog (취소 / 검색). No chooser, our app not in front.

## P2
(a) logcat START u0 lines matching: only the two older lines (12:53:30.261 host launch, 15:53:37.674 VIEW from the probe run). None at 16:07:47-49.
(b) dumpsys: no io.github.yor42.risutanium intent={ or mIntent line.

## P3
No chooser; no-app dialog appeared. My Files log lines (myfiles-log.txt, last 60 matching lines):
`12-22 16:07:49.447 ... I MyFiles : [3393/FileExecute         ] getOpenFileIntent fileType: 0  mimeType:`
`12-22 16:07:49.462 ... I MyFiles : [3394/PackageCheckUtils   ] isPackageInstalled, versionCode: 85421220, minVersionCode: 0`
`12-22 16:07:49.462 ... E MyFiles : [3395/FileExecute         ] There is no activity for this intent. type  scheme:content`
One tap only. Dialog answered with 취소 (tap 300,1950, exit 0); p4-a.png after.

## P4
Not run.

## Cleanup
rm exit 0; reverse --list empty; net-status wifi_enabled=off associated=no validated=no; end helper status ok, released, needsReset false, baseline equal.
