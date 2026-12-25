# Pre-checks and steps for the 0.1.4 release, prepared 2026-12-25

Refs #2912. Agent-prepared. The agent holds no key, starts no release build, publishes nothing and tags nothing. Results are from 2026-12-25 against `origin/main` `af4068244` and must be re-read at dispatch time. Model: `Agents/stages/2179/PRECHECKS.md` (0.1.3).

## 1. Results (names only, no secret value read)

| Check | Result |
|---|---|
| Version agreement on the version-bump branch (`node util/checkVersionAgreement.mjs`) | 0.1.4, versionCode 1004, upstream base up2026.12.241 |
| Main CI on `af4068244` | success |
| `android-release` environment | the four `ANDROID_KEY*` secrets and the variable `ANDROID_RELEASE_CERT_SHA256` are present |
| `desktop-release` environment | the two `TAURI_SIGNING_PRIVATE_KEY*` secrets are present |
| Releases and tags | latest is `v0.1.3`; no `v0.1.4` tag or draft |
| Upstream (`git rev-list --count origin/main..upstream/main`) | **2, not 0** (see below) |

**Upstream moved after the last merge (#2895).** The two commits are `95be68429` (raises Tauri JS and Rust packages and pins them to exact versions) and `d7eba8929` (version 2026.12.242). They touch `package.json`, `pnpm-lock.yaml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/ts/storage/database.svelte.ts` (version only) and `version.json`, and no other source file. The fork's own JS and Rust Tauri packages already agree in major and minor version (checked in `package.json`, `pnpm-lock.yaml` and `src-tauri/Cargo.lock`). 0.1.4 therefore ships the commit that was tested on a phone, and the two commits are triaged after the release. This departs from the 0.1.3 check, which asked for 0.

## 2. Before the dispatch

1. The version PR is merged and main CI on its merge commit is green. Nothing else is merged between that commit and the dispatch: the build uses whatever `main` holds at that moment.
2. Section 1 is read again: no `v0.1.4` tag or draft, secret names unchanged.

## 3. The dispatch (maintainer only)

In the main checkout, on an up-to-date `main`:

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -F includeAndroid=true -F "releaseNotes=@Agents/stages/2912/release-notes-0.1.4.txt"
```

- Do not pass the text itself with `-f releaseNotes="$(Get-Content ...)"`. For 0.1.3 PowerShell cut the notes at the first double quote, and both update files had to be repaired on the draft (`Agents/Handoffs/laneA-2026-12-17.md`). These notes contain double quotes. The capital `-F` with `@` makes `gh` read the file itself.
- `includeAndroid=true` is required. Without it there is no APK and no `latest-android.json`, and publishing would hide Android updates.

## 4. Time and re-runs

The last attempt of each earlier run took 18 to 22 minutes, but every run needed re-runs: 0.1.3 took 1 h 43 min in 5 attempts, 0.1.2 about 10 h in 12 attempts. The four runs before this release needed 4, 4, 12 and 5 attempts. The last one built 0.1.3 on 2026-12-17, so no release build, Android or desktop, exists yet of the code merged since. New since then: the RapidCBS source attachment and both macOS builds in one job. If a macOS job is cancelled with no runner assigned, use "Re-run failed jobs" on the same run within 3 days, because the intermediate artifacts expire. For any other red job, read its error first.

## 5. Checks on the private draft (agent, read-only)

- 33 assets, exactly one APK and exactly one `rapidcbs-0.3.2-source.zip`.
- `latest-android.json`: 0.1.4 and 1004. `latest.json`: 16 platform keys. The notes field of `latest-android.json` equals the text file, apart from line endings; the one of `latest.json` starts with the same text, followed by the standard body.
- APK signer SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, the signer of 0.1.1 and 0.1.2, and the same signer as the published 0.1.3 APK.
- The Tauri versions in the uploaded `Cargo.lock` files equal the tracked lock.

## 6. Install over 0.1.3 (MC-350), before publishing

On a Note 9 with synthetic data only: install the published 0.1.3 APK, build a profile (characters, chats, images, presets, plugin data, Utility and Hybrid conversations, Iris histories, memory, Studio versions), export `.bin` and `.rtb`, install the draft APK over it without uninstalling, then compare counts and images, edit, restart, and restore the 0.1.3 backups. Publishing waits for this result.

## 7. After publishing

The maintainer publishes the draft as the latest release. Then check the Docker image (built only on publish), the update offer, and Live-State. #2912 stays open until that is done.
