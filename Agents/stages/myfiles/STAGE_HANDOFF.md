# STAGE_HANDOFF: #2573 (tap a plain .rtb in Samsung My Files)

Tier 1 (one manifest filter plus a test); in-session plan, fresh independent Gate 2 (two rounds). Records: MC-15130, MC-15131 in `Agents/mc/myfiles.md`.

## What changed

- `AndroidManifest.xml`: one new VIEW intent-filter (scheme `content`, host `*`, MIME type `*/*`, path pattern `.*\\.rtb`) in the hand-written section, before the generated block. Nothing else in the manifest moved.
- `src/ts/android/fileAssociations.test.ts`: a regression test for that filter (red on the origin/main manifest: no filter carries the `.rtb` pattern; green after), and the generated-block test now skips filters that carry a host so it still counts only the generated patterns.

## Diagnostic and device evidence (Note 9 phone 1, Android 10, debug builds, synthetic 152 KB .rtb)

- The capture is a diagnostic experiment, not a regression reproducer. `runP3`: with two catch-all probe filters My Files opened the app and sent `act=VIEW`, `dat=content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/<name>.rtb`, `typ=` empty (set, empty string), `flg=0x1`.
- `runP4`, `runP5`: a typeless filter, scoped to the provider host and then to any host, did not match (no-app dialog). `runP6`: dumpsys showed the installed filter exactly as written, so the type was the cause.
- `runP7` (the shipped filter): one tap opened RisuTanium directly, no chooser, no no-app dialog; intent as above.
- Builds: scratch tree `%TEMP%\risu-b715\myfiles\src` at origin/main `26b1065e2` plus the manifest edit only; final APK sha256 `35993AE291373B1148A52B246AFE4248D5D2E416F4F532EAF42DA5755410D8C3`.
- MC-3874 uninstall on phone 1 (signer mismatch) emptied the app first, synthetic data only. Fold 7 and Tab S9 untouched. Wi-Fi off at start and end; every phone and build lease released.

## Owed device rows (not run)

- From a tap on a profile that holds data, the restore starts through the native route (the run showed only the first-run welcome screen and "No saved data was found" on an empty app, so the restore handoff after the tap was not seen). Share was not re-run; its filters are untouched.
- Other file managers (Files by Google and others) were not tried.
