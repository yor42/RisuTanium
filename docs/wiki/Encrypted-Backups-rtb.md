# Backups in the .rtb format

A `.rtb` file is a backup made for RisuTanium. It can carry data that a `.bin` file has no place for. You can also seal it with a password. Only RisuTanium can restore a `.rtb` file. Upstream RisuAI cannot read it. To move your data to upstream RisuAI, make a `.bin` backup instead (see [[Settings Backup and Files]] and [[Migrating from upstream]]).

<!-- src/lang/en.ts (settingsShellDataFormatRtbHint, rtbExportConfirm); RisuTanium 0.1.1 release notes -->

## Making a .rtb backup

The "Make a backup" sheet of the new Settings screen offers the choices below. The sheet is on the Data page. The new Settings screen is a preview and is off by default. A switch named "New Settings screen (preview)" turns it on, and it applies the next time Settings opens (source: the bundled app how-to skill and the screen's switch code; not run for this page). Without it, the classic **Backup & Files** page can make a `.rtb` only without a password (see below).

1. **Format**: choose **.rtb (recommended)**. Its hint reads "Made for this app. Only RisuTanium can restore it." The other choice is **.bin (works with RisuAI)**.
2. **What to include**:
   - **Full backup**: "A full backup includes your saved Utility and Hybrid conversations, including any file text quoted in them."
   - **Settings only**: saves your settings, bot presets, memory presets and the interface preferences. It does not save API keys, connections, chats, characters, modules or any other data, so it cannot replace a full backup. Only a `.rtb` backup can save the settings alone.
3. **Encrypt with a password** (optional): tick it, type the password, and type it again in **Type the password again**. **Show password** shows the text. You can seal a full backup and a settings-only backup.
4. Press **Start**, then choose where to save the file. When it is done the app says "Backup saved to the location you chose."

If the two passwords differ, you see "The two passwords do not match." and nothing is saved. If the password is empty or contains invalid characters, you see "This password cannot be used: it is empty or contains invalid characters. Enter it again."

The older **Backup & Files** panel has a **Save RisuTanium Backup (.rtb)** button. It asks "Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. ..." and the code it calls passes no password, so it gives no password option (not verified: no run of that button was read).

On a page that is read-only or cannot make a `.rtb` backup, the app says so and points you to the `.bin` button.

<!-- src/lib/SettingsShell/data/BackupChooserSheet.svelte; src/ts/setting/backupPassword.ts; src/lib/Setting/Pages/UserSettings.svelte:25-30; src/ts/drive/rtbExportEntry.ts:176-193; src/lang/en.ts:355-380,5090-5105 -->

### Password rules

- You type the password twice. The two entries must match after normalisation to Unicode NFC form.
- The password cannot be empty. It cannot contain a lone surrogate (an ill-formed character).
- The app does not trim spaces and does not change letter case. There is no length or strength rule.
- Nobody can recover a forgotten password. The sheet says: "If you forget this password, this backup cannot be opened. Nobody can recover it."
- The password lives only in the sheet until you press **Start**; the code comment says it is held only in the component and in the answer.

If the browser has no `crypto.subtle` (the case on plain HTTP), the sheet adds a note: "Encryption is slower on this connection. A large backup can take several minutes."

<!-- src/ts/drive/rtb/sealed/password.ts; src/ts/setting/backupPassword.ts; src/lib/SettingsShell/data/BackupChooserSheet.svelte:8-14,137; src/lang/en.ts:376-380 -->

## What is in a .rtb backup, and what is not

A full `.rtb` backup holds data that a `.bin` file has no place for. The app's own `.bin` warnings say that `.rtb` backups include these and `.bin` backups leave them out: saved Utility and Hybrid conversations and their limits, task presets, workspaces, MCP servers and their secrets, the skill library and its limits, custom slash commands, assistants and their memory notes, reminders and scheduled runs, Iris conversations, ChroMemory settings and search data, unsent message edits and long-chat hints, preset field locks, and usage statistics and entered model prices. The `.rtb` progress texts also name chat images, video and audio, images and files, and saved meaning vectors for chats. Theme packs appear in the `.bin` leave-out list; whether a `.rtb` carries them was not traced (not verified).

Connection keys: the `.rtb` writer carries them. The code gives each readable wrapped key as a line of the file (the envelope text and the plain key). Only sealing the file with a password protects them from someone who holds the file (this is an inference from the code, not a tested claim).

A **Settings only** backup leaves out API keys, connections, chats, characters and modules.

A `.rtb` backup can leave out data that could not be read, and the app then tells you: damaged saved items or conversations, image or file assets that could not be included, or kinds of other app data (plugin data, search or memory data, preferences). If the latest changes could not be saved first, the backup holds what was saved at the time named in the message.

<!-- src/lang/en.ts:369-374,4871-4882,5093-5117,6252,6299,6435,6635; src/ts/drive/exportKeys.ts:95-115 -->

### Keys this device cannot read

Before the file is written, the app reads every saved connection key that the file would carry. If this device cannot read some of them (never, or only right now), one prompt names them and says that the backup would carry those keys empty. The saved keys on this device stay untouched. The prompt asks "Create the backup without them?" If you decline, nothing is written. The `.bin` export asks the same question. The prompt texts are:

- "This device cannot read the saved key of: <names>. The backup would carry those keys empty, and the saved keys on this device stay untouched. Create the backup without them?"
- "The saved key of: <names> cannot be read right now, so the backup would carry those keys empty. Create the backup without them?"

If a key turns unreadable only after the writer has started, the app does not ask again. It reports afterwards: "These connection keys could not be read while the backup was written, so it carries them empty: <names>."

The project rules name the Android Keystore as the source of this case and say such keys are written empty, never as ciphertext (AGENTS.md, MC-3074 and MC-3076). The prompt texts say only "this device" (not verified: the Keystore link was not traced in the vault code).

<!-- src/ts/drive/exportKeys.ts:1-11,64-89; src/lang/en.ts:5420-5425; AGENTS.md "Compatibility and authorization" -->

## Restoring a .rtb backup

Use **Restore from a backup file**. Its hint reads "A .bin or .rtb file. It replaces the matching data in this app." The first-start screens call it "Restore from a backup file (.bin or .rtb)". The app reads the first bytes of the file to tell the formats apart. A file that is neither is refused: "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed."

- **Progress**: a card titled "Restoring a backup" shows the steps of the restore.
- **Encrypted file**: the app asks for the password before any other read: "This backup is encrypted. Enter its password." While it checks you see "Checking the password. This can take several seconds, and every try takes as long."
- **Wrong password**: "That password does not open this backup. Check it and try again. If you are sure it is right, the file may be damaged." and the app asks again. In the 0.1.1 draft test a wrong password was refused once with the prompt kept open, and the right one restored. If you cancel the prompt, the restore ends.
- **Unusable password text**: "This password cannot be used: it is empty or contains invalid characters. Enter it again."
- **Damaged file**: "This .rtb backup is damaged or incomplete, so it was not restored. Your current characters, chats and settings were not changed."
- **Newer file**: a backup that needs something this version cannot read is not restored. The app says to update and try again.
- **Parts left out**: when the restore finishes, the app lists anything it did not restore (parts made by a newer version, damaged items, data kept on this device that was not restored).
- **Settings-only file**: it cannot set up a new profile. Restore a full backup first, then restore the settings backup from the Data page. After a settings restore the app reloads.
- **Pages without current storage**: such a page cannot restore a `.rtb` backup and says so.

Images and chat media that were already copied stay on the device if the restore stops partway. Restoring the same backup again skips the ones already there.

A `.rtb` restore forgets the "always allow" answers for workspace tools (see [[Changes from upstream]]). It also turns reminders and scheduled runs off; turn them on again in Settings.

<!-- src/ts/drive/rtbSealedOpen.ts; src/lang/en.ts:360-361,5520-5556,7102; Agents/Findings-2026-12-15-0.1.1-draft-verify.md V3; docs/wiki/Changes-from-upstream.md -->

### Very large restores are slow

A restore of a very large backup (hundreds of thousands of files) can take many hours. On Android, the file copy normally goes on when you leave the app or turn the screen off, and a notification shows that the restore is running. The other steps, such as checking the file, answering questions and saving at the end, may wait until the app is open again, so open it from time to time. The app itself still asks you to keep the screen on and the app in front. Do that if your phone limits background activity. If the app is closed during a restore, restore the same file again. Files that were already copied are skipped.

A measurement on a Note 9 with a draft 0.1.1 build restored a synthetic `.rtb` of 451,832 files (about 39 GiB) in 1 h 46 min, at about 6 MiB/s, while the app was in front.

<!-- RisuTanium 0.1.4 release notes (Android); src-tauri/src/native_rtb_restore.rs; src/ts/drive/restoreProgress.ts; src/lang/en.ts restoreKeepAppInFront; Agents/Findings-2026-12-16-restore-slow-450k.md section 1 -->

## .bin and .rtb compared

| | `.bin` | `.rtb` |
|---|---|---|
| Who can restore it | Upstream RisuAI and RisuTanium. A `.bin` moves in both directions. | Only RisuTanium. |
| Data only this fork uses | Left out. The app names what it leaves out before anything is saved. | Included. |
| Password | No option in the sheet. | Optional. |
| Settings-only backup | No. | Yes. |
| Without character assets | Yes. | No (the `.rtb` scope choices are **Full backup** and **Settings only**). |

<!-- src/lang/en.ts:360-381,4871-4882; src/lib/SettingsShell/data/BackupChooserSheet.svelte; RisuTanium 0.1.1 release notes -->

## The file on disk

You do not need this section to make or restore a backup.

- A plain `.rtb` file is a ZIP file whose first entry is a stored `mimetype` entry with no extra field. Its content is `application/vnd.risutanium.rtb`. A ZIP file that does not start with that entry is not a `.rtb` file.
- An encrypted `.rtb` file starts with the 8 bytes `RTBX`, carriage return, line feed, `0x1A`, line feed (hex `52 54 42 58 0D 0A 1A 0A`), then a two-byte little-endian envelope version. This build writes version 1. A higher version reads as made by a newer version.
- The envelope has a 76-byte fixed header, then slots, then AES-256-GCM chunks that hold the plain `.rtb` file. The writer uses 1 MiB chunks. A password slot holds a wrapped key. The key comes from the password through Argon2id. The writer defaults are 128 MiB of memory, 3 passes and 1 lane.
- The reader refuses an envelope that asks for more than 1 GiB of Argon2id memory, or more than 4 GiB-passes of memory times passes.
- The app tells a damaged file from a newer one before it asks for a password.

<!-- src/ts/drive/rtb/sniff.ts; src/ts/drive/rtb/sealed/format.ts:1-34; src/ts/drive/rtb/sealed/policy.ts; src/ts/drive/rtb/sealed/kdf.ts; Agents/Findings-2026-12-15-0.1.1-draft-verify.md (file starts with RTBX) -->
