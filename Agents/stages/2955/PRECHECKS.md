# Pre-checks and steps for the 0.1.5 release, prepared 2026-12-25

Refs #2955. Agent-prepared. The agent holds no key, starts no release build, publishes nothing and tags nothing. Results are from 2026-12-25 and must be read again at dispatch time. Model: `Agents/stages/2912/PRECHECKS.md` (0.1.4).

## 1. Results (names only, no secret value read)

| Check | Result |
|---|---|
| Version agreement on this branch (`node util/checkVersionAgreement.mjs`) | 0.1.5, versionCode 1005, upstream base up2026.12.241 |
| Main CI | `275817092` success; `ef78691fc` to be read before the merge |
| `android-release` environment | the four `ANDROID_KEY*` secrets and the variable `ANDROID_RELEASE_CERT_SHA256` are present |
| `desktop-release` environment | the two `TAURI_SIGNING_PRIVATE_KEY*` secrets are present |
| Releases and tags | latest is `v0.1.4`; no `v0.1.5` tag or draft |
| Upstream (`git rev-list --count origin/main..upstream/main`) | 2: `95be68429` and `d7eba8929`. Both are triaged and ported (#2929); the pull request that records them, #2948, waits for a test fix |

Release condition MC-16500: #2940 and #2949 ship in the same release. Neither is on main, so 0.1.5 contains neither.

## 2. Before the dispatch

1. The version PR is merged and main CI on its merge commit is green. Nothing else is merged between that commit and the dispatch: the build uses whatever `main` holds at that moment.
2. Section 1 is read again: no `v0.1.5` tag or draft, secret names unchanged.

## 3. The dispatch (maintainer only)

In the main checkout, on an up-to-date `main`:

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -F includeAndroid=true -F "releaseNotes=@Agents/stages/2955/release-notes-0.1.5.txt"
```

- Keep the capital `-F` with `@`, so that `gh` reads the file itself. PowerShell cuts a quoted text at the first double quote, and these notes contain double quotes.
- `includeAndroid=true` is required. Without it there is no APK and no `latest-android.json`, and publishing would hide Android updates.

## 4. Time and re-runs

0.1.4 took 58 minutes in 2 attempts, 0.1.3 took 1 h 43 min in 5. If a macOS job is cancelled with no runner assigned, use "Re-run failed jobs" on the same run within 3 days, because the intermediate artifacts expire. For any other red job, read its error first. This is the first release build with Tauri 2.13.1.

## 5. Checks on the private draft (agent, read-only)

- 33 assets, exactly one APK and exactly one `rapidcbs-0.3.2-source.zip`, the same kinds as 0.1.4.
- `latest-android.json`: 0.1.5 and 1005. `latest.json`: 16 platform keys. The notes field of `latest-android.json` equals the text file, apart from line endings; the one of `latest.json` starts with the same text.
- APK signer SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, the signer of every earlier release.
- The versions in the uploaded `Cargo.lock` files equal the tracked lock.

## 6. Install over 0.1.4 (MC-350), before publishing

A source comparison of `5c72b686f` and `275817092` found no way for the update to lose, hide or change saved data: the storage format, commit, clean-up, `.bin` and `.rtb` code, the server folder and the Android project have no changed line, and there is no migration. #2943, merged later, changes only when the restore tone plays; it had its own review and phone runs. What reading cannot show is the signed, shrunk Android build and the Windows installer with Tauri 2.13.1. Synthetic data only. Publishing waits for A1 and W1.

**A1, Note 9: the published 0.1.4 APK, then the draft APK over it.**
1. On 0.1.4, restore a synthetic library. Add a Hybrid conversation, a workspace with a file, an assistant with a note, a schedule, two imported Iris histories and one stored connection key. Open a chat, scroll it, and leave the app.
2. Note the counts. Export a `.bin` and an `.rtb`.
3. Install the draft APK over it without clearing data, and start the app.
4. Check the counts, pictures, conversation, file, note, schedule, the two Iris titles, a send to a mock server that uses the stored key, and device switches such as Iris.
5. Import a picture through the file picker, edit a message, quit with Back, and start again.
6. Export both files again. Restore the 0.1.4 `.bin` and the 0.1.4 `.rtb`, one of them with the screen off (#2943: the last step waits until the app is opened).

Expected: the install is accepted, no recovery or empty first-run screen, everything as before, the last chat opens again, the edit is still there, and both files restore.

**W1, Windows: the published 0.1.4 installer, then the draft installer over it.**
1. Install 0.1.4, restore a synthetic library, change a device setting such as the tray switch, open and scroll a chat, and close the app.
2. Run the draft installer over it, and start the app.
3. Compare counts, pictures and the device setting. Edit a message, close the window at once, and start again. Export a `.bin`.

Expected: the same data and settings, the edit is kept, and the export matches apart from the edit. This row was owed by #2919. An update through the app's own update offer can only be tried after publishing.

**N1, Node server on a PC: recommended, does not hold the release.**
1. Run the 0.1.4 server with a synthetic save folder, and open tabs A and B.
2. Replace the server with a production build of 0.1.5 on the same folder. Reload only B.
3. In B, change a workspace file and one conversation. In A, change the same conversation without reloading.
4. Reload A and change the same conversation in both tabs.

Expected: at step 3, A stops with a message and the store keeps B's version. At step 4 the question appears, and "keep both" leaves both versions after a reload.

**Going back:** 0.1.4 reads what 0.1.5 wrote. Android refuses an older version over a newer one, and uninstalling deletes the data, so a backup comes first.

## 7. After publishing

The maintainer publishes the draft as the latest release. Then:

1. Read the Docker publish run once. Registry login, push, the time limits and the notice job of #2930 run there for the first time.
2. Check the update offer on Windows (the 0.1.4 app finds, downloads and installs 0.1.5) and on Android.
3. Update Live-State. #2955 stays open until this is done.
