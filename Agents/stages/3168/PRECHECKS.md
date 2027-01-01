# Pre-checks and steps for the 0.1.8 release, prepared 2027-01-01

Refs #3168. Agent-prepared. The agent holds no key, starts no release build, publishes nothing and tags nothing. Model: `Agents/stages/3153/PRECHECKS.md` (0.1.7). Section 1 must be read again at dispatch time.

## 1. Results (names only, no secret value read)

| Check | Result |
|---|---|
| Version agreement on this branch (`node util/checkVersionAgreement.mjs`) | 0.1.8, versionCode 1008, `up2026.12.244` |
| RapidCBS | 0.3.4, unchanged since 0.1.7 |
| Freeze | on; `main` is `7a40471f6` and this branch starts from it |
| `android-release` environment | the four `ANDROID_KEY*` secrets and the variable `ANDROID_RELEASE_CERT_SHA256` are present |
| `desktop-release` environment | the two `TAURI_SIGNING_PRIVATE_KEY*` secrets are present |
| Release workflows | no change since 0.1.7 |
| Releases | latest is `v0.1.7`; no `v0.1.8` among the newest releases |
| Upstream (`git rev-list --count origin/main..upstream/main`, local upstream ref) | 0 |

## 2. Short comparison with 0.1.7

Compared `e1d9747aa` (0.1.7) with `7a40471f6` (main at the freeze), read from the diff; nothing was run for it.

- **No change** in `server/`, `src-tauri/`, `package.json`, `pnpm-lock.yaml`, `.github/`, the Docker files, `util/`, `public/`, `plugins/`, `third_party/` and `version.json`. So no new permission, package, server file or build step.
- **Saved data: no format changed.** The store, `.bin`, `.rtb`, the sync folder and the `consent/` files are written and read by unchanged code. The only different value is the default name of a new bookmark: it no longer holds thoughts or tool calls. It is still a plain text.
- **0.1.7 and 0.1.8 read each other's data.** What 0.1.6 and older do with it is as in `Agents/stages/3153/DATA-COMPARISON.md`.
- **Application changes:**

| PR | What | In the notes |
|---|---|---|
| #3162 | Stop and a cancelled reader end the streamed request to a local model server (self-hosted server, "Local network mode (experimental)") | yes |
| #3163 | own and remembered programs and the tool approvals on the new Settings screen, also in its search | yes |
| #3167 | previews, bookmark names and search results without raw tool calls and, except in search results, without thoughts | yes |
| #3164, #3165 | records, wiki, the test pin of the 0.1.7 server | no |

Because no stored data changed, there is no update test before the build. The installs of section 6 cover it.

## 3. Before the dispatch

1. Done: the maintainer approved the notes text (MC-17730).
2. The version PR is merged and main CI on its merge commit is green. Nothing else is merged between that commit and the dispatch.
3. Section 1 is read again.

**The dispatch (maintainer only)**, in the main checkout on an up-to-date `main`:

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -F includeAndroid=true -F "releaseNotes=@Agents/stages/3168/release-notes-0.1.8.txt"
```

- Keep the capital `-F` with `@`, so that `gh` reads the file itself.
- `includeAndroid=true` is required. Without it there is no APK and no `latest-android.json`, and publishing would hide Android updates.

## 4. Re-runs

macOS jobs can wait long for a runner. Use "Re-run failed jobs" on the same run within 3 days, because the intermediate artifacts expire. Any other red job goes to the maintainer first.

## 5. Checks on the private draft (agent, read-only)

- The run is green, and the success lines of its scripts were read.
- 33 assets, exactly one APK and exactly one `rapidcbs-0.3.4-source.zip`, otherwise the same kinds as 0.1.7.
- `latest-android.json`: 0.1.8 and 1008. `latest.json`: 16 platform keys. The notes field of `latest-android.json` equals the text file, apart from line endings; the one of `latest.json` starts with the same text.
- APK signer SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, the signer of every earlier release.
- APK permissions: the same list as the published 0.1.7 APK.
- The versions in the uploaded `Cargo.lock` files equal the tracked lock.
- SHA-256 of the APK and of the x64 installer equal the files tested in section 6.

## 6. Install over 0.1.7 (MC-350), before publishing

Synthetic data only. Publishing waits for A1, W1 and N1.

Published 0.1.7 files to start from: `RisuTanium_0.1.7_android-universal.apk` sha256 `e3919aac997ec62a27cff97b9f78fdf54b0cca378031428aaf0e4f94a653dbd8`, `RisuTanium_0.1.7_x64-setup.exe` sha256 `c9ddad5bce83baa827d7fc6ce3e0bacfe0bb2047abc67ff7c44cfbe951cbdc2f`.

**Profile:** the synthetic library of the 0.1.7 rows, plus one chat whose last reply holds a tool call and thoughts.

**Every row, W1 (Windows), A1 (one Note 9) and N1 (Node server):**
1. On 0.1.7, note the counts and take a snapshot of the data.
2. Install 0.1.8 over it without clearing data, and start it. No recovery or empty first-run screen; the decoded data has no unexplained difference.
3. Send a message to the imitation model server and get a reply.
4. Edit a message, close the app, start again: the edit is there.
5. Export one `.rtb` and restore it: the same data.
6. The previews on Home and in the chat list show the reply, not the tool call or the thoughts.
7. The new Settings screen shows the tool sections under Advanced. Own programs shows on Windows and, with programs allowed, on the server.

**N1 also:** Local network mode on and streaming on; press Stop in the real app window in the middle of a reply. The imitation model server sees its client leave and stops early. Then start the 0.1.7 server on the same folder: it opens the data. Then 0.1.8 again.

**A1 also:** with "Reply notifications" on, a tool question that waits while the app is in the background gives the notification. With it off, it does not. This checks the sentence in the notes.

## 7. After publishing

The maintainer publishes the draft as the latest release. Then, in one PR:

1. Read the Docker publish run once, and look at the published image.
2. The update offer: the published 0.1.7 finds, downloads and installs 0.1.8 on Windows and on the Note 9.
3. Server pin: run `node src/ts/storage/tests/releases/capture.mjs 0.1.8 <full commit of v0.1.8>`. The server files are unchanged, so the hash should equal the one of 0.1.7; then no new pin is kept.
4. Wiki: 0.1.8 as the latest release in `docs/wiki/Changes-from-upstream.md`, and the two known limits of 0.1.7 marked as fixed. Merge it only after publishing.
5. Live-State goes through lane A. #3168 stays open until this is done.
