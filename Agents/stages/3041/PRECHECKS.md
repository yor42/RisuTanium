# Pre-checks and steps for the 0.1.6 release, prepared 2026-12-27

Refs #3041. Agent-prepared. The agent holds no key, starts no release build, publishes nothing and tags nothing. Results are from 2026-12-27 and must be read again at dispatch time. Model: `Agents/stages/2955/PRECHECKS.md` (0.1.5). What changed in saved data: `DATA-COMPARISON.md`.

## 1. Results (names only, no secret value read)

| Check | Result |
|---|---|
| Version agreement on this branch (`node util/checkVersionAgreement.mjs`) | 0.1.6, versionCode 1006, upstream base up2026.12.242 |
| Freeze | main `79674e57a`, merged into this branch; lane A merges nothing but #3043 until the build is dispatched |
| Main CI | the version merge commit is read before the dispatch |
| `android-release` environment | the four `ANDROID_KEY*` secrets and the variable `ANDROID_RELEASE_CERT_SHA256` are present |
| `desktop-release` environment | the two `TAURI_SIGNING_PRIVATE_KEY*` secrets are present |
| Release workflows | `release-desktop.yml` and the Android workflow it calls have no change since 0.1.5 |
| Releases and tags | latest is `v0.1.5`; no `v0.1.6` tag or draft |
| Upstream (`git rev-list --count origin/main..upstream/main`) | 0 |

Two pairs had to ship together, and both are complete on main: #3011 with #3018 (MC-16684), and #2940 with #2949 (MC-16500).

**Never use the local tag `v0.1.4`:** in the main checkout it is an old upstream tag. Use commits: 0.1.4 is `5c72b686f`, 0.1.5 is `038304591`.

## 2. Before the dispatch

1. **The real-app check of the new chat storage has passed:** `ROWS-REROLL.md` in this folder: PASS on a Node server, Windows and the Note 9. After this release #3011 cannot be reverted.
2. **The run with a real Claude key (section 8) is done:** PASS, one step after a fix (#3067).
3. The version PR is merged and main CI on its merge commit is green. Nothing else is merged between that commit and the dispatch: the build uses whatever `main` holds at that moment.
4. Section 1 is read again. Section 5 of `DATA-COMPARISON.md` is repeated on the merge commit.

## 3. The dispatch (maintainer only)

In the main checkout, on an up-to-date `main`:

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -F includeAndroid=true -F "releaseNotes=@Agents/stages/3041/release-notes-0.1.6.txt"
```

- Keep the capital `-F` with `@`, so that `gh` reads the file itself. PowerShell cuts a quoted text at the first double quote, and these notes contain double quotes.
- `includeAndroid=true` is required. Without it there is no APK and no `latest-android.json`, and publishing would hide Android updates.

## 4. Re-runs

The 0.1.5 run needed 9 attempts, because the macOS jobs got no runner. Use "Re-run failed jobs" on the same run within 3 days, because the intermediate artifacts expire. For any other red job, read its error first.

## 5. Checks on the private draft (agent, read-only)

- 33 assets, exactly one APK and exactly one `rapidcbs-0.3.2-source.zip`, the same kinds as 0.1.5.
- `latest-android.json`: 0.1.6 and 1006. `latest.json`: 16 platform keys. The notes field of `latest-android.json` equals the text file, apart from line endings; the one of `latest.json` starts with the same text.
- APK signer SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, the signer of every earlier release.
- APK permissions: the same list as the published 0.1.5 APK (`aapt2 dump permissions` on both).
- The versions in the uploaded `Cargo.lock` files equal the tracked lock.
- The sync folder is not offered: in rows A1 and W1, first turn on "New Settings screen (preview)" under Accessibility, because only that screen has the row; then Backup & Files shows no "Sync folder" section, and a settings search for "sync folder" lists no "Sync folder" entry (it lists other settings that match one of the words). The scripts do hold `sync_folder_` text since #3039, so that search proves nothing (`DATA-COMPARISON.md` section 5).
- SHA-256 of the APK and of the x64 installer equal the files tested in section 6.

## 6. Install over 0.1.5 (MC-350), before publishing

Synthetic data only. Publishing waits for A1, W1 and N1. N1 counts this time, because the server folder and the saved format changed.

Published 0.1.5 files to start from: `RisuTanium_0.1.5_android-universal.apk` sha256 `b85d16fc926f1fc87529c750bce9f3030ecc5a65f1cf6be389776c6c97ddb6b2`, `RisuTanium_0.1.5_x64-setup.exe` sha256 `cd1c1cc4d900d3e973ae2182ceba775212ce129903d357cbe61cfdc41ccef47d`.

**Common profile:** a synthetic library with one chat that has HypaV3 memory and several kept rerolls and one with HypaV2, a Hybrid conversation, a workspace with a file, an assistant with a note and "Read app data" on, a schedule, a reminder more than 2 hours ahead, an imported CharX module with an icon (0.1.5 cannot set one), and one stored connection key that points at a mock server.

**A1, Note 9: the published 0.1.5 APK, then the draft APK over it.**
1. On 0.1.5, set up the profile, note the counts, export a `.bin` and an `.rtb`, and leave the app.
2. Install the draft APK over it without clearing data, and start the app.
3. Compare counts, pictures, conversation, file, note, schedule, module icon and device switches. Send to the mock server with the stored key.
4. Close the app and wait for the reminder. Tap the notification.
5. Reroll and swipe in the two memory chats, edit a message, quit with Back, and start again.
6. Export both files again, once with a kept reroll chat changed. Restore the 0.1.5 `.bin` and `.rtb`.

Expected: the install is accepted, no recovery or empty first-run screen, everything as before, every kept reply with its memory, the notification arrives (some minutes late is fine) and opens its conversation, and all files restore.

**W1, Windows: the published 0.1.5 installer, then the draft installer over it.**
1. Install 0.1.5 with the profile, turn the tray icon on, open a chat, and close the app.
2. Run the draft installer over it, and start the app. Compare as in A1.
3. Set a reminder a few minutes ahead and let it fall due with the window minimized. Click the Windows notification.
4. Reroll in a memory chat, edit a message, close the window at once, and start again. Export a `.bin` and an `.rtb`.
5. Turn on the start at sign-in, sign out of Windows and in again. This needs the maintainer, because it ends every running program.

Expected: the same data and settings, a real Windows notification with the RisuTanium name that opens the conversation, and after sign-in the app is in the tray without a window. Steps 3 and 5 were never run on a release build. Step 5 does not hold the release.

**N1, Node server on a PC: a 0.1.5 server, then a production build of 0.1.6 on the same save folder.** Hybrid, Utility and workspaces open on a server page only with a paired schedule runner. Pair one, or use the stand-in for `/api/caps` of `Agents/stages/2955/ROW-W1-N1.md` and say so in the record.
1. Run the 0.1.5 server with the profile, and open tabs A and B.
2. Replace the server with 0.1.6. Reload only B.
3. In B, reroll in a memory chat. In A, which still runs 0.1.5, edit another chat.
4. Reload A. Change the same workspace file in both tabs, and one more file in only one of them.
5. Restart the server with `RISU_MCP_PROGRAMS=0`. The log says that MCP programs stay off, and the server library says that program servers are hidden. (With an empty value the log says nothing.)

Expected: at step 3, A stops with a message and overwrites nothing. At step 4 only the file that both changed is asked about. After a reload both tabs show the same data.

**Going back:** 0.1.3 to 0.1.5 refuse the data once a chat with kept replies and memory was changed (`DATA-COMPARISON.md` section 1). Android refuses an older version over a newer one, and uninstalling deletes the data. The way back is a backup made with 0.1.5, or a `.bin` made with 0.1.6, which leaves out more than Utility and Hybrid data (same section).

## 7. After publishing

The maintainer publishes the draft as the latest release. Then:

1. Read the Docker publish run once.
2. Check the update offer on Windows and on Android (the 0.1.5 app finds, downloads and installs 0.1.6).
3. **New release pin** (server files changed): run the line below with the full commit of the release. Then add its version, commit and hash to `RELEASES` in `src/ts/storage/tests/nodeLiveServer.test.ts`, run that file, and open a PR.

   ```
   node src/ts/storage/tests/releases/capture.mjs 0.1.6 <full commit of v0.1.6>
   ```
4. Wiki: name 0.1.6 as the latest release in `docs/wiki/Changes-from-upstream.md`, with the limit from `DATA-COMPARISON.md` section 1. Merge it only after publishing, because a merge publishes the wiki.
5. Update Live-State. #3041 stays open until this is done.

## 8. One run with a real Claude key: PASS

Result, reported by lane A on 2026-12-27, Windows, made-up chats:

| Steps | Result | Who and on which build |
|---|---|---|
| 1 to 4 | PASS | the maintainer, `160e51bcb` |
| 5 | FAILED on `160e51bcb` with a CORS header error (#3064). PASS at 13:16 on `3911052ef`, the head of the fix #3067: a translation that was not streamed came back in correct Korean with one request, and a second one with a tool step worked. The connection test found 16 models | not named in the report |
| 6 to 8 | PASS | lane A, `160e51bcb` |
| 9 | the key was cleared and stayed gone after a restart | lane A |

Not tried: opening the chat again after Stop, and macOS, Linux and Android with a real key. Found on the way, not new and not a blocker: #3071 (a translation can run the tools of the chat).

The steps as they were given:

Why: Claude replies with tools were changed in #3010, #3027 and #3036, and so far only a fake server has answered them. You type the key yourself; no agent reads it. Use the Windows test installation with made-up chats, not your own data. It costs a few short requests. A batched reply can take several minutes.

**Prepare**
1. Settings: enter your Claude key and choose a Claude model. Turn thinking on.
2. Settings, Modules: press the icon button just before the import icon (it has no text; its name is "Import MCP module"), type or pick `internal:dice`, and confirm. Turn the module on for a test chat.

**Normal chat.** Send each time: "Roll 2d6 with the tool, then tell me the result in one sentence."

3. Response streaming on, Claude batching off. Expected: text appears while it is written, the dice are rolled once, and the reply goes on after the roll.
4. Claude batching on (Settings, Advanced). Expected: the same result, later. Each part appears all at once; text written before the roll may appear first.
5. Keep Claude batching on. In Settings, Language, choose a translator language and Translator Type "Ax. Model", and set the Auxiliary Model to Claude. Translate one message. Expected: a translation, not an error.
6. Claude batching off again.

**Hybrid**

7. Create a persona preset with the same Claude model and open Hybrid with it (response streaming on, "Simplified tool usage" off). Send: "What time is it? Then write ten sentences about rain." Expected: "Using tools" may show for a moment, then the text appears while it is written.
8. Send the same again, and press Stop while the sentences are being written. Expected: the text so far stays.

**Afterwards**

9. Delete the key from the test installation.
10. Tell the session which steps were as expected. For a wrong one, a screenshot without the key is enough.

A red step 3, 4, 5, 7 or 8 holds the build until its cause is known.
