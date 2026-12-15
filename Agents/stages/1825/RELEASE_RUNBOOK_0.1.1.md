# Release runbook, RisuTanium 0.1.1 (first public release), prepared 2026-12-15

Refs #1825 #515. Prepared by the `relprep` session (docs only; nothing dispatched, built, installed, published or tagged; no secret value read). Evidence and the pre-flight results are in [Findings-2026-12-15-0.1.1-preflight.md](../../Findings-2026-12-15-0.1.1-preflight.md); this file is the ordered procedure. Decisions it executes: MQ5 and the key swap (MC-12190, MC-12191 in `Agents/mc/relprep.md`), the #2064 and #2065 comments of 2026-12-14 and 2026-12-15, and the #1825 comment of 2026-12-15.

**Who does what.** M = the maintainer (signing, dispatch, publish, the Fold 7, issue boxes). A = an agent session (post-draft verification only; it never holds the key, never dispatches, never publishes). Anything marked "ASK" needs an AskUserQuestion round before an agent acts.

**The gate for 0.1.1 (maintainer ruling 2026-12-15, #2065 and #2064):** the signed draft inspected (SIGNING.md item 6 `dumpsys` on a Note 9 and an API 35 emulator, `latest.json` and `latest-android.json` size and version against the files), a clean install plus an `.rtb` restore, and the #515 checklist. The real in-app update end to end (#2065) and the install-over of a later build (#2064) run on the 0.1.2 cut, not now.

## 0. Cut condition and the commit this runbook covers

- Pre-flight was run on `origin/main` `19c00285a31bdd7e2821a72b90dfc5bd4c2b7595` (merge of #2101, 2026-12-15 16:04 +09:00). CI on `main` at that commit: success.
- The cut waits until #2103 (AssetGod rerun), #2098 and #2096 (storesave) and the stage 4 device rows have merged. Each merge moves `main`. The workflow builds the commit `main` has at dispatch time (`GITHUB_SHA`; the tag is created at that commit), so the pre-flight below must be re-confirmed on that commit.
- **Delta rule (M or lane A, step 1):** `git diff --stat 19c00285a..origin/main -- package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage/database.svelte.ts version.json` lists every file the release machinery reads. If it is empty, the pre-flight stands for the new head except that CI on the new head must be green. If it is not empty, re-run section 1 of the findings on the new head (`node util/checkVersionAgreement.mjs`, the offline `preflight()` call, CI status) before dispatching.
- Do not dispatch while a PR that touches the workflow, `src-tauri`, `util/android*.mjs` or `package.json` is open and expected to merge.

## 1. Before the dispatch (M)

1. **Resolve the proposals in findings section 4.** The release-body sentence "No release of this fork has been announced yet." (`release-desktop.yml:199`) is false once the release is published and is copied into `latest.json` notes. Decide: edit it in a PR before the cut (recommended, small Tier 1 edit; that PR moves `main`), or accept it for 0.1.1 and fix it for 0.1.2. Same for the stale MQ5 header comment (`release-desktop.yml:50`) and SIGNING.md item 6.
2. **Back up first.** On the Fold 7, make a full `.rtb` backup of the real data now (checklist F1 below), copy the file off the phone to the PC, and keep it until the reinstall and restore are done. The install of 0.1.1 needs the old app uninstalled (different signing key), and uninstalling deletes the app's own data.
3. **Key fingerprint.** Compute the new keystore's SHA-256 certificate fingerprint on your PC (SIGNING.md step 5: `keytool -list -v -keystore "$env:USERPROFILE\.risu-signing\risutanium.jks"`; it prompts for the password) and keep it. The sign job prints `Signer #1 certificate SHA-256 digest: <hex>` and fails red unless that equals the environment variable `ANDROID_RELEASE_CERT_SHA256`. The two environments, the four Android secrets, the variable and the two desktop-updater secrets exist (names checked 2026-12-15; values never read). Do not compare against GitHub's variable page (SIGNING.md item 5): compare the sign job's line with your own `keytool` output.
4. **Keystore backup exists off this PC** (SIGNING.md step 8). Losing the key means no APK can ever update an installed copy in place.
5. **No stale release.** `gh api repos/yor42/RisuTanium/releases --jq length` must print 0 and `gh api repos/yor42/RisuTanium/git/matching-refs/tags/v0.1 --jq length` must print 0 (both printed 0 on 2026-12-15). A draft of `v0.1.1` from another commit makes `release-check` refuse the run and print what to delete.
6. **Version is permanent.** `tauri.conf.json` says `0.1.1` (versionCode 1001). Once published, 0.1.1 cannot be reused. A defect found after publishing is fixed in 0.1.2.
7. **Time.** The last full dispatch (2026-12-05, run 47584344097) took 21 minutes in its successful attempt 4 (first job 01:01:40Z, last job 01:22:46Z; Android build 18 minutes, slowest desktop build 11). Attempts 1 to 3 did not get that far: attempt 1 failed at the Android guard (Android jobs skipped) and attempts 2 and 3 failed at sign, so a signer or secret mismatch is the failure to expect on a first run; the key variable was updated 15 seconds before attempt 4 started. Plan for an hour and watch it; both release environments have a branch rule only (no required reviewer), so nothing waits for approval.

## 2. The dispatch (M)

Notes text: paste the "Dispatch notes" block of [section 9](#9-release-notes-draft) into a file; it contains no double quote, so PowerShell passes it intact. The `releaseNotes` input becomes the top of the release body and, through `tauri-action`, `latest.json` notes and `latest-android.json` notes (limit 262144 bytes). Editing the draft's body afterwards does not change `latest.json`.

```powershell
Set-Content -Encoding utf8NoBOM "$env:TEMP\notes-0.1.1.md" -Value @'
<paste the Dispatch notes block here>
'@
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -f includeAndroid=true -f releaseNotes="$(Get-Content -Raw "$env:TEMP\notes-0.1.1.md")"
```

The form is the one the workflow header documents (`release-desktop.yml:18`) plus `-f includeAndroid=true`; the web form takes one line only, so use the command for multi-line notes. Inputs, exactly: ref `main`, `includeAndroid` = `true` (MQ5: all channels; the Docker image comes from the tag the publish step creates), `releaseNotes` = the block. Then:

```powershell
gh run list --repo yor42/RisuTanium --workflow release-desktop.yml --limit 1
gh run watch <run id> --repo yor42/RisuTanium --exit-status
```

## 3. Reading the run (M, with an agent allowed to re-read the logs)

A green step without its success line is a failure (workflow header, publish checklist item 1). Find each line in `gh run view <id> --repo yor42/RisuTanium --log`:

| Job | Expected line (fixed text from the scripts; values filled in) |
|---|---|
| Check the release | `release-check: v0.1.1: no conflicting release (Android on).` |
| Android / guard | `guard: main branch, no repository-level copies, environment android-release restricted to main.` |
| Android / inspect | `inspect unsigned: identity rules passed for version 0.1.1 (code 1001), libraries ...` followed by `sha256=<64 hex>` (all four ABIs: arm64-v8a, armeabi-v7a, x86, x86_64) |
| Android / sign | `Signer #1 certificate SHA-256 digest: <your fingerprint>` (compare with step 1.3) |
| Android / inspect-signed | `inspect signed: identity rules passed for version 0.1.1 (code 1001), libraries ...` with a `sha256=` value; **write this hash down: it is the reference for the APK you download** |
| Attach the Android files | `publish: attached RisuTanium_0.1.1_android-universal.apk (asset id N, SIZE bytes) and latest-android.json (asset id M) to draft release id D of v0.1.1.` |
| Attach locks (Android on) | `attach-locks: attached 7 Cargo.lock files (asset ids ...) to draft release id D of v0.1.1.` |

All 6 desktop builds, `Android release APK` (guard, build, inspect, sign, inspect-signed), `Attach the Android files` and `Attach the resolved Cargo.lock files (Android on)` must be green; `Attach the resolved Cargo.lock files to the draft` (the Android-off job) is skipped by design. **A red run, or an Android job that failed, is never published** (see section 8).

## 4. Inspecting the draft (M, about 10 minutes)

```powershell
gh api repos/yor42/RisuTanium/releases --jq '.[] | {id, tag_name, draft, target_commitish, n: (.assets|length)}'
gh api repos/yor42/RisuTanium/releases/<release id> --jq '.assets[] | "\(.id)  \(.size)  \(.name)"'
```

Expect: one release, `draft: true`, `tag_name` `v0.1.1`, `target_commitish` the dispatch commit; exactly one `.apk` (`RisuTanium_0.1.1_android-universal.apk`), one `latest-android.json`, one `latest.json`, seven `Cargo.lock-*` files (six targets plus `Cargo.lock-android-all`), and for each of the six desktop targets its installer or bundle with a `.sig` for each updater artifact (NSIS `.exe`, `.dmg`/`.app.tar.gz`, AppImage, deb, rpm: exact names are produced by `tauri-action`; the 2026-12-05 draft's names are no longer available to compare, so judge by "every target has its installers and their `.sig`"). `latest.json` must carry a `url` and `signature` for each of the six platforms. If any of that is missing, do not publish (section 8).

Download the APK and the two JSON files from the draft (a draft has no tag yet, so the tag-based `gh release download` may not find it; the asset-id API form below is the one I would use; the `>` redirect of binary output needs pwsh 7.4 or later, and the hash and size checks below catch a corrupt copy):

```powershell
$d = "$env:TEMP\relprep-0.1.1\draft"; New-Item -ItemType Directory -Force $d | Out-Null
gh api -H "Accept: application/octet-stream" repos/yor42/RisuTanium/releases/assets/<apk asset id> > "$d\RisuTanium_0.1.1_android-universal.apk"
gh api -H "Accept: application/octet-stream" repos/yor42/RisuTanium/releases/assets/<latest-android.json asset id> > "$d\latest-android.json"
gh api -H "Accept: application/octet-stream" repos/yor42/RisuTanium/releases/assets/<latest.json asset id> > "$d\latest.json"
(Get-FileHash -Algorithm SHA256 "$d\RisuTanium_0.1.1_android-universal.apk").Hash.ToLower()   # must equal inspect-signed's sha256=
(Get-Item "$d\RisuTanium_0.1.1_android-universal.apk").Length                                  # must equal the size in the publish line and in latest-android.json
Get-Content "$d\latest-android.json"
```

`latest-android.json` must read: `version` `0.1.1`, `versionCode` `1001`, `notes` equal to the dispatch notes, `url` `https://github.com/yor42/RisuTanium/releases/download/v0.1.1/RisuTanium_0.1.1_android-universal.apk`, `size` equal to the byte count above. (The `publish` job already refuses a hash that differs from the signing job's; this is the independent read the checklist asks for.) For `latest.json`: `version` `0.1.1`, six platform entries, `notes` equal to the body's top. Tell the agent session only the file path and the verified hash; the agent never touches the key.

## 5. Post-draft verification by agents (A; ASK the maintainer to start it)

Starting it is a maintainer choice (rule 4 of CLAUDE.md). One ticket session ("`rel011verify`", Sonnet orchestrator, native runners) runs the briefs below in this order, with these shared rules: leases through the `workflow-control` verbs, every adb call through `adbg`, synthetic data only, Wi-Fi off read back at start and end, one `device-runner` or `device-tester` subagent per run, never the Fold 7 or the Tab S9, and the draft's APK pinned by the hash the maintainer verified. The session writes its own device rows and findings (`Agents/Findings-<date>-0.1.1-draft-verify.md`) in its PR (MC-2713) and reports each result on #1825.

### V1 SIGNING.md item 6 on Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N) and phone 2 only if phone 1 is leased

1. `lease-acquire --pool note9`, take the grant, run `workflow-device-reset.mjs start` (it will list the installed packages; the installed RisuTanium may carry the old MVP signature).
2. Record the APK's sha256 and `apksigner verify --print-certs` output if the host has `apksigner` (host SDK build-tools 36.0.0 or later); the signer digest must equal the maintainer's fingerprint from step 1.3 and the `Signer #1` line of the sign job.
3. `install -r` of the draft APK. **Expected on a phone that holds an MVP-signed build:** `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (the key was swapped, MC-12191). That is not a finding. Under MC-3874 the lease holder then runs `uninstall io.github.yor42.risutanium` (Note 9, synthetic data only), logs the mismatch output, and installs the draft APK.
4. `dumpsys package io.github.yor42.risutanium` through the guard: the line beginning `versionCode=` shows `1001`; a line beginning `flags=[` exists; the word `DEBUGGABLE` appears nowhere; record `versionName=0.1.1`. Missing line = FAIL (SIGNING.md item 6).
5. Cold start through `shell am start -n io.github.yor42.risutanium/.MainActivity`, wait for the home screen over CDP, screenshot, read `logcat` filtered to the package for crashes. Version string on screen: `0.1.1-up2026.10.295`.
6. End: `net-status`, `reverse --remove` own ports, end census, `lease-release --clean`. live-checks.md asks for the stock APK to be reinstalled and its `base.apk` hash read back at the end; the workflow reset helper does not do that (it only clears the app and compares censuses). Either reinstall the stock build and read its hash back, or record the phone's final state (draft 0.1.1 APK installed, hash) as an explicit exception in the findings.

### V2 SIGNING.md item 6 on the API 35 emulator

The local emulator named in SIGNING.md item 6 ("the local API 35 emulator, it runs an aarch64 APK under translation"). `emulator-5580` is refused by the Note 9 guard profile (exit 97, device README), so this run needs a guard scope file that names the emulator; the session asks the maintainer for that scope before the run (ASK). Same dumpsys checks as V1 step 4, plus a cold start and one screenshot. Do not install the draft on any other device.

### V3 Clean install plus `.rtb` restore on a Note 9 (the 0.1.1 data-path gate; #2064 and #349 rows cover the restore code, this proves it on the signed candidate)

Goal: the Fold 7 path. An MVP-era `.rtb` is restored into a clean 0.1.1 install. Run it on phone 2 (`2ac80128013f7ece`) after V1 releases phone 1, or on phone 1 right after V1 under a fresh lease.

1. **Make the MVP-era `.rtb`.** Install the MVP APK from the maintainer's build checkout (sha256 `0455ddaed65ca860a103eaa22a7dfd8fa3e5888612398af744dd63dbb2790285`, 77,829,130 bytes, `C:\Projects\Risu-Build\RisuTanium\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk`: copy it to a hash-verified file under `%TEMP%`; never copy it into a worktree). Import a synthetic library (`Agents/Tools/save-gen/synth-bin-gen.mjs`, a scale the phone handles; a 500-character library ran in the earlier rounds) through the CDP file chooser (MC-10710). Add data the MVP supports: chats, a module with assets, a persona, a few settings, one connection with a throwaway key value (never a real key). Then Settings, Backup & Files, Make a backup, format `.rtb`, Full backup, once without and once with "Encrypt with a password" (a synthetic password kept in the run's scratch). Record the census **through the app**: character, chat, module, asset counts; the byte size and sha256 of the largest asset; chosen setting values; one chat's last message hash; the throwaway connection's presence. Pull each `.rtb` by exact file name through the guard; record sha256.
2. **Clean install.** `uninstall io.github.yor42.risutanium` (MC-3874: Note 9 only, synthetic data only, log it), install the draft APK (hash-verified file), confirm V1 step 4's `dumpsys` values.
3. **Restore.** Push the `.rtb` by exact name, pick it through the CDP file chooser, restore (Settings, Backup & Files, Restore from a backup file). Known trap from #2050 (`Agents/Findings-2026-12-14-restore-after-pm-clear.md`): right after a clear or fresh install, a path-based pick can report size 0 and the app answers "not a backup"; that is a test-route artifact. Wait a couple of minutes and retry the same file once; record both attempts. Do not hand-edit app state.
4. **Compare.** The same census, item by item, against step 1. Pass: every value equal, the throwaway connection present, no read-error or "unreadable data" prompt, `logcat` free of migration errors. Repeat for the encrypted `.rtb` (wrong password refused once, right password restores). Fail: any missing or altered record, a "not a backup" alert that survives the retry, or a crash.
5. End as V1 step 6 (including the stock-APK rule and its recorded exception). The MVP APK stays where it was.

### V4 Desktop installer smoke on the PC sandbox profile (CDP only)

1. The maintainer downloads the Windows installer from the draft (`RisuTanium_0.1.1_x64-setup.exe`, asset id from step 4) into a fresh empty directory and tells the session the path; the session records its sha256 and, when the release API reports a `digest` for the asset, compares them. If a RisuTanium or RisuAI install is already present on the PC, or the sandbox profile (`%APPDATA%\io.github.yor42.risutanium`) holds anything beyond the synthetic fixtures, stop and ask (memory "Desktop sandbox profile"; `Agents/Findings-2026-12-11-desktop-smoke.md` I1 to I4 is the precedent).
2. Silent install (`/S`, spawned `shell:false`), launch with WebView2 CDP on loopback through Node `child_process.spawn`, the network block flags and proxy belt of `docs/workflow/live-checks.md` ("PC browser and desktop rows"), read the command line back before the first step. The in-app updater runs at boot against `releases/latest/download/latest.json`: with the draft unpublished it finds no release; the run must keep the block flags so no other host is contacted.
3. Rows: the app starts, title `RisuTanium`, version line `0.1.1-up2026.10.295`, home screen renders, no uncaught exception, a synthetic `.bin` restore and a synthetic `.rtb` export through CDP (file chooser intercept; the save dialog is the one allowed UIA exception, `WM_SETTEXT` and `BM_CLICK` by class and control id, only with the maintainer's "I'm away" for that run, otherwise mark NOT RUN), persistence across relaunch, uninstall (`uninstall.exe /S`) and the profile's top-level names unchanged.
4. Not covered, recorded as known limits: Linux packages at runtime, macOS, arm64 Windows and Linux, the signed-update path (0.1.2).

### V5 What agents do not do

No signing, no dispatch, no publish, no tag, no Fold 7, no download from the Release API unless the maintainer pastes the path, no read of GitHub secret values, no external probe. The Tab S9 is not part of this gate.

## 6. The Fold 7 (M, only the maintainer touches it; nothing here is for an agent)

Plain checklist, in order:

- **F1 Before uninstalling (do this at step 1.2, before the cut):** open the app, Settings, Backup & Files. Under Backup choose "Make a backup", format `.rtb (recommended)`, scope "Full backup". Turn on "Encrypt with a password" if you want the file protected (a forgotten password cannot be recovered). Start. If the app asks about connection keys it cannot carry, read the list: those are keys the phone can no longer read and they are written empty. Save the file somewhere that survives uninstalling (Downloads), copy it to the PC, and check that the file size is plausible next to your library.
- **F2 Install:** after the draft passes sections 4 and 5, publish (section 7 of this runbook), then on the phone: uninstall the old app (this removes its data, which is why F1 comes first), download `RisuTanium_0.1.1_android-universal.apk` from the published release, install it ("Install unknown apps" for the browser or file manager if Android asks).
- **F3 Restore:** open the new app, Settings, Backup & Files, "Restore from a backup file", pick the `.rtb`. Enter the password if you set one. Wait for the app to reload by itself.
- **F4 Check:** character count and a few characters you know, the newest chat of two or three of them, one chat with a video or image, a module, your persona, your settings, and every connection (an API key that was unreadable at backup time comes back empty and needs re-entering). If anything is missing, keep the `.rtb`, do not make a new backup over it, and tell the session; the old data is still in that file.
- **F5 Expect once:** the MVP build already contains the Android update check (`src/ts/update.ts` and `appUpdateRelease.ts` exist in the MVP commit `7374a3b9a`), and 0.1.1 has a higher version code, so after publishing, the old build you still have installed is likely to offer 0.1.1 at its next start. Do not tap "Download and install": the new build is signed with another key, so Android refuses the install (the rehearsal of the current update code showed a refusal with the installed app and data unchanged, `Agents/Findings-2026-12-14-2065-update-rehearsal.md` row A4; that run used the current code, not the MVP's). Do F2 to F4 instead. This is an inference about the MVP build, not something anyone ran.
- **F6 Later (0.1.2):** with 0.1.1 installed, publishing 0.1.2 is the real in-app update test (#2065), and installing 0.1.2 over 0.1.1 is the MC-350 check (#2064).

## 7. Publish and the steps after it (M)

Preconditions, all true: sections 3, 4 and V1 to V3 green (V4 green or its gaps accepted), the run green, no draft of another commit, `main` has not been rewound. Publishing makes `v0.1.1` permanent.

1. Edit the draft's body only to add text (the long form of section 9); editing does not change `latest.json`. Publish the draft in the GitHub releases page (a draft has no tag yet, so the tag-based `gh release` commands are not the way; the API form `gh api -X PATCH repos/yor42/RisuTanium/releases/<id> -F draft=false` also works but I have not run it). Publishing creates the tag `v0.1.1` at the dispatch commit and triggers `docker-publish.yml`.
2. **Docker:** `gh run list --repo yor42/RisuTanium --workflow docker-publish.yml --limit 1`; success expected within the 120-minute limit (multi-arch, arm64 under emulation). Tags written: `v0.1.1` and `latest` (the workflow's tag rules). A new GHCR package from a workflow can start private; check `https://github.com/yor42?tab=packages` and set visibility if the image is meant to be public. I could not verify package visibility from here.
3. **Release page:** `gh release view v0.1.1 --repo yor42/RisuTanium` shows the assets of section 4 and not a draft; `releases/latest` resolves to v0.1.1. `releases/latest/download/latest-android.json` follows the newest non-draft release: a later desktop-only release hides Android updates until an Android-on release is newest, so every release from now on dispatches with `includeAndroid=true` unless that is intended.
4. **#515:** tick the box "Make the first desktop release with updates signed by the fork's own Tauri updater key" after the publish. The #515 comment of 2026-11-21 says the Kubuntu Dolphin part of the Linux file-type item "is still to do; the box stays unticked", while the box is ticked in the body: untick it or record the decision to accept the WSL-only check.
5. **#1825:** post the result and the commit; the issue closes by hand after the maintainer's confirmation (closing an issue by hand is on the ask-always list; never a closing keyword in the release PRs).
6. **Records (lane A):** Live-State refresh, #2064 and #2065 stay open with `post-0.1.1` for the 0.1.2 cut, `release:0.1.1` label cleanup, wiki follow-ups of findings section 4.

## 8. If a step fails or the run is red

| Symptom | Meaning | What to do |
|---|---|---|
| `release-check` red: "already published" or "a draft of v0.1.1 from another commit exists" | Something already holds the tag. | Nothing was built. It prints the ids; delete the stale draft by hand (destructive: M decides), then dispatch again. |
| `release-check` red: the notes do not fit `latest-android.json` | Notes longer than 262144 bytes. | Shorten the notes, dispatch again. |
| Guard red: repository-level copy of a secret or variable | A secret or variable exists at repository level (names read empty on 2026-12-15). | Remove the repository-level copy by hand, then "Re-run all jobs" (a partial re-run does not repeat guard). |
| Sign job red: "exactly one signer, equal to variable ANDROID_RELEASE_CERT_SHA256" | The keystore secret and the variable disagree. | Do not edit the variable to match without comparing it with your own `keytool` fingerprint (step 1.3). Fix whichever is wrong, then "Re-run all jobs". Never install or share an APK from a red run. |
| Sign job red: "Signing failed ... keystore base64, alias and both passwords" | A secret value is wrong. | M fixes the secret; "Re-run all jobs". |
| One desktop build red | A build target failed. | "Re-run failed jobs" within 3 days (artifacts last 3 days; after that run everything again). `publish` and attach-locks only run after all six builds. |
| `publish` red: "already holds Android assets" or a failed upload | A partial upload. | The log prints `gh api -X DELETE .../assets/<id>` commands; run them (M), then re-run `publish`. Check the draft's asset list before any re-run. |
| `attach-locks` red | A Cargo.lock asset is already present or missing. | Same: delete the printed assets, re-run. |
| Draft assets fail section 4 | Missing platform, wrong version, hash mismatch. | Do not publish. Fix, delete the draft (M decides), and dispatch again; a new commit needs the old draft gone first. |
| V1 or V2 finds `DEBUGGABLE`, a wrong `versionCode`, or a signer that is not yours | The artifact is wrong. | Do not publish. Report the output on #1825. |
| V3 fails (data missing after restore) | Restore or format defect. | Do not publish; keep the evidence; open a ticket; this is a data-loss class finding. |
| A defect found after publishing | The tag and version are permanent. | Fix on `main`, cut 0.1.2 (the already planned release). If the APK is unsafe to install, mark the release as pre-release or delete it by hand (M decides), and say so on #1825. |

**Never publish a draft from a red run, or one whose Android job failed.** A run that is green but whose draft misses a success line of section 3 counts as red.

## 9. Release notes draft

Plain text, American English, no double quotes, no markup the update popup cannot show (it treats notes as untrusted text). Every item below is traced to merged PRs listed in the findings page, section 5. Nothing here is a promise about speed, battery or hardware.

**Dispatch notes** (paste as `releaseNotes`; it is the top of the release body and the update popup text):

```
RisuTanium 0.1.1 is the first release of this fork of RisuAI.

- Apps for Android and for Windows, macOS and Linux, and a Docker image for the Node server.
- Your RisuAI data comes with you: a .bin backup moves in both directions between RisuAI and RisuTanium.
- Saves are written in small pieces, and a damaged save offers a recovery screen.
- New backup format, .rtb, with an optional password. Only RisuTanium can restore it.
- Utility and Hybrid modes: task presets, project workspaces, MCP servers, and a Home screen for each mode.
- Module presets, persona module sets, plugin reordering and import from the module manager plugin.
- Custom slash commands, folders for characters, and theme packs.
- The desktop app can update itself from signed releases.
- Eight interface languages. Only the Korean text has had a native review.

Known limits: the Windows and macOS installers are not signed, so Windows SmartScreen and macOS Gatekeeper warn before the first start. Linux packages, macOS and arm64 builds were built but not run on real hardware. TalkBack support has gaps. Android needs a clean install: this build is signed with a new key, so a build from before 0.1.1 cannot be updated in place. Back up with Settings, Backup & Files, uninstall the old build, install this one and restore the backup.
```

**Release body (long form, added to the draft by hand before publishing; not copied into `latest.json`):** the workflow's own text follows the notes (installers unsigned, SmartScreen and Gatekeeper steps, back up before trying a build, the Migrating-from-upstream wiki page). Append the list in section 10.

## 10. Known limits and what ships (short)

**Ships:** Android universal APK (all four ABIs, minSdk 24, signed with the new release key, versionCode 1001); desktop installers and updater artifacts for macOS arm64 and x64, Linux x64 and arm64 (deb, rpm, AppImage), Windows x64 and arm64 (NSIS); signed `latest.json` and `latest-android.json`; seven `Cargo.lock` files; a multi-arch Docker image from the tag; `.bin` both ways with upstream; `.rtb`; Utility and Hybrid with the real-folder tools on desktop.

**Known limits (each has a source in the findings, section 6):**
- No in-app update end to end on a real release (#2065) and no install-over of a later build (#2064): both run on 0.1.2. An MVP-signed build cannot update to 0.1.1; 0.1.1 is a reinstall plus a restore (MC-12191).
- Windows and macOS installers are unsigned by design (MC-3231); the macOS app and the arm64 Windows and Linux builds were never run; Linux packages are unverified at runtime; the AppImage MIME registration shipped but its runtime row was not run.
- Native-speaker review exists for Korean only; the other seven locales (including the machine-drafted Japanese) are unreviewed by native speakers. A multilingual copy audit (#1995) is still open.
- TalkBack: focus after the import file picker (#372) and several residual rows (#349 POST-0.1.1 list) are open; some real-finger rows (fast-scroll history loading D3/D7) were never run.
- Android SAF folder workspaces (#1920), the `.rtb` sync folder (#410) and the native Lua host (#1651, #1717) are not in 0.1.1.
- #1709 DV-s5h UI-save half, #1795 D3 sha256 note and #1786 UI route were not observed; the 25 h multi-boot asset sweep ran as a substitute.
- Encrypted `risuai.xyz` full backups are refused by design (MC-477).
- `Cargo.lock`-resolved dependency versions per target are attached to the release rather than guaranteed identical between rebuilds.
