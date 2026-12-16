# Release plan, RisuTanium 0.1.2 (second release; the in-app update and install-over run), prepared 2026-12-16

Refs #2065 #2064 (no closing keyword). Prepared by the `rel012plan` session (read-only planning; docs only; nothing dispatched, built, installed, published or tagged; no secret value read; no request to a RisuAI or Realm host). Style and procedure follow [RELEASE_RUNBOOK_0.1.1.md](../1825/RELEASE_RUNBOOK_0.1.1.md), which worked. Evidence base: `origin/main` `6056f3af9` (merge of #2110, 2026-12-16 11:35 +09:00); the published release `v0.1.1` (target `c6bcbea85a05e711b8dfa6da964e68b6eec2be62`, published 2026-12-16T12:19:48Z). Labels: CHECKED (a command or file read this session), SOURCE (a findings file, not re-run), INFERRED (reasoning, not run).

**Who does what.** M = the maintainer (signing, dispatch, publish, the Fold 7, issue boxes, any ruling marked ASK). A = an agent session (verification only; never holds the key, never dispatches, never publishes). Anything marked "ASK" needs an AskUserQuestion round first.

## 0. The headline, and what this plan decides nothing about

1. **What 0.1.2 is for.** #2065 (the in-app update has never run end to end against a real release) and #2064 (MC-350: a later signed build installs over the 0.1.1 build with data in place) can only be exercised by a SECOND release installed over 0.1.1, because the MVP build (old key) can never be updated in place to 0.1.1 (SOURCE: runbook 0.1.1 section 0 and F5, `Agents/stages/1825/RELEASE_RUNBOOK_0.1.1.md`; MC-12191). Both issues are open and labelled `post-0.1.1` (CHECKED, `gh issue list --state open`). The maintainer ruled on 2026-12-15 that #2065 runs on the 0.1.2 cut with a real in-app update (task statement).
2. **`main` has no application change since 0.1.1.** `git log --oneline c6bcbea85..origin/main` lists 5 commits (4 merge or docs commits and one test tool), and `git diff --stat c6bcbea85..origin/main` lists 5 files: two findings pages, `Agents/Tools/save-gen/rtbAssetsFixture.harness.ts`, `Agents/mc/restoreslow.md` and `Agents/stages/1825-verify/STAGE_HANDOFF.md` (CHECKED, both commands). The same diff limited to `package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage version.json` is empty (CHECKED). **Consequence (INFERRED from the diff): a 0.1.2 cut from today's `main` would carry the same application code as 0.1.1 plus a version bump.** That is enough for #2065 (the updater only needs a higher version and versionCode) and for the install-over half of #2064, but the migration half of #2064 (section 3) would be vacuous: nothing changed that a migration could act on. Whether 0.1.2 should wait for real content is the maintainer's choice (section 4, Q1).
3. **What this plan does not decide:** the content of 0.1.2, the dispatch date, the Wi-Fi window for the phone, the desktop network rule. Those are the questions in section 6.

## 1. What a 0.1.2 release needs mechanically

### 1.1 The version and versionCode

0.1.2 gives versionCode `0*1000000 + 1*1000 + 2 = 1002` (`util/androidRelease.mjs:82`, `code = major*1000000 + minor*1000 + patch`, bounds 1 to 2100000000 from `src-tauri/gen/android/app/src/test/resources/app-update-v1/contract.properties`; CHECKED). 0.1.1 is 1001 (SOURCE: `latest-android.json` of the published release, read this session). The release version is the `version` key of `src-tauri/tauri.conf.json:44`; Tauri uses it over `Cargo.toml`, and the Android versionCode and versionName come from it through the generated, git-ignored `tauri.properties` (`src-tauri/gen/android/app/build.gradle.kts:45-46` reads `tauri.android.versionCode`; `app/.gitignore:7` ignores `tauri.properties`; CHECKED). There is no bump script (`grep` over `util/*.mjs` and `package.json` finds none; only a locating comment `//<APP_VERSION_POINT>` at `src/ts/storage/database.svelte.ts:58-59`; CHECKED).

The six files that carry the version are exactly the six voters of `util/checkVersionAgreement.mjs` (`LABELS`, line 22):

| File | Line today | Edit for 0.1.2 |
|---|---|---|
| `package.json` | `:4` `"version": "0.1.1"` | `0.1.2` |
| `src-tauri/tauri.conf.json` | `:44` `"version": "0.1.1"` | `0.1.2` |
| `src-tauri/Cargo.toml` | `:3` `version = "0.1.1"` (first `version =` inside `[package]`) | `0.1.2` |
| `src-tauri/Cargo.lock` | `:3701-3702` the one `[[package]] name = "risuai"` block, `version = "0.1.1"` | `0.1.2` (hand edit, or `cargo` rewrites it; the release build does not pass `--locked` and rust-check's `--locked` run on the PR catches a mismatch, `release-desktop.yml:27-29`) |
| `src/ts/storage/database.svelte.ts` | `:59` `export let appVer = "0.1.1"` | `"0.1.2"`; `appSubVer` stays `'up2026.10.295'` (`:60`) |
| `version.json` | `:2` `"0.1.1-up2026.10.295"` | `0.1.2-up2026.10.295` (base is voted, suffix must equal `appSubVer`, `checkVersionAgreement.mjs:143`) |

Precedent: the 0.1.1 bump commit `c582ce865` touched these six files among other changes (workflows, the agreement check, the first tracked `Cargo.lock`, tests, docs; CHECKED, `git show --stat`), so it is not a template for the size of the 0.1.2 bump. The check is `node util/checkVersionAgreement.mjs` (exit 0 prints `version agreement: 0.1.2, versionCode 1002, upstream base up2026.10.295`; any disagreement prints one `::error::version:` line per file and exits 1; `checkVersionAgreement.mjs:173-175`). It runs in CI at `.github/workflows/ci.yml:127` (CHECKED), so the bump PR cannot merge with a disagreement. The suffix stays only while `upstream/main` still carries `appVer = "2026.10.295"`; MC-10717 says to re-check upstream (the triage-and-`-s ours` rule in AGENTS.md applies if upstream moved; not re-checked here, the plan's section 5 lists it as step A1).

Tests and docs that mention `0.1.1` and need no edit (CHECKED, read): `src/ts/drive/tests/rtb/manifest.test.ts:46` and `src/ts/process/memory/chroMemory/tests/vectorPersist.test.ts:195` loop over fixed writer-version lists (`['0.1.0','0.1.1']`; the 0.1.1 bump added them as guards that a head or manifest is readable whichever version wrote it, so they should gain `0.1.2` for the same guard purpose, optional); `util/androidRelease.test.ts:391,424` use `0.1.1` as a fixture "other version"; `.github/ISSUE_TEMPLATE/bug_report.yml:37` and `docs/wiki/Changes-from-upstream.md:29` are example text. None blocks the bump (INFERRED: not run; `pnpm check` and the targeted tests run in the bump PR).

**The version is permanent once published** (`release-desktop.yml` header; SIGNING.md "CI release builds" item 2: "A version typed too high is permanent once installed"). 0.1.2 is the lowest sensible next version; a different number changes the versionCode arithmetic only inside the contract bounds.

### 1.2 Workflow and secret changes: none needed (CHECKED, with one INFERRED edge)

- `.github/workflows/release-desktop.yml` has no version literal; the tag is `v__VERSION__` from `tauri.conf.json` (`:191-194`). The two environments and their secrets and variable (`android-release`: four Android secrets and `ANDROID_RELEASE_CERT_SHA256`; `desktop-release`: `TAURI_SIGNING_PRIVATE_KEY` and its password) were verified by name on 2026-12-14 and 2026-12-15 (SOURCE: release-gate audit section 1 item 3; runbook 0.1.1 section 1.3) and the 0.1.1 run used them successfully (run `49528647752`, attempt 4, conclusion success; CHECKED). Nothing in the diff since 0.1.1 touches the workflows (section 0). **INFERRED edge:** secrets can be rotated or deleted without a repository diff; the first thing the dispatch does is the `guard` and `sign` jobs, which fail with fixed lines naming the cause (runbook 0.1.1 section 8), so a silent rotation costs one red run, not a bad release. A cheap pre-check is `gh api repos/yor42/RisuTanium/environments/android-release/secrets --jq '.secrets[].name'` and the same for `desktop-release` (names only).
- **The signer must be the same key as 0.1.1.** The sign job compares the APK's signer with `ANDROID_RELEASE_CERT_SHA256` and fails red unless equal (runbook 0.1.1 section 1.3). For #2064 and #2065 this is the whole point: Android installs 0.1.2 over 0.1.1 only if both carry the same signing certificate (rehearsal row A4, wrong signer refused, SOURCE `Agents/Findings-2026-12-14-2065-update-rehearsal.md`). The 0.1.1 signer was `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0` (SOURCE: `Agents/Findings-2026-12-15-0.1.1-draft-verify.md`, Pinned inputs). The `inspect signed` line of the 0.1.2 run and `apksigner verify --print-certs` on the draft APK must show the same digest.
- The desktop updater key is the pubkey committed at `tauri.conf.json:48` (key ID `159040A7D677A273` per `appIdentity.test.ts`, SOURCE rehearsal); 0.1.2's `.sig` files must verify against it. No change.

### 1.3 Dispatch inputs and what the run produces

Exactly the 0.1.1 form (runbook 0.1.1 section 2; `release-desktop.yml:18` and `:51-63`):

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -f includeAndroid=true -f releaseNotes="$(Get-Content -Raw "$env:TEMP\notes-0.1.2.md")"
```

- `--ref main` is required: `release-check` refuses an Android run from any other ref and the environments carry a main-only branch rule (`androidPublish.mjs` preflight, lines 124-136; `release-desktop.yml:9`). `includeAndroid=true` is required for #2065 Android and #2064 (an Android-off run produces no APK and no `latest-android.json`). The dispatch builds the commit `main` has at dispatch time (`GITHUB_SHA`, `releaseCommitish: ${{ github.sha }}`, `:193`), so a PR that merges between planning and dispatch changes what ships; section 5 step M2 re-runs the delta rule.
- `releaseNotes` becomes the top of the release body and, through `tauri-action`, the `notes` of `latest.json`; the Android `latest-android.json` `notes` field is built from the same input by `util/androidPublish.mjs` `buildLatestJson` (`:57-62`); limit 262144 bytes, `release-check` refuses longer (`:124-150`). **Both are baked at dispatch; editing the draft body afterwards changes neither JSON** (`release-desktop.yml:15-17`; CHECKED).
- **Observation on the 0.1.1 notes (CHECKED this session):** the published `latest-android.json` `notes` is one line, and in `latest.json` `notes` the dispatch-notes block is flattened the same way (followed by the multi-line release body): the newlines of the "Dispatch notes" block read as spaces (`... RisuAI.  - Apps for Android ...`). The runbook's `Get-Content -Raw` form was meant to keep them; why they did not (a web-form dispatch is one line only, per `release-desktop.yml:17`; which form was used is not recorded in anything I read) is NOT established. For 0.1.2 write the notes so that a flattened list still reads (full sentences separated by a period and a space), or use the CLI form and read the draft's `latest-android.json` before publishing (section 1.5 step 2).
- **What the run produces** (CHECKED against the published 0.1.1 asset list, 32 assets): one `latest.json`; one `latest-android.json`; one `RisuTanium_<v>_android-universal.apk`; seven `Cargo.lock-*`; and per desktop target the installers and `.sig` files: `.rpm` and `.sig` (x86_64, aarch64), `.AppImage` and `.sig` (amd64, aarch64), `.deb` and `.sig` (amd64, arm64), `*-setup.exe` and `.sig` (x64, arm64), `.app.tar.gz` and `.sig` (aarch64, x64), `.dmg` (aarch64, x64). The Docker image is built by `docker-publish.yml` when the tag is created by publishing.
- **Time and cost.** The successful 0.1.1 run took 77 minutes of wall time from creation (`2026-12-15T11:23:07Z`) to the end of attempt 4 (`12:40:24Z`), of which attempt 4 alone took 19 minutes (`run_started_at` 12:21:02Z; CHECKED, `gh api .../actions/runs/49528647752` and `/attempts/N`). Attempts 1 to 3 each failed because a macOS build was **cancelled with no runner ever assigned and no step run**: attempt 1 cancelled both `Build aarch64-apple-darwin` and `Build x86_64-apple-darwin` (job times 11:23:31Z to 11:38:33Z, `runner_name` empty, `steps` empty; CHECKED), attempt 2 cancelled both again (job start 11:49:16Z), attempt 3 cancelled `Build aarch64-apple-darwin` only (job start 12:05:10Z); the Android jobs (guard, build, inspect, sign, inspect-signed) were green in attempt 1 (CHECKED). That the cause is macOS runner capacity is the maintainer's reading and consistent with the empty `runner_name` and the 15-minute cancel (INFERRED; I did not read the cancellation annotation). **Plan the re-run:** budget up to 2 hours and up to 4 attempts; the response to a cancelled Mac build is "Re-run failed jobs" (runbook 0.1.1 section 8: within 3 days; the signed-APK and lock artifacts last 3 days, `release-desktop.yml:25,36`), not a new dispatch; a fresh dispatch while a draft of the same commit exists is refused by `release-check` (`androidPublish.mjs:169-200`). A time-of-day with spare macOS capacity is an INFERRED mitigation, not tested.

### 1.4 How the draft becomes the update the app finds

| Piece | Rule | Source |
|---|---|---|
| Desktop endpoint | `https://github.com/yor42/RisuTanium/releases/latest/download/latest.json` | `tauri.conf.json:49` |
| Android endpoint | the host fetches `latest-android.json` from the newest release the same way (`checkAppUpdate`), the page validates it and offers only when `versionCode` is higher than the installed one | `src/ts/update.ts:254-272`; `src/ts/android/appUpdateRelease.ts` |
| Which release "latest" is | GitHub's `releases/latest` is the newest **non-draft, non-prerelease** release; a draft has no tag and 404s; a pre-release is skipped. A later desktop-only release hides Android updates until an Android-on release is newest, so 0.1.2 must be dispatched with `includeAndroid=true` | `release-desktop.yml:10-13,48-49`; runbook 0.1.1 section 7 item 3 |
| Desktop offer | appears only when `latest.json` `version` is higher than `tauri.conf.json` `version`; a 404 (no release) rejects `check()` and shows nothing; boot waits for the whole flow | `update.ts:285-301,317-326` |
| What the popup shows | the version, the installed version and `notes`, as text (notes and versions are untrusted text); Android adds the download size and a metered notice; buttons "Not now" and "Download and install" | `update.ts:268-273,322-326`; rehearsal row A1 |
| Android download rule | the URL must be under `/yor42/RisuTanium/releases/download/` on `github.com` (redirects to `*.githubusercontent.com` allowed); size, signature and package are verified before the system installer is handed the file | `AppUpdatePolicy.kt:23-24,61`; `appUpdateRelease.ts:5-12`; rehearsal A2 to A5 |
| Desktop download | the `url` in `latest.json` is an API asset URL, e.g. `https://api.github.com/repos/yor42/RisuTanium/releases/assets/884816633` for the Windows NSIS entry (CHECKED in the published 0.1.1 file); the plugin follows GitHub's redirect to the asset store (INFERRED: the redirect host is not in anything I read) | published `latest.json` |
| Signature | each platform entry carries a minisign `signature`; `requireSignedVersion: true` needs the signed version in the signature's trusted comment (`tauri.conf.json:50`). The published 0.1.1 `RisuTanium_0.1.1_x64-setup.exe.sig` decodes to a trusted comment `timestamp:1797334558 file:RisuTanium_0.1.1_x64-setup.exe version:0.1.1` (CHECKED this session: a public asset, only the trusted comment was read) | `tauri.conf.json:50`; rehearsal D5 |
| Popup reminder | "Not now" sets a reminder of 1 to 7 days during which no request is made at all; a test device that tapped it needs the reminder cleared (`risu_update_reminder` in localStorage) or a fresh profile | `update.ts:22-58,256,313` |

**Gap that this release closes:** the real chain `tauri-action` -> `latest.json` -> published `releases/latest` -> updater under `requireSignedVersion` has never run (SOURCE: `Agents/Findings-2026-12-12-1854-updater-traffic.md` as cited by the release-gate audit, Findings-2026-12-14-release-gate-audit.md section 6; rehearsal "What this does NOT prove"). The `.sig` trusted comment above is the one piece I could pre-check offline without any risk: it carries the version, which is what the plugin requires (INFERRED that this satisfies the plugin; the rehearsal's D5 refusal text names the same property).

### 1.5 What the maintainer must do around the dispatch (mechanics only; the order is section 5)

1. Before dispatching: have the keystore fingerprint at hand (SIGNING.md step 5) to compare with the sign job's `Signer #1` line, and confirm no draft or tag `v0.1.2` exists (`gh api repos/yor42/RisuTanium/releases --jq '.[]|{tag_name,draft}'`; the published release `v0.1.1` must be the only entry that matters, `v0.1.2` absent; CHECKED today: `gh release list` shows only `v0.1.1`).
2. After the green run: runbook 0.1.1 sections 3 and 4 unchanged except the names and numbers (`0.1.2`, `1002`, the dispatch commit, the new `sha256`), including downloading the APK, `latest-android.json` and `latest.json` and comparing them with the log's success lines.
3. Do **not** publish yet if the agent legs of section 2 and 3 need a draft-only pre-check (section 2.4); publish is what makes the update visible to every installed 0.1.1.

## 2. The #2065 test plan: the real in-app update, 0.1.1 to 0.1.2

### 2.1 Preconditions that make a test meaningful (all must hold, each is a stop if false)

1. **0.1.2 is PUBLISHED**, not a draft and not a pre-release. A draft is invisible to `releases/latest` (a 404 on both endpoints, `update.ts:293-295` for desktop), so a test against a draft proves nothing about the update path.
2. **0.1.2 has a higher version and a higher versionCode than 0.1.1** (0.1.2 and 1002 against 0.1.1 and 1001). The desktop offer needs a higher `version`; Android needs a higher `versionCode` (`update.ts:265`); rehearsal row A8 showed an equal or lower code makes no offer.
3. **The installed 0.1.1 build is the published one**, hash-pinned: APK `RisuTanium_0.1.1_android-universal.apk` sha256 `0021772f52719965a672b187fe91f467c6039eaead08408920769e18dca00ab8`, 330262069 bytes, signer `c8619986...b2e0` (SOURCE: draft-verify findings; the published asset has the same size, CHECKED); Windows installer `RisuTanium_0.1.1_x64-setup.exe` 63889614 bytes, sha256 `9b388b95bb648cc5c0fe150803da81cb1943193ac8bca12af7b18e38b2454cb2` (SOURCE; same size in the published list, CHECKED). A test starting from a debug or rehearsal build is the rehearsal again, not #2065.
4. **The network path is the real release host**, never a loopback stand-in (section 2.3 and Q3). The rehearsal already did the loopback version (SOURCE).
5. **The run is on the release (minified) build.** The rehearsal could only use debug builds with a loopback origin; the GitHub URL allowlist, the redirect rules and R8 were not exercised (SOURCE rehearsal, "What this does NOT prove").
6. **Nobody else's 0.1.1 is hijacked:** publishing 0.1.2 makes every installed 0.1.1 (including the maintainer's Fold 7 once reinstalled with 0.1.1) offer the update at its next boot. That is intended; the maintainer decides what the Fold 7 does with it (it stays the maintainer's, section 2.2).

### 2.2 Android: a Note 9 with 0.1.1 updating to the published 0.1.2 through the app's own flow

**Who runs it.** An agent can run it on a Note 9 with synthetic data, as the rehearsal did on phone 1 (SOURCE: rehearsal run-d2, device-tester subagent, all rows A1 to A8 and P1); the **Fold 7 stays the maintainer's** (live-checks.md device policy; observation only). Phone 2 is an alternative; both can be left with 0.1.1 from the verify runs (`Agents/Findings-2026-12-15-0.1.1-draft-verify.md`, "the draft 0.1.1 APK stays installed"; `pm clear` ran at each end). Their current installed state is not known today (INFERRED: still 0.1.1 or later builds from the restore-slow run; the restore-slow findings say "not reinstalled; device `base.apk` hash read back and equal" for phone 1, SOURCE). The run reads the installed hash first and, if it is not the published 0.1.1 APK, installs it by hash (MC-3874 allows the uninstall only when the install fails on signer; a same-signer `install -r` of the published 0.1.1 APK over a newer build fails with `INSTALL_FAILED_VERSION_DOWNGRADE`, which the verify findings recorded as handled by ruling, not by a decision, open item 2 of that page).

**Rows (DV-2065-A1 to A6), synthetic data, one `device-tester` subagent per run (the A5 and A6 rows need the system installer and screenshots):**

| Row | Steps | Expected | Source of the expectation |
|---|---|---|---|
| A0 baseline | lease through `workflow-control` (`lease-acquire --pool note9`), `workflow-device-reset.mjs start`; confirm `dumpsys package io.github.yor42.risutanium` `versionCode=1001`, `versionName=0.1.1`, and installed `base.apk` sha256 equals the pin; import a small synthetic library (`synth-bin-gen.mjs`, small tier) and take the section 3.3 census | all equal | draft-verify V1 and V3 |
| A1 offer | cold start with the Wi-Fi window open (section 2.3); the offer dialog | "Installed 0.1.1", "New version 0.1.2", the notes, download size `330262069` bytes shown in the app's own unit, metered notice if the connection is metered, "Not now" and "Download and install" | rehearsal A1; `update.ts:268-273`; `latest-android.json` size from the published asset |
| A2 permission | tap "Download and install"; the app asks about "Install unknown apps" if not allowed; "Open settings" opens the system page for RisuTanium; one toggle; Back once | the flow continues by itself | rehearsal P1; `update.ts:151-157,202-212` |
| A3 download and verify | the progress notice reaches the full size; the app verifies size, signature and package before the system installer | no verification error | rehearsal A6; `update.ts:168-195` |
| A4 install | the system installer says it updates the existing app and keeps data; tap Install | `dumpsys` `versionCode=1002`, `versionName=0.1.2`, installed `base.apk` sha256 equals the **published** 0.1.2 APK's hash (the one the maintainer verified in step M5), signer equals `c8619986...b2e0` | rehearsal A6; section 1.2 |
| A5 data | cold start of 0.1.2, version line `0.1.2-up2026.10.295` read from the app (the verify V1 runs could only find it in the bundle; read it off a rendered screen after waking the display, `mWakefulness` read first, SOURCE verify V1b), then the section 3.3 census | all 21 items equal; no read-error prompt; `logcat` for the package free of migration or FATAL lines | draft-verify V3 and V1b |
| A6 no second offer | next cold start | no offer (installed code equals the manifest's) | rehearsal A8 |

The rehearsal rows A2 to A5 (wrong size, tampered, wrong signer, wrong offered version) need no repeat unless the update code changed (rehearsal "Exact steps" item 5); the update code did not change since the rehearsal's base (INFERRED: `git log` over `src/ts/update.ts`, `src/ts/android/appUpdate*.ts` and `AppUpdatePolicy.kt` since `322351b3e` was not run; step A2 below runs it). One row stays NOT RUN by design: a `latest-android.json` whose `url` is outside `github.com/yor42/RisuTanium/releases/download/` is refused (needs a build with a custom manifest, rehearsal "Exact steps" 4).

**What the maintainer must do vs what an agent can do.**

| Step | Maintainer | Agent |
|---|---|---|
| Publish 0.1.2 | yes (only M) | no |
| Allow the Wi-Fi window for the run (Q3) | yes (the ruling) | enables and disables it only inside the ruling, reads `net-status` before and after |
| Tap the system "Install unknown apps" toggle and the system Install button | not needed | yes, on a Note 9: both were done by a `device-tester` in the rehearsal (rows P1 and A6). Live-checks.md says the *file picker* tap is the maintainer's by hand (MC-5413) and the system installer is not a picker; INFERRED that the same permission applies on a release build, which has a different foreground flow only in the URL (SOURCE: rehearsal setup) |
| Fold 7 | all of it | never |
| Read the result and write the findings | no | yes |

### 2.3 The network rule for the real host (needs a maintainer ruling; Q3 and Q4)

- **Android (Note 9).** The standing rule is Wi-Fi off, read back by `net-status`, and "network otherwise only through `adb reverse` to own ports"; "a Wi-Fi window needs a maintainer ruling for that run (asked by the PR session that holds the lease, MC-3773)" (`docs/workflow/live-checks.md` device policy table). The update must reach `github.com` (and `*.githubusercontent.com` after a redirect, `AppUpdatePolicy.kt:23-24`); `adb reverse` cannot stand in for a real hostname (the app's check and the TLS certificate are against the host in the URL, `appUpdateRelease.ts:5-12`; INFERRED). **So A1 to A4 need a Wi-Fi window ruling for the one run, or they are NOT RUN on a Note 9.** What the ruling must name: which phone, the saved test network, the window's start and end (Wi-Fi off read back at both ends), and that only RisuTanium's own update check and download are expected to use it. Residual: with Wi-Fi on, the app's other boot-time fetches (the default model-registry fetch to `openrouter.ai` and `raw.githubusercontent.com`, SOURCE rehearsal D6) can also run on a phone profile; the run records that and keeps the profile synthetic. Data volume: 330262069 bytes download.
- **Desktop (Windows x64, the PC sandbox profile).** The PC rules (`live-checks.md`, "PC browser and desktop rows") block the **WebView** with `--host-resolver-rules` and a closed proxy; the **Rust-side updater is not governed by those flags** (SOURCE: draft-verify V4 R8 and the 2026-12-11 desktop smoke, "the Rust-side updater check is not governed by these flags and its traffic was not observed"). The real run has to let the Rust updater reach `github.com/yor42/RisuTanium` (the `latest.json` endpoint), `api.github.com/repos/yor42/RisuTanium/releases/assets/<id>` and the redirect target (INFERRED: GitHub's asset store host, not read) while the WebView block stays on, so no other host is contacted by the WebView. The network rule that applies is "no requests to RisuAI/Realm services; no external probes of community services" (AGENTS.md; memory "Network rule scope"): github.com is the fork's own release host, not a RisuAI or Realm host, so the rule does not forbid it, but the `live-checks.md` PC rules were written for a blocked WebView and say nothing about a deliberate allow for the updater. **ASK the maintainer** (Q4) to authorize exactly that: the Rust updater of the installed 0.1.1 contacting `github.com` and `api.github.com` (and the asset-store redirect) for one run, with the WebView flags unchanged and read back, the NSIS download as the only large transfer, and a recorded command line. Optional hardening (INFERRED, not tried): start the app with `HTTPS_PROXY` set to an allowlisting local proxy that passes only those hosts, so the Rust side is contained too; `reqwest`-based clients usually honor it, but this build's behavior is unverified.

### 2.4 Desktop: Windows x64 sandbox profile, 0.1.1 to 0.1.2 through the updater

Rows (CDP only, the V4 precedent `Agents/Findings-2026-12-15-0.1.1-draft-verify.md` V4; synthetic profile `%APPDATA%\io.github.yor42.risutanium`, stop and ask if it holds anything beyond the synthetic fixtures; no OS input except the maintainer's "I'm away" for native dialogs):

| Row | Steps | Expected |
|---|---|---|
| D0 baseline | install the published `RisuTanium_0.1.1_x64-setup.exe` (hash-pinned, copied by the maintainer into a fresh scratch directory) silently (`/S`, `shell:false`); launch through Node `spawn` with CDP on loopback and the WebView network block flags read back; restore a small synthetic `.bin` | `DisplayVersion 0.1.1`, title `RisuTanium`, version line `0.1.1-up2026.10.295`, census recorded |
| D1 offer | with the Rust-side allow of Q4 in force, start the app; the boot dialog | "Update available", installed 0.1.1, new 0.1.2, the notes from `latest.json`; one `GET latest.json` visible in the allow-proxy log if the proxy option is used (rehearsal D1) |
| D2 signed download and install | tap "Install" (`alertUpdateOffer` answer `install`); `update.downloadAndInstall()` runs with `installMode: passive` (`tauri.conf.json:51-53`); the app relaunches | `RisuTanium.exe` ProductVersion 0.1.2; relaunched app shows `0.1.2-up2026.10.295`; the CDP port survived (rehearsal D2) |
| D3 signature | the update is accepted only if the signature verifies against the committed pubkey and carries the version | no signature error; `0.1.1` would stay on a refusal (fail-closed, rehearsal D3 to D5) |
| D4 data | the census of D0 against the post-update census; **before the update, take a no-update control boot of 0.1.1 and list the profile's top-level names and file counts**, because the rehearsal saw 5 `store2` files gone after the first 0.1.2 boot with no control to attribute it (SOURCE rehearsal D6 and `Agents/stages/2065/STAGE_HANDOFF.md` section 5) | equal; any difference is attributed against the control |
| D5 relaunch | second boot of 0.1.2 | no offer; census unchanged |
| D6 end | uninstall (`uninstall.exe /S`); profile top-level names unchanged | as V4 |

**Hardware gaps, recorded as known limits (not run):** macOS (both targets built, never run; `Agents/Findings-2026-12-14-release-gate-audit.md` section 6 on #1855), Windows arm64 and Linux arm64 (built on native runners, never run), Linux x64 at runtime (deb, rpm, AppImage: unverified), Android versions other than the Note 9's Android 10 (API 29), the Fold 7 (maintainer's), a metered or flaky network, a cancel in the middle of a download. The Tab S9 is not part of this gate (draft-verify V5; MC-2776).

## 3. The #2064 install-over plan: 0.1.2 over 0.1.1 with data in place (MC-350)

**Goal (the #2064 title and MC-350):** a later signed build installs over the 0.1.1 build and every saved datum is read in place without loss, with no reinstall. This is the same installation event as #2065 row A4; the section 3.3 census is what #2064 adds to it.

### 3.1 Two ways to install over, and which one is #2064

1. **Through the app (the #2065 route, A4):** the system installer updates the package in place. It tests the real update path and the in-place data read in one step. Preferred, because it is what a user does.
2. **`adb install -r` of the published 0.1.2 APK over 0.1.1** (the form SIGNING.md and the guard allow on a Note 9). It tests only the install-over and data read, not the updater, and it can run before the app's update flow is allowed on a network. It is the right fallback for #2064 if the Wi-Fi window of Q3 is refused.

### 3.2 The synthetic library and settings

Use the same fixtures as 0.1.1 verification V3, so the census is comparable: `Agents/Tools/save-gen/synth-bin-gen.mjs --seed 4242 --scale small` (368665670 bytes; 52 characters, 95 chats, 8 modules, 1979 assets, SOURCE draft-verify "Pinned inputs"), imported through the CDP file chooser from the app's own files folder (`/sdcard/Download` is unreadable to the app's WebView on both builds, SOURCE V3a and V3b limits). The synthetic additions V3 made: a persona, Max Context 5123, Max Response 777, font `timesnewroman`, colour scheme Ocean, Show Memory Limit on, and a connection with a throwaway key (never a real key; never recorded). Data is created **on 0.1.1** and read **on 0.1.2**.

### 3.3 The 21-item census (the V3 items, read through the app by DOM reads; SOURCE draft-verify V3a/V3b)

The V3 page does not enumerate the 21 items by name (it lists "all 21 compared items" and the groups below); the session that runs this writes the list into its brief from the V3 groups and checks it against `Agents/Findings-2026-12-15-0.1.1-draft-verify.md` V3a "Census through the app" and the V3b table before the run. The groups, as the page records them: character count (list rows 50, groups 2, trash 2, 52 total), chat count (sum of list rows 93, manifest 95), module count (8), persona count (4) and the added persona's name, the settings values listed in 3.2 (Max Context, Max Response, font, colour scheme, Show Memory Limit), the largest asset's HTTP status, byte size and sha256 (10449751 bytes, `e20f1d3e...6eec1`), the last message hash of one chat (`Synthetic 49 / Chat 1`, 1494 characters, sha256 `c8da9a9a...e038`), and the throwaway connection's presence. Read-error or "unreadable data" prompts: none; `logcat` for the package: no hit for migrat, FATAL, unreadable, Exception, error (V3b used `logcat --pid`, 329 and 533 lines). **Extend, do not shrink:** add the three things V3 named as unexamined (the chats of the trashed characters, the total asset count by a native listing if a debuggable build is not required, and whether the saved connection key itself, not only the entry, survives the install-over).

### 3.4 The connection key (Android Keystore)

The 0.1.2 build is signed with the same key, so the app keeps the same UID and its Android Keystore entries; a build with a different key could not read them (INFERRED from the platform: an app's keystore entries are bound to its package and signing identity). V3 only checked that the throwaway connection's entry was present (SOURCE V3 limits: "whether the saved .rtb carries the connection KEY (only the entry's presence was checked)"). The plan: create the throwaway connection with a recognizable fake key value on 0.1.1 (never a real key, never printed), update to 0.1.2, and read through the app that the connection's key field is non-empty and equals the recognizable value without printing it (a hash compare in-page). If the key reads empty after the install-over, that is a MC-3074/3076 class finding ("keys the Android Keystore can no longer decrypt are written empty") and a FAIL.

### 3.5 Does main need a forward migration for 0.1.2? How to detect it

MC-350: from the first release-signed install on, a storage-format change ships an automatic forward migration, and data a build cannot read is kept, never overwritten (AGENTS.md). **State today: none is needed, because nothing changed.** The command that decides it, to rerun on the dispatch commit (step A2 / M2):

```
git diff --stat c6bcbea85a05e711b8dfa6da964e68b6eec2be62..origin/main -- src/ts/storage src/ts/drive src-tauri/src src-tauri/Cargo.toml src/ts/process/memory
git log --oneline c6bcbea85..origin/main -- src/ts/storage/store2/format src/ts/storage/store2/codec src/ts/storage/store2/oldData src/ts/storage/store2/legacy src/ts/storage/database.svelte.ts src/ts/drive/rtb src-tauri/src
```

Today both print nothing (CHECKED for the first, the second is implied: it covers a subset of the first's paths and was not run separately; the limited diff over `package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage version.json` is empty, and the full diff has only the five docs and tool files listed in section 0). If either prints a path, the plan's step A3 hands the diff to an `opus-reviewer` with the named contract "persisted read/write/GC/asset lifecycle or migration" (AGENTS.md critical contracts) before the cut, and #2064 gains a forward-migration row: 0.1.1 data written by the old format, read by the new one with a count equal and a rollback-safe check that the data a build cannot read is kept. Files the schema detection must cover: store2 format and codec directories (`src/ts/storage/store2/format`, `codec`, `oldData`, `legacy`), the store contract (`src/ts/storage/store/contract.ts`, `keyRules.ts`), the `.rtb` manifest and head (`src/ts/drive/rtb`; both tests above pin that a 0.1.0 and 0.1.1 writer stay readable), and the native writers (`src-tauri/src`). This list is INFERRED from the directory listing, not from a contract document; the maintainer's decision index should be consulted by the session that runs step A3.

## 4. What goes into 0.1.2: the maintainer's decision (candidates only)

### 4.1 Content since 0.1.1 (CHECKED)

`git log c6bcbea85..origin/main` (5 commits, merges #2109 and #2110): documentation, two findings pages (the 0.1.1 draft verification and the 450k restore measurement), and one opt-in test tool (`Agents/Tools/save-gen/rtbAssetsFixture.harness.ts`, never collected by `pnpm test`). **No application code changed.** There is nothing to list under "fixed since 0.1.1".

### 4.2 Open issues that could land in 0.1.2 (CHECKED, `gh issue list --state open`, 7 open)

| Issue | Labels | What it is | Release relevance |
|---|---|---|---|
| #2111 | area:import-export, area:performance, area:android, post-0.1.1 | Restore from a backup file copied a 41 GB `.rtb` at 0.2 to 0.8 MiB/s on a Fold 7 with the screen on; not reproduced on a Note 9 (`Agents/Findings-2026-12-16-restore-slow-450k.md`: 6.15 MiB/s mean, 7.4 to 5.65 MiB/s over 451,832 assets) | The only open defect report from the field; Tier 2 candidates (a restore that stops when the screen is off or the app is backgrounded) are in that page's section 9; touches the restore pipeline (`src/ts/drive/rtbRestoreCopy.ts`, `assetBatchPipeline.ts`), a critical contract class |
| #2065 | area:release, post-0.1.1 | this plan | the test, not content |
| #2064 | area:release, post-0.1.1 | this plan | the test, not content |
| #1920 | none | Android SAF folder workspaces (MC-8003), post-0.1.1 sizing | feature; says post-0.1.1 in its body only |
| #1717 | post-0.1.1 | Lua Worker spike (cross-origin isolation) | spike |
| #1651 | size:large, area:performance, post-0.1.1 | native out-of-process Lua host | large |
| #410 | size:large, status:parked, post-0.1.1 | `.rtb` sync folder | parked |

The known limits recorded for 0.1.1 (runbook 0.1.1 section 10; draft-verify "Open items") that a 0.1.2 could address, none decided: TalkBack gaps (the #349 POST rows; #372 no longer appears in the open list), the V2 emulator `dumpsys` gap (needs a guard scope file), `INSTALL_FAILED_VERSION_DOWNGRADE` beside `UPDATE_INCOMPATIBLE` in the MC-3874 route (a decision for the maintainer), the V4 first `.rtb` Save failure on desktop, and the per-stage timing for the `.rtb` restore in the MEASURE build (restore-slow section 9).

### 4.3 Freeze rules (the 0.1.1 runbook's section 0 delta rule applies, with the commit moved)

- **The delta rule.** The release machinery reads `package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage/database.svelte.ts version.json`. Today, against `c6bcbea85`, that diff is empty (CHECKED). At the dispatch commit run `git diff --stat c6bcbea85..origin/main -- package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage/database.svelte.ts version.json`: after the version-bump PR it must show **exactly** the six files of section 1.1 (and the contract-test list, if the maintainer adds `0.1.2` to the guards) and nothing else. Anything more means the pre-flight (`node util/checkVersionAgreement.mjs`, the offline `preflight()` call, CI green) is re-run on the new head.
- **No dispatch while a PR that touches the workflow, `src-tauri`, `util/android*.mjs`, `package.json`, the storage format or the update code is open and expected to merge** (runbook 0.1.1 section 0, last bullet).
- **CI on the dispatch commit must be green.** The version-bump PR touches `package.json` and `database.svelte.ts`, so CI covers it (CI skips Markdown, `docs/**` except `docs/design/**`, and `Agents/**`; AGENTS.md). A cut commit that is a docs-only merge has no CI of its own; read the last CI run on `main` for a code-covered commit.
- **The cut commit moves `main` with every merge.** Freeze means: the maintainer says which PRs may still merge, lane A merges nothing else between the bump PR and the dispatch, and the dispatch happens within the same hour as the delta check.
- **If 0.1.2 carries real content,** each content PR runs its own Gate 2 and, for critical contracts, an `opus-reviewer`; the plan adds no new gate.

## 5. Ordered steps

M = maintainer only; A = agent; ASK = AskUserQuestion round before the agent acts.

| # | Who | Step |
|---|---|---|
| 1 | M | Answer Q1 to Q5 (section 6). Nothing below starts before Q1 (content), Q2 (version) and Q3/Q4 (network) are answered. |
| A1 | A (lane A or a ticket session) | `git fetch upstream main`; check `git rev-list --count HEAD..upstream/main` is 0 and `upstream/main:src/ts/storage/database.svelte.ts` still has `appVer = "2026.10.295"` (MC-10717); if upstream moved, run the triage ticket first (AGENTS.md rule), because the version suffix and the `-s ours` merge rule change. |
| A2 | A | Freeze check: `git diff --stat c6bcbea85..origin/main -- package.json pnpm-lock.yaml src-tauri .github/workflows util Dockerfile src/ts/storage version.json src/ts/update.ts src/ts/android` (the delta rule plus the update code, section 2.2) and the two storage-format commands of section 3.5. Record the output in the bump PR. |
| A3 | A | If A2 or Q1 produces application changes: those PRs merge first, each with its own gates; a critical-contract change in the format or migration list gets an `opus-reviewer` and a #2064 forward-migration row (section 3.5). |
| A4 | A (ticket session, Tier 0/1) | Open the **version-bump PR** per section 1.1: the six files, notes draft for 0.1.2 (the one-line caveat of section 1.3), no closing keyword. CI green; `node util/checkVersionAgreement.mjs` prints `version agreement: 0.1.2, versionCode 1002, upstream base up2026.10.295`. Lane A merges. |
| M1 | M | Pre-checks of section 1.5 item 1 and the keystore fingerprint at hand (`keytool -list -v`, SIGNING.md step 5); confirm the secrets by name; time of day with macOS capacity (section 1.3). |
| M2 | M (or lane A) | Re-run the delta rule of section 4.3 on the then-current `origin/main`. Empty beyond the bump: dispatch. |
| M3 | M | Dispatch (section 1.3 command). Watch it; "Re-run failed jobs" for cancelled Mac builds (section 1.3). |
| M4 | M, with an A allowed to re-read logs | Read the run (runbook 0.1.1 section 3 table, with `0.1.2` and `1002`) and inspect the draft (runbook 0.1.1 section 4): one release, `draft: true`, `v0.1.2`, 32 assets expected from the 0.1.1 list (one APK, `latest-android.json`, `latest.json`, seven `Cargo.lock-*`, the installers and signatures); `latest-android.json` `version` `0.1.2`, `versionCode` `1002`, `size` equal to the APK, `url` under `.../releases/download/v0.1.2/RisuTanium_0.1.2_android-universal.apk`; **read the `notes` and say whether newlines survived** (section 1.3); `latest.json`: six platform entries, `version` `0.1.2`. |
| M5 | M | Give the agent session the path and the verified sha256 of the draft's APK and the Windows installer (runbook 0.1.1 section 4 downloads; the maintainer's download is a hash-checked copy). The agent never touches the key. |
| A5 | A (ticket session `rel012verify`, ASK to start; Sonnet orchestrator, native runners) | **Pre-publish draft checks on a Note 9 and an emulator** as for 0.1.1 V1 and V2 (SIGNING.md item 6: `versionCode=1002`, `flags=[`, `DEBUGGABLE` absent, signer equal to `c8619986...b2e0`), plus the **`install -r` of the draft over a 0.1.1 install with the section 3.2 library on a second Note 9** (the #2064 fallback route of section 3.1; the draft is not published, so this runs without a network). Verify the 0.1.1 base the install-over starts from by hash first. This is the only verification a draft allows; nothing about #2065 can be run on a draft (section 2.1). |
| M6 | M | **Publish the draft** (creates the `v0.1.2` tag at the dispatch commit and triggers `docker-publish.yml`; runbook 0.1.1 section 7 steps 1 to 3). Preconditions: the run is green, A5 is green, `main` has not been rewound. Publishing is what exposes every installed 0.1.1 to the offer. The version is permanent. |
| M7 | M | Before the agent starts the Android leg: the Wi-Fi window ruling for that run (Q3) and the desktop network authorization (Q4), each as an AskUserQuestion answer recorded in the session's `Agents/mc/rel012verify.md` (MC block 12240-12249). |
| A6 | A (`rel012verify`) | Android #2065 and #2064 rows of sections 2.2 and 3 on a Note 9 (A0 to A6), desktop rows D0 to D6 of section 2.4 on the PC sandbox profile; every device rule of `live-checks.md` (guard, lease, Wi-Fi off except the ruled window, Wi-Fi read back at both ends, synthetic data only, one subagent per run). The findings page `Agents/Findings-<date>-0.1.2-update-verify.md` and the device rows (MC-2713) go in its PR. |
| M8 | M | The Fold 7: the maintainer's own update to 0.1.2 and its checks (F4 of the 0.1.1 runbook: counts, a few characters, a video or image chat, a module, persona, settings, every connection); the app offers the update at the next boot after step M6 (INFERRED from `update.ts:254-273`). Back up first (an `.rtb`, F1) as for 0.1.1 even though the install is over the same key. Nothing here is for an agent. |
| M9 | M | Close-out: #2065 and #2064 stay open until the results are recorded; the issues close by hand after the maintainer's confirmation (closing an issue by hand is an always-ask action; no closing keyword in any PR of this plan). Update #1825 and Live-State via lane A. |

Failure handling is the table of runbook 0.1.1 section 8, with these additions for this plan: a red `sign` job on a signer that differs from `c8619986...b2e0` is a stop, because 0.1.2 would no longer install over 0.1.1 (the very thing #2064 tests); an offer that does not appear on a 0.1.1 install after publish needs the section 2.1 preconditions re-read first (draft, pre-release, equal code, the reminder key); a data difference after the in-place install is a data-loss class finding and nobody retries on the same install.

## 6. Open questions for the maintainer (AskUserQuestion style)

**Q1. What goes into 0.1.2?**
- (a) **A version bump only, cut from the current `main` (Recommended for the #2065/#2064 purpose).** The application code is identical to 0.1.1 (section 0). Fastest; proves the update mechanism and in-place install; the forward-migration half of #2064 is vacuous, which the findings will say. Costs a second release with no user-visible change, and the notes must say so honestly.
- (b) Wait for #2111 (the `.rtb` restore behavior when the screen is off or the app is in the background) and ship 0.1.2 with a real fix. Slower; the fix touches the restore pipeline (a critical-contract class) and needs the reproducer ticket first (restore-slow section 9).
- (c) Bump plus a short list of other fixes the maintainer names; the plan treats each as an ordinary ticket with its own gates before the freeze.
Recommendation: (a), because #2065 and #2064 have been waiting since the 0.1.1 gate and nothing on `main` is a user-visible fix; revisit if #2111's cause is established before dispatch.

**Q2. The version number.**
- (a) `0.1.2`, versionCode `1002` (Recommended; the next patch; matches how #2064/#2065 and the 0.1.1 runbook refer to it).
- (b) A minor bump `0.2.0`, versionCode `2000`. Only if the maintainer wants the number to signal content; no mechanical reason.
Recommendation: (a). Permanent once published.

**Q3. The Android network window.**
- (a) **A Wi-Fi window on Note 9 phone 1 for the one #2065 Android run (Recommended).** The ruling names: phone 1, the saved test network, start and end read back by `net-status`, and that RisuTanium's own update check and the 330 MB download are the expected traffic; the profile is synthetic; phone 2 stays off.
- (b) No window: Android #2065 is NOT RUN on a Note 9 and the real flow is exercised only on the Fold 7 by the maintainer (their own update, section 5 M8); #2064 runs by `adb install -r` of the published APK (section 3.1 route 2).
- (c) Run the Android leg on a second device the maintainer names (not the Fold 7, not the Tab S9 without its own ask).
Recommendation: (a); it is the only route that exercises the real GitHub URL allowlist, the redirect and the minified build on a test device with synthetic data (rehearsal limits).

**Q4. The desktop network authorization.**
- (a) **Authorize the Rust updater of the installed 0.1.1 to reach `github.com`, `api.github.com` and the asset-store redirect host for the one run, with the WebView block flags unchanged and read back (Recommended).** The command line is recorded; the proxy-allowlist hardening of section 2.3 is optional.
- (b) Same, but through an allowlisting local proxy (`HTTPS_PROXY`) so the Rust side is contained: stricter, but the build's proxy behavior is untested and the run may need a retry.
- (c) No authorization: the desktop update is NOT RUN on the PC and stays a recorded limit.
Recommendation: (a). The host is the fork's own release host, not a RisuAI or Realm service (AGENTS.md; memory "Network rule scope").

**Q5. Who tests, and the Fold 7.**
- (a) **A ticket session `rel012verify` (Sonnet, native runners) runs the Note 9 and PC legs after publish; the maintainer updates the Fold 7 themselves and reports (Recommended).**
- (b) The maintainer runs the Android update on the Fold 7 first and the agent legs follow only if it passes.
- (c) The maintainer runs both phone and PC legs; the agent only analyzes the logs.
Recommendation: (a); it keeps the Fold 7 observation-only and gets the evidence with hashes.

Smaller choices the plan leaves to the maintainer unless they want a ruling now: the V2 emulator `dumpsys` scope file (draft-verify open item 1); adding `INSTALL_FAILED_VERSION_DOWNGRADE` to the MC-3874 route text (open item 2 there); whether the 0.1.2 notes mention the MVP-to-0.1.1 reinstall limit again (it still applies to anyone on the MVP).

## 7. Known limits this plan records

- A draft cannot test the in-app update (404 on both endpoints); #2065 exists only after publishing, and a defect found in the update path after publishing is fixed in 0.1.3 (the version is permanent). The offline `.sig` trusted-comment check (section 1.4) is the one pre-publish evidence available.
- Hardware not available: macOS, Windows arm64, Linux x64 and arm64 at runtime; Android other than the Note 9; the Fold 7 is the maintainer's only.
- Both Note 9 phones hold synthetic data and may carry a build left by an earlier session; the baseline step reads the installed hash before anything else.
- Single-run caveat for every row: n = 1 per row, one phone, one build.
- This plan was not run against any device or GitHub dispatch; every "expected" is read from source or from the cited findings, and the INFERRED items are marked where used.

## 8. Sources

`Agents/stages/1825/RELEASE_RUNBOOK_0.1.1.md`; `Agents/Findings-2026-12-14-2065-update-rehearsal.md`; `Agents/Findings-2026-12-14-release-gate-audit.md`; `Agents/Findings-2026-12-15-0.1.1-draft-verify.md`; `Agents/Findings-2026-12-16-restore-slow-450k.md`; `Agents/stages/2065/STAGE_HANDOFF.md`; `docs/workflow/live-checks.md`; `.github/workflows/release-desktop.yml`; `util/checkVersionAgreement.mjs`; `util/androidPublish.mjs`; `util/androidRelease.mjs`; `src/ts/update.ts`; `src/ts/android/appUpdateRelease.ts`; `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/AppUpdatePolicy.kt`; `src-tauri/tauri.conf.json`; `Agents/Tools/device/SIGNING.md`; GitHub read-only: `gh issue list`, `gh release list`, `gh api repos/yor42/RisuTanium/releases/latest` and its `latest.json`, `latest-android.json` and one `.sig` asset (public assets of the fork; no secret or RisuAI/Realm host), `gh api .../actions/runs/49528647752` and its attempts.

_Generated by [Claude Code](https://claude.ai/code)_
