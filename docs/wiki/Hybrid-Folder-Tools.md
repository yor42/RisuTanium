# Hybrid folder tools

In Hybrid mode the assistant can read and change the text files of a real folder on your computer or phone. These are the same folder tools that Utility mode has, and a Hybrid conversation gets them under exactly the rules of Utility mode. This page covers the folder you link to a workspace, in the desktop app and in the Android app (since version 0.1.4).

A conversation gets these tools when its workspace has a linked folder. On a computer, an assistant can also be given its own folders; this page does not cover that.

<!-- Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md (MC-11880); src/ts/process/utility/advertisedFor.ts (advertisedFor); src/ts/process/mcp/folder/folderConsent.ts (folderAvailable) -->

## Hybrid, Utility and Roleplay

Home can show three modes. You choose which ones under **Settings → Display & reading**, in the **Home modes** group:

- **Roleplay**: "Carry on stories with characters".
- **Hybrid**: "Work on writing or code with an assistant that speaks in a persona you set".
- **Utility**: "Hand off a task, no character needed".

Hybrid and Utility run on the same screen. The **Mode** choice on that screen switches between them. It is locked once a conversation has started ("Start New to switch."). A Hybrid conversation sends a persona first: the assistant's own if the conversation uses an assistant that has one, otherwise the task preset's. It adds nothing from a character, a user persona, a lorebook or a Roleplay chat. With memory turned on, it can also send what was remembered from earlier Utility and Hybrid conversations. Roleplay chats do not use the folder tools.

<!-- src/lang/en.ts (settingsShellModes*, utility.mode); src/ts/process/utility/utilityPrompt.ts; src/lib/Utility/UtilityScreen.svelte; src/ts/process/mcp/folderclient.ts (the client lists no folder tools outside Utility and Hybrid runs) -->

## Setting it up

1. Make sure Hybrid is shown. With **Hide unused modes** on, check **Hybrid**; with it off, all three modes show. The Hybrid entry appears in the plus menu of a chat and in the mode switcher on Home.
2. Create a task preset with a persona. Hybrid needs one. With no preset at all the screen says "No presets yet. Create one to start." and offers **Create a persona preset**. A preset without a persona gets "This preset has no persona." The persona text is sent exactly as written: {{user}}, {{char}} and other macros are not replaced.
3. Choose **Manage workspaces** and create or select a workspace. In its folder section press **Choose folder** and pick a folder in the system dialog. The section is called **Folder** on a computer and **Folder on this phone** on Android.
4. Back on the Hybrid screen, pick the workspace in the **Workspace** list. The workspace stays the same for the whole conversation. Without a workspace the screen says "Without a workspace, Hybrid has no file tools."
5. Start the conversation. At each send the app checks that the folder is still linked on this device and still there. If the folder can't be found or its access was removed, you see "This workspace's folder isn't available, so this reply runs without it." and the reply runs without folder tools. A workspace whose folder is not linked on this device also runs without folder tools, but with no message.

**Remove folder** asks you first and then unlinks the folder. The folder and its files are not changed. On Android, **Forget all folders** unlinks the folders of every workspace at once.

<!-- src/lib/Utility/WorkspaceManager.svelte (folderOn block); src/lib/Utility/UtilityScreen.svelte; src/lib/ChatShell/PlusSheet.svelte; src/lang/en.ts (utility.*, utility.workspaces.*); src/ts/process/utility/utilityConversation.svelte.ts (resolveRunFolder and the folderNotFoundNotice path) -->

## Choosing a folder on Android

**Choose folder** opens Android's own folder picker, starting at Internal storage. Cancel changes nothing.

Under the heading the app shows these lines:

- "Assistants can read and change files in this folder. A folder with the same name in the same place counts as the same folder. Folders on an SD card haven't been tested."
- "On this phone, Hybrid chats use this workspace's folder."
- "Files whose names look like secrets, such as .env files and private keys, are never sent to the AI provider."
- "Secret files are recognized by name only. Any other file in the folder can be sent to the AI provider."

A linked folder is shown by its name only, not its path.

Pick a folder inside Internal storage, for example one under Documents. A folder on an SD card is accepted by the app but has not been tested. The app refuses these:

| What you picked | Message |
|---|---|
| Anything from another source than the phone's storage, for example a cloud app or the picker's Downloads entry | "This kind of folder isn't supported yet. Choose one in Internal storage, for example Documents." |
| The whole of Internal storage or of an SD card | "The whole phone storage can't be used. Choose a folder in it." |
| A folder for keys or credentials such as `.ssh`, `.gnupg`, `.git` or `.docker`, or a folder inside one. A folder that is itself named like a browser or mail data folder, such as `Google`, `Microsoft`, `Chromium`, `Vivaldi`, `Thunderbird` or `Application Support`, is refused too | "This folder is, or is inside, a folder for keys or credentials such as .ssh, so it can't be used." |
| The app's own folder under `Android/data` or `Android/obb`, or a folder that contains it | "This folder contains or is inside the app's own data, so it can't be used." |
| A folder that another workspace already uses, or one inside it or containing it | "Another workspace already uses this folder, or a folder inside it or containing it." or "This folder, or a folder inside it or containing it, is already used by the workspace "name"." |

The picker itself may not let you choose some folders. That depends on the Android version and was not checked.

<!-- src-tauri/gen/android/.../SafTreePlugin.kt, SafTreePolicy.kt (picker); src-tauri/src/saf_tree/refuse.rs, key.rs, authority.rs; src-tauri/src/folder_fs/floor.rs; src/ts/process/mcp/folder/folderShare.ts; src/lang/en.ts (folderProviderUnsupported, folderRefusedPhoneRoot, folderRefusedFloorDir, folderRefusedAppData, folderOverlapWorkspace, folderInUseElsewhere, folderPhone*) -->

## What the model can do

The model is offered seven folder tools next to the workspace file tools. Names are exact: the tool descriptions tell the model to list first and then use the names as listed.

Read tools. They run without asking you.

| Tool | Arguments | What it does |
|---|---|---|
| `folder_list` | `dir` (optional) | Lists a directory. With no `dir` it lists the top of the folder. |
| `folder_read` | `path`, `offset` (optional), `limit` (optional) | Reads a text file of at most 1 MiB by line range. At most 64 KiB of text come back per call. |
| `folder_search` | `query`, `path_prefix` (optional), `case_sensitive` (optional, default false) | Finds lines that contain the text. It is a plain substring search, not a pattern. Files over 1 MiB are skipped without notice, and a large folder can give a cut-off result. |

Write tools. Each one asks you first (see Approval).

| Tool | Arguments | What it does |
|---|---|---|
| `folder_write` | `path`, `text` | Creates a file, or replaces the whole text of an existing one. Missing directories are created. The file is at most 1 MiB, text only. |
| `folder_edit` | `path`, `old_text`, `new_text`, `replace_all` (optional, default false) | Replaces text in an existing text file. `old_text` must match exactly once unless `replace_all` is true. |
| `folder_move` | `from`, `to` | Moves or renames a file. It keeps the content and never replaces an existing file. |
| `folder_delete` | `path` | Deletes a file. A copy is kept for Undo when the file is 5 MiB or smaller. |

The assistant cannot delete or rename a directory. A plugin model gets no tools.

<!-- src/ts/process/mcp/folderclient.ts (FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS, size and search limits); src/ts/process/mcp/folder/folderGate.ts; src/ts/process/mcp/toolCapability.ts (folder-read has no prompt, folder-write prompts); src/ts/process/utility/advertisedFor.ts -->

## Approval

A write tool shows an approval card before anything changes, unless you allowed that kind of change earlier (below). The app builds the card from the bytes the write will put on disk, not from the model's reply text. The card shows:

- what will happen, for example "Replace edit.txt";
- the lines added and removed, as a short diff;
- "Undo available" or "No undo for this file";
- the call itself.

The answers are **Allow once** and **Deny**, and for some changes two more:

- **Allow file changes for this reply**
- **Always allow file changes in this folder**

These two appear for writes, edits and moves only when an Undo copy is kept. Runnable files and instruction files (such as `AGENTS.md`) always ask. Allowed changes run without asking up to a limit per reply, 20 unless you change it. "Always" covers the workspace's folder until you revoke it in Settings, or the folder is removed or replaced. Deletes have their own "this reply" and "always" answers, which appear only when you turn on the matching switch in Advanced settings.

If you deny, nothing is written and the model gets the text "Denied by the user" with the tool name. Utility mode shows the same card; Hybrid has no wording of its own.

If a file changes between the preview and the write, nothing is written and the model is told to call the tool again. After three such refusals for one path in one reply, that path is closed for the rest of that reply.

### Overwriting on Android

On a phone the app writes over the existing file itself instead of swapping in a finished copy. The card for a create or a replace therefore says "This file is overwritten in place. If the write is interrupted, the file may be left incomplete." When the "this reply" and "always" buttons are offered, the phone also says, above the buttons, "On this phone, files are overwritten in place. If a write is interrupted, use Undo to restore the earlier version." If the app cannot confirm that a write landed correctly, you see "Couldn't verify that a file was written correctly. Use Undo to restore the earlier version." If a write that was cut off left a file incomplete, find it under **Recent folder changes** and press **Undo**. The app reports the file as changed; **Restore anyway** brings back the earlier version.

<!-- src/ts/process/mcp/toolAuthorize.ts (folderPlan branch); src/ts/process/mcp/folder/folderTier.ts; src/ts/alert.ts (ToolApprovalFolderCard); src/lib/Others/ToolApprovalPrompt.svelte; src/ts/process/mcp/folder/folderDiff.ts (in-place line); src/lib/Setting/Pages/AdvancedSettings.svelte (delete switch); src/lang/en.ts (toolApproval*, folderWriteUnverified); src/ts/process/mcp/folder/folderApproval.ts (FOLDER_CHANGED_CAP) -->

## Refusals that no approval changes

- Files whose names look like secrets are never read or changed. Examples from the source: `.env` (but not `.env.example`, `.env.sample` or `.env.template`); files ending in `.pem`, `.key`, `.p12`, `.pfx`, `.jks` or `.keystore`; names starting with `id_rsa`, `id_dsa`, `id_ecdsa` or `id_ed25519`; `.netrc`, `.npmrc`, `.pypirc`, `.git-credentials`, `credentials.json` and `keystore.properties`; and everything under `.ssh`, `.gnupg`, `.aws`, `.kube`, `.azure`, `.password-store` and the profile folders of Chrome, Edge, Brave, Chromium, Vivaldi, Opera, Firefox and Thunderbird (including the beta, dev and canary channels of Chrome and Edge, and Flatpak installs) and the gcloud config; also `.pgpass`, `pgpass.conf`, `application_default_credentials.json`, `credentials.db`, `access_tokens.db` and files ending in `.kdb`, `.kdbx` or `.ppk`. This list is not complete: the source also refuses, for example, `_netrc`, `.docker/config.json` and `.git/config` for reading, and refuses any write, edit, move or delete on a path inside `.git`.
- The deny rules of the workspace apply to folder tools too.
- A secret file and a deny rule give the same refusal text: "Tool folder_read is not allowed in this workspace." (with the name of the tool). It never names the rule or the path.
- On a computer the app also refuses to link a whole drive, your user folder, a folder that holds or sits inside the app's own data, or a folder that is or sits inside a key folder such as `.ssh`, or a folder named like a browser or mail data folder. The Android refusals are listed under "Choosing a folder on Android".

<!-- src/ts/process/mcp/folder/folderFloor.ts (readFloor and its constants); src/ts/process/mcp/toolAuthorize.ts (PATH_RULE_URLS, folderFloorRefuses); src-tauri/src/folder_fs/floor.rs; src/lang/en.ts (utility.workspaces.folderRefused*) -->

## Undo

A tool step for a write that has a saved copy shows an **Undo** button, and **Undo this reply** takes back the changes of one reply. If one of its changes to a file can't be undone, that file stays as it is, and so does a file it was moved to or from. These buttons on the steps are there only until the app restarts; after that, use **Recent folder changes**. For one file the result reads "Restored 1 of 1 file." **Recent folder changes** in the workspace manager lists earlier changes with their own **Undo** buttons while the folder is linked and available.

Limits:

- The app keeps 50 changes and 50 MiB of copies, for up to 30 days. A change you undo and its Undo count as one change, so the list can show more than 50 entries and the copies can take up to about 100 MiB in total. Undoing an Undo counts as a change of its own. These limits are shared by all workspaces together.
- A file over 5 MiB cannot be restored ("{name} is over 5 MiB, so it can't be restored.").
- Directories the assistant created stay.
- If the app cannot save the copy, the change is not made: "The AI's change was not made: a copy of the file for Undo could not be saved."
- If a file changed after the AI edited it, you see "Files changed after the AI's edit" with **Restore anyway** and **Skip changed files**. **Restore anyway** is missing if none of the changed files can be restored.
- If no file changed but some can't be restored, for example because their copy is missing, **Undo this reply** shows "Some files can't be restored" and lists them. **Undo the rest** restores the other files.
- If nothing can be restored, you see the reasons and **Close**.
- After **Remove folder**, the undo history stays on this device for up to 30 days and comes back if you choose the same folder again.
- **Delete workspace** removes its folder link and its undo history. The folder and its files stay.
- On Android, if the folder access was removed, Undo answers "Folder access was removed. Pick the folder again to undo."

<!-- src/lang/en.ts (utility.workspaces.folderUndo*, folderRemoveConfirm, folderRecentChanges, folderWriteUnverified); src/ts/process/mcp/folder/folderUndo.ts, folderUndoPlan.ts, folderUndoUi.ts; src/lib/Utility/ToolStepList.svelte; src/lib/Utility/WorkspaceManager.svelte -->

## After a restore

A full `.rtb` restore and **Load Backup Locally** unlink every workspace folder, on the same phone or computer as much as on another one. Saved "always" answers are forgotten too. On Android the app also gives back its access to the folders. A restore that fails or that you cancel partway may already have removed the links. **Load Internal Backup** and an `.rtb` restore of settings only do not unlink folders.

- A `.rtb` backup brings your workspaces back. The folder section shows the folder's old name and "This folder is not linked on this device. Choose it to use it here." Press **Choose folder** and pick the folder again.
- A `.bin` backup does not carry workspaces or task presets (the export names them in a warning first). Workspaces already on the device stay and need their folder chosen again. On a new device, create a task preset and a workspace again.
- A backup never carries the files in your folder. Copy those yourself.
- Undo history stays on the device where the changes were made. On another phone there is none.

<!-- src/ts/drive/rtb/rtbRestoreInstall.ts, rtbBootRestore.ts; src/ts/drive/deviceConsentClear.ts; src/ts/process/mcp/folder/folderConsent.ts (restore clear, label); src/ts/drive/backuplocal.ts (workspaces left out of .bin); Agents/Findings-2026-12-22-saf-d13.md; Agents/Findings-2026-12-25-saf-tabs9.md -->

## How the reply is shown

A Hybrid reply is shown as plain text. It is not parsed as Markdown, HTML or CBS. If the model repeats `<b>bold?</b>` from a file, you see those characters. Utility replies work the same way. A later change may add sanitized Markdown to Hybrid and Utility replies (decision MC-11881).

<!-- src/lib/Utility/UtilityScreen.svelte (reply text node); Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md (S3, MC-11881); Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (H1) -->

## Platforms

| Platform | Folder tools in Hybrid |
|---|---|
| Desktop app (Windows, Linux, macOS) | Available. Only Windows was run by hand. |
| Android app | Available from 0.1.4, for folders in the phone's own storage. |
| Plain web page | Not available. |

<!-- src/ts/process/mcp/folder/folderConsent.ts (folderAvailable); src/lib/Utility/utilityGate.ts (utilityVisible); src/lib/Utility/WorkspaceManager.svelte (folderOn) -->

## What is not verified

- Windows was checked by hand on a synthetic folder with a mock model endpoint: a read, a write with Allow once and Undo, Deny, and a refused `.env`. A restart between a write and its Undo was not run there.
- macOS and Linux were not run by hand.
- Android was checked on a Note 9 (Android 10) with a synthetic folder and a mock model, on test builds: writes and overwrites, the changed-file conflict, Undo, a kill during a write, access removed during a write, one Hybrid write and overwrite compared with Utility, and a `.rtb` restore to a second Note 9. The restore test picked the backup file through the app's file input, not through Android's own file picker.
- On a Galaxy Tab S9 Ultra (Android 16), on a test build: one write, one overwrite and edit with Undo, and a write cut off by closing the app, restored with Undo. Nothing else was run on Android 11 or newer.
- Not run on a phone: the folder refusals in the table above and the refusal of secret files. They are taken from the source.
- Not run: an SD card, and the limit of 50 changes.
- Not run: Hybrid with a workspace that has deny rules, a streamed Hybrid reply with folder tools, and the changed-file limit in a live run.

<!-- Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (Verdicts, Not run, H2, H4); Agents/Findings-2026-12-22-saf3-device-rows.md; Agents/Findings-2026-12-22-saf-d13.md; Agents/Findings-2026-12-25-saf-tabs9.md -->
