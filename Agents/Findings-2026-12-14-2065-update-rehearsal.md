# Findings 2026-12-14 (#2065 rehearsal): in-app update end to end with a throwaway key and a local server

Refs #2065 #2064. A REHEARSAL of the mechanism, not the real run. Both issues stay open: the real run needs the fork's real release key and the published candidate, after the maintainer's release dispatch. Source: origin/main `322351b3e` (merge of #2063), plus scratch-only build overrides (nothing committed). Everything below ran on this PC and on Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N) with synthetic data, a loopback server and throwaway keys under `%TEMP%\risu-b715\rehearsal-2065\`. The real keystore, `keystore.properties`, `src-tauri/key.txt` and GitHub secrets were never read or used. The rehearsal's own runtime requests (the updater, the Android check and download) went only to the loopback server. The desktop build downloaded its NSIS tooling from github.com (`desktop-build.log`), and the desktop app made its own default model-data fetch (see D6); the Android build's and cargo's downloads were not checked.

**Evidence retention.** Server logs, build logs, the profile listings and the Android runner report survive in scratch. The desktop dialog and error texts, the ProductVersion and PID readings and the signer certificate output were observed live by the orchestrator through CDP and shell and were not saved to files; they are stated as observations, not retained artifacts.

## Verdict

| Platform | Result |
|---|---|
| Desktop (Windows x64, NSIS) | **PASS** for the mechanism: offer, signed download, install over older, relaunch, data present; wrong-key, tampered and unversioned signatures all refused fail-closed with the old build left installed. |
| Android (debug build, loopback test origin) | **PASS** for the mechanism: offer, download with progress, size/signature/package checks, install over older through the system installer with data kept; tampered, wrong-signer and wrong-offered-version APKs refused; versionCode ordering respected. |
| Real key, real GitHub release, release (minified) build | **NOT RUN, by design.** See "What this does not prove". |

## Setup (how each side was redirected without a commit)

- **Desktop.** `tauri build --config <json>` with `plugins.updater.pubkey` = a throwaway minisign key, `endpoints` = `http://127.0.0.1:6330/latest.json`, `dangerousInsecureTransportProtocol: true`, `version` 0.1.1 (old) and 0.1.2 (new), `bundle.targets ["nsis"]`, `TAURI_SIGNING_PRIVATE_KEY` (+ password) = the throwaway private key in the environment of the build only. `requireSignedVersion` and the rest of the shipped config stayed. Same identifier and product name as shipped (RisuTanium was not installed on this PC when checked at the start; only the upstream RisuAI uninstall entry existed). Installed silently (`/S`), launched with WebView2 CDP on loopback, driven by CDP only (no OS input), uninstalled at the end. Artifacts: `RisuTanium_0.1.1_x64-setup.exe` and `RisuTanium_0.1.2_x64-setup.exe` (+ `.sig`); the 0.1.2 installer SHA-256 was `58FDBBD4A8BF2F8D04A316B7CA787AE1CB224EDBE8C576FFE5474BDDC5875533`. Manifest `latest.json` shape: `version`, `notes`, `pub_date`, `platforms.windows-x86_64[-nsis].{signature,url}`.
- **Android.** Debug builds only: the debug source set has `AppUpdateEndpoints` (loopback `http://127.0.0.1:<port>` only, Gradle property `risuUpdateTestOrigin`, passed as environment `ORG_GRADLE_PROJECT_risuUpdateTestOrigin`); the release source set has no such origin by design. Port 6290 was baked in (a first pair built with 6331 was superseded: that port is outside the leased range 6270..6309, and `adb reverse` must use an own port). Versions by `--config {"version":..}`: old 0.1.1 / versionCode 1001 (SHA-256 `AF756293EEECCC4A7AFE5E0D0C238E382A9F5035D0193989E7ABA38A2BB9BBB1`), new 0.1.2 / 1002 (`F38F824479FA6C8D3C6AFE04FFDF32F6BB9448E8C0482EA36E2DB0F56A8D248B`), both signed by the same stable debug key (cert SHA-256 `0484646b...a338`, from `apksigner verify` run by the orchestrator; the output was not saved, the figure is also in `run-d1\mc3874-note.md`), so install-over needs no uninstall. Network: `adb reverse tcp:6290 tcp:6290` to a Node server bound to 127.0.0.1 (Wi-Fi off, `net-status` `wifi_enabled=off associated=no` at start and end). Manifest `latest-android.json` v1: `{version, versionCode, notes, url, size}`, `url` = `http://127.0.0.1:6290/<name>.apk`.
- **Server.** A throwaway Node static server (no-store, request log). Scenario files: good, tampered (one byte flipped, original signature/size), wrong key, unversioned signature, wrong size, wrong signer, not-offered version, not newer.

## Desktop rows (CDP only; server log `logs/d-*-server.jsonl`)

| Row | Result | Evidence |
|---|---|---|
| D1 offer | PASS | Boot dialog "Update available", Installed 0.1.1, New version 0.1.2, notes from `latest.json`; one `GET /latest.json` from `tauri-plugin-updater/2.14.1`. |
| D2 signed download, install over older, relaunch | PASS | Install clicked: `GET` of the installer (64,006,898 B), passive NSIS install, app relaunched as 0.1.2 (`RisuTanium.exe` ProductVersion 0.1.2, new PID); the relaunched app asked `latest.json` once more and offered nothing. The CDP port survived the relaunch (environment inherited). |
| D3 WRONG-key manifest | PASS (refused) | Installer signed with a second throwaway key (with `--app-version`), manifest carries that signature: installer downloaded, then error "The update couldn't be installed: The signature was created with a different key than the one provided"; 0.1.1 stayed. |
| D4 TAMPERED artifact | PASS (refused) | One byte flipped in the installer, original signature: "The signature verification failed"; 0.1.1 stayed. |
| D5 `requireSignedVersion` | PASS (refused) | Valid good-key signature made without `--app-version`: error names `requireSignedVersion` ("does not specify the version it was signed for"); 0.1.1 stayed. |
| D6 data after install-over | PASS with a limit | Profile = `%APPDATA%\io.github.yor42.risutanium`, taken to be the declared synthetic desktop profile (not re-checked in this run). File listing (path, size, hash) before vs after: 1,731 before, 1,728 after. **5 `store2` files (`m-` and `u-` entries) were gone and `modeldata/litellm.json` and `openrouter.json` appeared**, the first listing taken after the update already showed these changes (the listing has no timestamps, and the first post-update boot was not captured separately). A second boot of 0.1.2 changed nothing. The home screen showed the synthetic conversations. Not attributed: there was no no-update control boot on the old build, so the removals may be the app's normal first-boot handling rather than the update. The two model-data files are the app's own default model-registry fetch (en.ts `dynamicModelRegistry`: openrouter.ai and raw.githubusercontent.com, at most once a day), not a request of this rehearsal; it ran because the desktop app had no network block on this boot. |

## Android rows (run `run-d2`, device-tester; screenshots and `adb-commands.log` in `%TEMP%\risu-b715\rehearsal-2065\run-d2`)

Start state: install of OLD over the phone's existing app failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (signer mismatch, installed build of unknown signer, same versionCode 1001). Under MC-3874 (Note 9 playground, synthetic data) the orchestrator ran `uninstall io.github.yor42.risutanium`, installed OLD (cert above) and ran the reset helper. The first runner dispatch stopped at the helper's refusal and ran no row; the second ran every row.

| Row | Result | Evidence |
|---|---|---|
| A1 offer | PASS | Dialog: Installed 0.1.1, New version 0.1.2, release notes, "Download size: 354.1 MB", metered notice, buttons "Not now" / "Download and install"; `GET /latest-android.json 200` at boot. |
| P1 install permission | PASS | The app asked for "Install unknown apps", "Open settings" opened the system page for RisuTanium, one toggle, Back once, the flow continued by itself. |
| A2 wrong size (manifest 4,096 B larger than the file) | PASS (refused) | Full file served (download progress was not captured for this row); "The downloaded file failed verification. It was deleted and nothing was installed."; versionCode stayed 1001. |
| A3 tampered APK (one byte flipped, correct size) | PASS (refused) | Progress read 170.0 MB then 350.6 MB; verification-failed text; deleted; 1001. |
| A4 wrong signer (APK re-signed with another throwaway key) | PASS (refused) | The "isn't signed with the same key as the installed app ... installed app and data are unchanged" text; 1001. |
| A5 offered version not the file's (manifest 0.1.3/1003, file is 1002) | PASS (refused) | Same verification-failed text as A3 (the app does not tell the two apart); 1001. |
| A6 good update | PASS | Progress to 354.1 MB of 354.1 MB, then Android's installer ("update this existing app? existing data is kept"), tapped Install: `dumpsys package` versionCode 1002 / 0.1.2, process replaced. |
| A7 data after install-over | PASS (narrow) | `localStorage` marker set before the update read back unchanged after it. The profile was otherwise empty (the helper had cleared the app first), so this proves only the marker, not a populated library. |
| A8 versionCode ordering | PASS | With 1002 installed, a manifest at 1001 and a manifest at 1002 each made no offer (the app still asked for the manifest every boot). |

Observation: the app's UI language was Korean from the second scenario on (device locale; the onboarding screen appeared after the first dismiss). It changes no result.

## What this does NOT prove about the real key and the real release

- **The real release signature chain.** Desktop used a throwaway minisign key against a rebuilt config; the real run still has to show that the published `latest.json` signature verifies against the pubkey in the shipped config (key ID `159040A7D677A273` in `appIdentity.test.ts`, MC-4950..4954) on a build made by `release-desktop.yml`.
- **The Android release path.** The release build has no test origin by design, so the `github.com/yor42/RisuTanium/releases/download/...` URL allowlist, the redirect rules to `*.githubusercontent.com`, the minified (R8) build and the release signing key were not exercised. The debug source set and the shared policy/verdict code were. The same-key rule was tested between two debug-key builds, not with the maintainer's release key.
- **TLS and the real host.** The desktop config forced plain HTTP (`dangerousInsecureTransportProtocol`); certificate handling is the earlier #1854 observation (untrusted certificate refused).
- **Populated data.** The Android data row kept one marker only; the desktop profile lost 5 `store2` files in the first new boot without an attributed cause (D6).
- **Other platforms.** macOS, Linux and arm64 desktop; Android versions other than the Note 9's; a metered or flaky network; a cancel in the middle of a download.

## Exact steps the maintainer repeats with the real candidate (after the release dispatch)

1. Install the previous signed build (the Z Fold 7's MVP is the maintainer's own device and stays theirs; on a Note 9 with synthetic data install the previous release APK instead; on the PC install the previous desktop installer). Set a recognizable marker (a synthetic chat; on Android the page marker used here is not needed).
2. Publish the candidate release (per the release-gate audit the draft stays unpublished until the install-over check passes; `SIGNING.md` says a version typed too high is permanent once installed). The updater reads `releases/latest/download/latest.json` and `latest-android.json`.
3. Desktop: start the previous build; expect "Update available", old and new version, notes; Install and restart; expect the new version after relaunch and the marker intact; record `latest.json` bytes and the installer SHA-256 against the draft.
4. Android: start the previous APK; expect the offer with the exact size of the published APK; accept the "Install unknown apps" permission if asked; Install; the system installer must say it updates the existing app and keeps data; check `dumpsys package` versionCode and the marker. Also record that a `latest-android.json` whose `url` is not under `github.com/yor42/RisuTanium/releases/download/` is refused if the maintainer wants that row (it needs a build with a custom manifest and is the one release-path rule this rehearsal could not reach).
5. Record each result in #2065 / #2064 with the candidate's hashes; the rows A2..A5 and D3..D5 above need no repeat unless the update code changes.

## Disclosures

- The first runner dispatch stopped at the reset helper (exit 3) with no row run, then the MC-3874 uninstall of the phone's old build was done by the orchestrator (phone data was synthetic; recorded in `run-d1\mc3874-note.md`). Phone 1 was used, not phone 2: the lease granted phone 1 once netscan released it, and the lease's port range bounded the test origin.
- The phone ends with the 0.1.2 debug rehearsal build (data cleared by the end helper). The PC ends with RisuTanium uninstalled; the synthetic desktop profile keeps the two model-data files and lacks the 5 `store2` files noted in D6.
- Scratch artifacts, keys and APKs stay under `%TEMP%\risu-b715\rehearsal-2065\`; none is in the repository.
