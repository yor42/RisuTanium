# Reset end

serial: 2ac80128013f7ece
request: db1212r2-n9

## Packages
- com.sec.android.inputmethod.beta: standing
- com.samsung.android.app.panel.naver.v: standing
- com.sec.android.app.voicenote: standing
- com.samsung.android.email.provider: standing
- com.google.android.verifier: standing
- io.github.yor42.tbprobe: standing
- com.samsung.android.widgetapp.daumedge.sports: standing
- com.samsung.android.app.watchmanager: standing
- com.samsung.android.app.panel.naver.tv: standing
- com.samsung.android.widgetapp.daumedge.news: standing
- com.samsung.android.timezone.autoupdate_O: standing
- io.github.yor42.risutanium: standing
- com.google.android.contactkeys: standing
- com.samsung.android.widgetapp.daumedge.kakao: standing
- com.sec.android.app.sbrowser: standing
- com.samsung.android.oneconnect: standing
- com.sec.android.app.popupcalculator: standing
- org.mozilla.firefox: standing
- com.sec.android.autodoodle.service: standing
- com.sec.android.app.shealth: standing
- com.sec.penup: standing
- com.samsung.android.app.notes.addons: standing
- com.sec.android.easyMover: standing
- com.google.android.safetycore: standing
- com.google.vr.vrcore: standing
- com.samsung.accessory.fridaymgr: standing
- io.github.yor42.tbdriver: standing

## Guard calls
- shell pm clear io.github.yor42.risutanium (exit 0)
- shell pm list packages -3 (exit 0)
- shell pm list packages -3 (exit 0)

## Outcome
No start baseline in the run folder for this request and phone; io.github.yor42.risutanium was cleared and every package in the end census is standing, stranded or a kept helper: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\end2\census-end.txt
