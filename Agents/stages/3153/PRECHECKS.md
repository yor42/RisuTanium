# Pre-checks and steps for the 0.1.7 release, prepared 2026-12-31

Refs #3153. Agent-prepared. The agent holds no key, starts no release build, publishes nothing and tags nothing. Results are from 2026-12-31, 21:25 KST, on the merged branch, and must be read again at dispatch time. Model: `Agents/stages/3041/PRECHECKS.md` (0.1.6). What changed in saved data: `DATA-COMPARISON.md`.

## 1. Results (names only, no secret value read)

| Check | Result |
|---|---|
| Version agreement on this branch (`node util/checkVersionAgreement.mjs`) | 0.1.7, versionCode 1007, `up2026.12.244` |
| RapidCBS | 0.3.4 in `package.json`, `util/rcbsPin.json`, `third_party/rapidcbs/source.json` and `THIRD_PARTY_NOTICES.md`; the source zip has the SHA-256 that `source.json` names |
| Freeze | started; `main` is `20d4249b52114811cb238125002f42ff3ce3e2ab` and is merged into this branch |
| `android-release` environment | the four `ANDROID_KEY*` secrets and the variable `ANDROID_RELEASE_CERT_SHA256` are present |
| `desktop-release` environment | the two `TAURI_SIGNING_PRIVATE_KEY*` secrets are present |
| Release workflows | `release-desktop.yml` and the Android workflow it calls have no change since 0.1.6; only `rust-check.yml` changed (two paths) |
| Releases and tags | latest is `v0.1.6`; no `v0.1.7` tag or draft |
| Upstream (`git rev-list --count origin/main..upstream/main`) | 0 |

**Never use the local tag `v0.1.4`:** in the main checkout it is an old upstream tag. Use commits: 0.1.4 is `5c72b686f`, 0.1.5 is `038304591`, 0.1.6 is `85fd31b75`.

## 2. Before the dispatch

1. The update test of this folder has passed on a Node server, Windows and a Note 9, including step 5, the short repeat on the final code.
2. Done: PRs #3151, #3156, #3158 and #3159 are on `main`, and `main` is merged into this branch. `third_party/rapidcbs/source.json` and `package.json` name RapidCBS 0.3.4. The version suffix in the notes, the wiki and `version.json` is the one the upstream merge set.
3. Done: the maintainer approved the notes text (MC-17670). Hybrid with tools passed on the real Google Gemini and OpenRouter ([ROWS-REAL-SERVICES.md](ROWS-REAL-SERVICES.md)), and the notes say so. The Windows half of #3050 passed there too; the phone half is step 5 of A1.
4. The version PR is merged and main CI on its merge commit is green. Nothing else is merged between that commit and the dispatch: the build uses whatever `main` holds at that moment.
5. Section 1 is read again.

## 3. The dispatch (maintainer only)

In the main checkout, on an up-to-date `main`:

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -F includeAndroid=true -F "releaseNotes=@Agents/stages/3153/release-notes-0.1.7.txt"
```

- Keep the capital `-F` with `@`, so that `gh` reads the file itself.
- `includeAndroid=true` is required. Without it there is no APK and no `latest-android.json`, and publishing would hide Android updates.

## 4. Re-runs

macOS jobs can wait long for a runner. Use "Re-run failed jobs" on the same run within 3 days, because the intermediate artifacts expire. For any other red job, read its error first.

## 5. Checks on the private draft (agent, read-only)

- The run is green, and the success lines of its scripts were read. A draft from a red run is never published.
- 33 assets, exactly one APK and exactly one `rapidcbs-0.3.4-source.zip`, otherwise the same kinds as 0.1.6.
- `latest-android.json`: 0.1.7 and 1007. `latest.json`: 16 platform keys. The notes field of `latest-android.json` equals the text file, apart from line endings; the one of `latest.json` starts with the same text.
- APK signer SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, the signer of every earlier release.
- APK permissions: the same list as the published 0.1.6 APK (`aapt2 dump permissions` on both).
- The versions in the uploaded `Cargo.lock` files equal the tracked lock.
- SHA-256 of the APK and of the x64 installer equal the files tested in section 6.

## 6. Install over 0.1.6 (MC-350), before publishing

Synthetic data only. Publishing waits for A1, W1 and N1.

Published 0.1.6 files to start from: `RisuTanium_0.1.6_android-universal.apk` sha256 `c714ca66ced0e25fdfafad278b618826a729dcb4ebcfa3b47a3f93f4c626f963`, `RisuTanium_0.1.6_x64-setup.exe` sha256 `d1a4ad88aed16da20ff44d3bea2c10ec13352b81db8d2f4ad3c7066c995e45be`.

**Common profile:** a synthetic library with two memory chats that hold several kept rerolls and were changed on 0.1.6 (so the store has the new form), a Utility and a Hybrid conversation with an applied suggestion card, a workspace with a file, an assistant with a note, a schedule with its own limits, a reminder more than 2 hours ahead, a toggle that was never set, and one stored connection key that points at a mock server.

**A1, Note 9: the published 0.1.6 APK, then the draft APK over it.**
1. On 0.1.6, set up the profile, note the counts, export a `.bin` and an `.rtb`, and leave the app.
2. Install the draft APK over it without clearing data, and start the app. One question about the battery setting is expected, because the profile has a reminder.
3. Compare counts, pictures, conversations, cards, file, note, schedule and its limits, and device switches. Send to the mock server with the stored key.
4. Close the app and wait for the reminder. Tap the notification.
5. **Owed check of #3050:** in a Roleplay chat, let the model call a tool that asks, and put the app in the background while the question waits. A notice appears, and a tap opens the chat with the question.
6. Reroll and swipe in both memory chats, edit a message, quit with Back, and start again.
7. Settings, Backup & Files shows "Sync folder"; its first press shows the warning, and Cancel opens no picker. Set up nothing.
8. The page "Reminders and scheduled runs" shows the battery line while Android reports the app as optimized.
9. Make a monthly schedule, a limit of 0, an applied suggestion card with Undo and one auto-approve choice. Export both files again. Restore the new `.rtb`: schedule and card are back, and auto-approve is off. Then restore the 0.1.6 `.bin` and `.rtb`.

Expected: the install is accepted, no recovery or empty first-run screen, everything as before, both notices arrive, and all files restore.

**W1, Windows: the published 0.1.6 installer, then the draft installer over it.**
1. Install 0.1.6 with the profile, turn the tray icon on, open a chat, and quit from the tray menu.
2. Run the draft installer over it, and start the app. Compare as in A1.
3. Set a reminder a few minutes ahead and let it fall due with the window minimized. Click the Windows notification.
4. Reroll in a memory chat, edit a message, close the window at once, and start again. Export a `.bin` and an `.rtb`.
5. Set up a sync folder in a local scratch folder, Sync, restart, Sync again: "Up to date."

Expected: the same data and settings, a real Windows notification that opens the conversation, and a second Sync that uploads nothing.

**N1, Node server on a PC: a 0.1.6 server, then a production build of 0.1.7 on the same save folder.**
1. Run the 0.1.6 server, pair a schedule runner and reload, because 0.1.6 offers Utility and Hybrid only then. Make the profile, and open tabs A and B.
2. Replace the server with 0.1.7 and restart the runner. Reload only B.
3. In B, reroll in a memory chat. In A, which still runs 0.1.6, edit another chat: A stops with a message and overwrites nothing.
4. Reload A. Both tabs show the same data.
5. In 0.1.7, make one own program or push device, a monthly schedule, a limit of 0, an applied card with Undo and an auto-approve choice. Then start the 0.1.6 server on the folder: it opens the data, keeps the schedule without running it, and leaves the files that it does not know unchanged.

## 7. After publishing

The maintainer publishes the draft as the latest release. Then:

1. Read the Docker publish run once.
2. Check the update offer on Windows and on Android (the 0.1.6 app finds, downloads and installs 0.1.7).
3. **New release pin** (server files changed): run the line below with the full commit of the release. Then add its version, commit and hash to `RELEASES` in `src/ts/storage/tests/nodeLiveServer.test.ts`, run that file, and open a PR.

   ```
   node src/ts/storage/tests/releases/capture.mjs 0.1.7 <full commit of v0.1.7>
   ```
4. Wiki: name 0.1.7 as the latest release in `docs/wiki/Changes-from-upstream.md`. Merge it only after publishing, because a merge publishes the wiki.
5. **The sync folder format is now fixed** (MC-350): note it in Live-State, with the commit of the release as the reference for later readers.
6. Update Live-State. #3153 stays open until this is done.
