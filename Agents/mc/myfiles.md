### MC-15130 — Tapping a plain .rtb in a file manager opens the app

Kind: product ruling

Maintainer ruling 2026-12-22 on #2573: tap-to-open of a plain `.rtb` from a file manager works, Share stays supported, and the VIEW filter is widened only as far as the captured intent needs, with the existing manifest edits preserved. A session captures the intent Samsung My Files sends on the Note 9 (leased, synthetic data) before the fix.

### MC-15131 — The .rtb VIEW filter matches by name for any content host and any MIME type

Kind: product ruling

Captured 2026-12-22 on Note 9 phone 1 (Android 10), a diagnostic experiment and not a regression reproducer: a tap on a plain `.rtb` in My Files > Download sends `act=android.intent.action.VIEW`, `dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/<name>.rtb`, an empty-string MIME type (`typ=` printed empty, so the type is set and empty), `flg=0x1`. The existing VIEW filters name exact types, so none matched. Two typeless filters built for the tap did not match on the device (a filter without a type rejects a set, empty type), one scoped to the exact provider host and one to any host; the installed filter read back through dumpsys was as written. The host is left as `*` because the host-scoped filter was never tried with a type, so the host is not proven to match. The fix is one VIEW filter: scheme `content`, host `*`, MIME type `*/*`, path pattern `.*\.rtb` (as written in the manifest: `.*\\.rtb`). The `.rtb` name is the limit, which also covers other file managers that send the same intent. The app is not offered for any other file.
