# Reset end

serial: 29f3cde9193f7ece
request: db1212-n9

## Packages
- com.sec.android.app.voicenote: standing
- com.google.android.verifier: standing
- com.samsung.accessory.zenithmgr: standing
- com.microsoft.skydrive: standing
- com.samsung.android.app.watchmanager: standing
- com.google.android.apps.docs: standing
- com.microsoft.office.word: standing
- io.github.yor42.risutanium: standing
- com.microsoft.office.powerpoint: standing
- com.google.android.contactkeys: standing
- com.google.android.videos: standing
- com.google.android.apps.photos: standing
- com.sec.android.app.sbrowser: standing
- com.samsung.android.oneconnect: standing
- com.sec.android.app.popupcalculator: standing
- com.samsung.android.voc: standing
- com.sec.android.app.shealth: standing
- com.sec.penup: standing
- com.samsung.android.spay: standing
- com.google.android.safetycore: standing
- com.samsung.android.waterplugin: standing
- io.github.yor42.tbdriver: standing
- com.google.android.inputmethod.latin: standing

## Guard calls
- shell pm clear io.github.yor42.risutanium (exit 0)
- shell pm list packages -3 (exit 0)
- shell pm list packages -3 (exit 0)

## Outcome
No start baseline in the run folder for this request and phone; io.github.yor42.risutanium was cleared and every package in the end census is standing, stranded or a kept helper: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\end\census-end.txt
