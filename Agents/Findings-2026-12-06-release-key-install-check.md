# Release-key install check on a spare Note 9, 2026-12-06

Refs #590. SIGNING.md item 6, Note 9 half only. No code change. The API 35 emulator half of item 6 was **not requested and is still open**.

Session: ticket session `device-release-key` (orchestrator Sonnet), one `device-tester` dispatch (`drk-dev-1`, Sonnet) under lease `drk-1` on Note 9 phone 2 (serial `2ac80128013f7ece`, granted clean, ports 6310 to 6329, only `tcp:6310` declared and never reversed). Raw evidence: `%TEMP%\risu-b715\device-release-key\run\` (result.md, adb-commands.log, dumpsys-before.txt, dumpsys-after.txt, census-start.txt, census-end.txt, reset-start-evidence.md, reset-end-evidence.md, launch-1.png, c0 to c4.png, home-final.png).

APK under test: `%TEMP%\risu-b715\release-test\RisuTanium_0.1.0_android-universal.apk`, 311150021 bytes, not copied into the repository; no keystore read.

## OBSERVED

| Row | Observation | Source |
|---|---|---|
| Hash before install | Host SHA-256 `135e19c7c9465dda1afd3ba6db6dba1f5d0dbef510c70c9577e2610d455c7872`, equal to the expected value (checked by the orchestrator and by the tester) | result.md step 1 |
| 1 Signer | Host `apksigner verify --print-certs` (build-tools 37.0.0) on the pinned APK: certificate SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, equal to the expected digest. Installed `base.apk` SHA-256 read back through `apk-readback` is `135e19c7...7872`, `match=yes`. `dumpsys package` gives only a short signature hash on the phone (`78500bc5`), not a certificate SHA-256 | result.md step 5 |
| 2 dumpsys | `versionCode=1000 minSdk=24 targetSdk=36`; `versionName=0.1.0`; a `flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ALLOW_BACKUP ]` line exists; `DEBUGGABLE` count 0 (case-sensitive and case-insensitive) in `dumpsys-after.txt` | result.md step 6 |
| 3 Launch | `am start` exit 0. First screen: onboarding "Step 1 of 6", with the notice "No saved data was found, so RisuTanium created a new empty profile" over it (launch-1.png). After OK, one swipe to scroll and a tap on "Skip setup", the app showed Home: Roleplay/Hybrid/Utility tabs, "Good morning", "Your first story starts here" card (home-final.png; the orchestrator also viewed launch-1.png and home-final.png). No permission or system dialog appeared | result.md steps 7 and Row 3 continuation |
| 4 Update over the old build | The phone held a build with `base.apk` SHA-256 `1c2d9003...8724`, `versionCode=1000`, `versionName=0.1.0` and signature hash `e3e3907b`. `install -r` of the pinned APK failed: `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]`. `uninstall io.github.yor42.risutanium` printed `Success`, the second `install -r` printed `Success`. The signature hash changed from `e3e3907b` to `78500bc5` | result.md steps 3 and 4 |
| Lost | The previous build's app data on phone 2 (playground phone, synthetic data only; the tester did not inspect it and saw nothing it doubted was synthetic) | result.md step 4 |
| Radios, reverses | `net-status` `wifi_enabled=off associated=no validated=no` at start, before launch and at the end; `reverse --list` empty at start and end | result.md |
| Census | Start and end census (27 lines each) are identical; no helper removed, nothing stranded | census-start.txt, census-end.txt |
| Lease | `lease-status` after `workflow-device-reset.mjs end`: phone 2 not busy, no holder, `needsReset=false`, released clean. Phone 1 still shows `needsReset` (`released-unchecked`); not touched by this session | controller output |

## JUDGEMENT

- Rows 1 and 2 pass. Row 1 rests on two joined facts, the host `apksigner` digest of the pinned file and the equal installed `base.apk` hash. The phone itself reports no certificate SHA-256, so the signer is not read from the installed package directly.
- The old build on phone 2 was signed by a different key than the new release key (signature hash `e3e3907b`; the tester did not identify that key, so it is not shown to be the test key). A first-time install of this release key over a build signed with another key needs the uninstall, so a later build can only update this release in place. This check does not show an in-place update from a release-signed MVP, which item 6 describes; no release-signed MVP existed on the phone.
- Row 3 passes with a qualification: Home was reached on an empty profile by choosing "Skip setup"; the 6-step onboarding was not stepped through. The "Start setup" button on step 1 sat below the navigation bar until a scroll, which the tester hit; that is a layout observation on this Note 9 (screenshots are 1080x2220), not investigated here.
- Row 2's `ALLOW_BACKUP` and `ALLOW_CLEAR_USER_DATA` flags are as shown and not judged here.
- Item 6 for a phone with real data also requires the emulator leg; it is open.

## Not done

- API 35 emulator leg of item 6 (not requested).
- Install over a release-signed MVP with data intact (none available on the phone).
- No tag, release, workflow, environment, secret or variable was touched.
