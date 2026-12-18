# #2111 E3 runbook: a synthetic 50k-asset `.rtb` restore on the Fold 7, timed by the MEASURE variant

For the maintainer. Agents never touch the Fold 7 (MC-2776). Synthetic file only; never the real backup. The real RisuTanium app and its data are never touched: E3 runs in a separate app, **RisuTanium Measure** (`io.github.yor42.risutanium.measure`, MC-12960), which writes its own timing log and device profile as files (MC-12961). No live adb reading is needed during the run.

## 0. What you get from lane A (agents, PC only)

| Item | Where | Notes |
|---|---|---|
| Synthetic `.rtb` | `C:\Users\yor42\AppData\Local\Temp\risu-b715\e3kit\fixture\assets-50000-45568-136704-s1337.rtb`, 4,567,097,742 B, sha256 `f96a2b79112a8e89a064bcafd69f73ff4b311c213c074a50d772bf9097b8aff0` | 50,000 assets of 44.5 to 133.5 KiB (mean 89 KiB, like your real backup), one synthetic character, no key or connection data. Byte-identical to the Note 9 50k fixture of `Agents/Findings-2026-12-16-restore-slow-450k.md`, so the numbers compare directly. Regenerate with section 6 if it was deleted. |
| Signed MEASURE variant APK | `<OutDir>\signed.apk` from section 5 | Signed with the TEST key (never the release key). Installs beside the real app. |

## 1. Copy the `.rtb` to the phone

USB cable, PC file transfer (Explorer, "Galaxy Z Fold7", `Internal storage\Download`), or:

```
adb push "C:\Users\yor42\AppData\Local\Temp\risu-b715\e3kit\fixture\assets-50000-45568-136704-s1337.rtb" /sdcard/Download/
```

Optional check: `adb shell sha256sum /sdcard/Download/assets-50000-45568-136704-s1337.rtb` equals the hash above. Note which folder you put it in: the folder you pick from is part of the result.

## 2. Install the variant (the real app stays as it is)

```
adb install "<OutDir>\signed.apk"
```

The launcher shows a second icon, **RisuTanium Measure**. If `adb install` reports `INSTALL_FAILED_UPDATE_INCOMPATIBLE` or names the package `io.github.yor42.risutanium` (no `.measure`), **stop**: that APK is not the variant, and installing it would put the real app at risk. Hand the message to lane A.

## 3. Pre-flight (about 2 minutes, recommended once)

1. Open RisuTanium Measure. It starts empty (its own data).
2. Check that the phone gives the log folder to `adb` (Android/data access differs between Android versions):

   ```
   adb shell ls /sdcard/Android/data/io.github.yor42.risutanium.measure/files/
   ```

   No error means it works (the `Documents\risu-e3` folder appears only after the first restore). If it says `Permission denied`, stop and tell lane A. Do not run E3, because the log could not be retrieved.

## 4. The E3 run (20 minutes, screen on)

1. Charger: note plugged in or not. Note the battery % and whether the phone feels warm.
2. In **RisuTanium Measure**: Settings, Backup & Files, load or restore a local backup. In the system picker, choose the `.rtb` from section 1. Confirm the dialogs. The restore replaces only this variant's empty data.
3. Keep the screen on and the app in front for 20 minutes. Do not touch other apps. Screenshots are optional now, because the log records everything with timestamps. If you want them, take one of the progress card at start, about 10 minutes and 20 minutes.
4. After 20 minutes you may let it finish (50k takes about 10 minutes on a Note 9, much longer if the Fold 7 is slow), or stop it by closing the app. Either is fine: the log is flushed every 5 seconds. A missing `end` row means the app was closed or killed before the last flush (or, rarely, that the log gave up after three failed writes in a row; lane A can tell from the rows).
5. If something else happens (a call, the screen turned off, you switched apps), just note the time. The log records screen/visibility changes itself.

## 5. Pull the files and hand them back

```
adb pull /sdcard/Android/data/io.github.yor42.risutanium.measure/files/Documents/risu-e3/ "%USERPROFILE%\Desktop\e3-fold7"
```

You get two files:

- `restore-timing.jsonl`: one JSON object per line. A `header` row; a `tick` row about every 30 s (cumulative page per-stage times: source read, CRC, sink, add-wait, yield, flight wait, batch call, bridge invoke; entries and bytes done); a `native` row about every 5 s (the app's native write stages, create, write, sync, rename and directory sync, per window of 1,000 files, with totals after each `tick`); a `series` row every 5,000 entries; `event` rows for screen/visibility and battery changes; and an `end` row with the outcome.
- `restore-profile.json`: app version and build, measure flag, the WebView user agent (Android version, model, WebView version), CPU core count, device memory, storage estimate, screen size, battery, start and finish times.

Neither file holds keys, settings, character data, asset names, file names or paths; the log records only the `.rtb` size, which is why lane A needs your hand-back line. Open them in a text editor first if you want to check.

**Hand to lane A:** the two files (or the folder), and one line with: the folder you picked the `.rtb` from (Download, internal root, SD card, cloud app), charger yes/no, start battery %, anything that interrupted the run.

## 6. Clean up

```
adb uninstall io.github.yor42.risutanium.measure
adb shell rm /sdcard/Download/assets-50000-45568-136704-s1337.rtb
```

Uninstalling the variant removes its data and the log folder (pull first). The real app is untouched. On the PC, delete `C:\Users\yor42\AppData\Local\Temp\risu-b715\e3kit\fixture\` when you no longer need it (about 4.3 GiB).

## 7. For lane A: building the variant APK (PC; no device; never the release key)

Per `Agents/Tools/device/README.md` "Measurement build" and the APK-worktree rules (`docs/workflow/live-checks.md`; never copy source into a scratch worktree; record `git status` and `git diff --ignore-cr-at-eol` before the build; never read `keystore.properties`, `key.txt` or any keystore):

```
pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir %TEMP%\risu-b715\e3kit\build -Kind release -Measure -MeasureFeature -MeasurePackage
pwsh -NoProfile -File Agents\Tools\device\sign-install.ps1 -OutDir %TEMP%\risu-b715\e3kit\sign -Kind release -SignOnly
```

- `build-apk.ps1` refuses `-MeasurePackage` without `-Measure -MeasureFeature`, refuses when a release signing source is present, prints `label=MEASUREMENT build ... feature=measure apk=...`, and its `result.json` carries `measure_package=true`.
- `sign-install.ps1 -SignOnly` signs with the persistent TEST key and installs nothing; the output is `<OutDir>\signed.apk`.
- Before handing it over, check `aapt dump badging signed.apk`: `package: name='io.github.yor42.risutanium.measure'` and `application-label:'RisuTanium Measure'`.
- cargo target dirs under `%TEMP%`; delete them afterwards.

Regenerating the fixture (PC, about 30 s; checks free disk first):

```
set RTB_GENERATE=1& set RTB_ASSETS=50000& set RTB_SEED=1337& set RTB_OUT=%TEMP%\risu-b715\e3kit\fixture
node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/rtbAssetsFixture.harness.ts
```

## 8. Reading the result (lane A)

Rows are keyed by `type` and `runId`, not by position (the `end` row may be followed by a final `native` row); skip any line that does not parse; a final `native` row may be `{ native: null, final: true }` (no native data for that run). From the last `tick` (or `end`) row: files/s = `done.entries` / elapsed. Per file: `page.sourceRead.ms / entries` (source cost; near 100 ms means H1/H2 in `PLAN.md`), `page.addWait.ms` and `page.flightWait.ms` (write back-pressure, H3, read together with the per-window create/rename times of the `native` rows), and the rest (H7). `dueAt` against `pt` and `skippedTicks` show timer lateness; `visibility` events mark screen-off or background spans. Compare with the Note 9 50k run in the F16 findings. Acceptance per `PLAN.md` section 2.4.
